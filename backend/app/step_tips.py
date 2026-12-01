"""Step-by-step tips: a cook's tip pinned to one cooking step, shown to later
cooks right at that step (docs/decisions.md #22).

Works like recipe comments (app/comments.py): no accounts, a tip belongs to
the browser's favorites device id (the only one that can delete it), and it's
screened by app/moderation.py before it's stored. Each tip records the step
number and the recipe's steps_version. When the backend rewrites a recipe's
steps (app/step_upgrade.py), `remap` moves every tip to the new step that
came from its old one, so tips survive regrouping. Serving-size rewrites
keep the same steps, so tips stay put.
"""

import uuid
from datetime import UTC, datetime, timedelta

from app import favorites, moderation
from app.favorites import NotFound
from app.models import NewStepTip, StepTip

LIMIT_PER_HOUR = 10
MAX_BODY = 200
PAGE = 200


class Rejected(Exception):
    """The tip can't be posted; the message says why, in plain words."""


def _row(r: dict, device_id: str | None) -> StepTip:
    return StepTip(
        id=r["id"],
        step=r["step"],
        name=r.get("name"),
        body=r["body"],
        created_at=r["created_at"],
        mine=bool(device_id) and r.get("device_id") == device_id,
    )


def list_tips(recipe_key: str, steps_version: int, device_id: str | None = None) -> list[StepTip]:
    """All tips for this version of the recipe's steps, newest first (the page groups them by step)."""
    try:
        device_id = str(uuid.UUID(device_id)) if device_id else None
    except ValueError:
        device_id = None
    rows = favorites._call(
        "GET",
        "step_tips",
        params={
            "recipe_key": f"eq.{recipe_key}",
            "steps_version": f"eq.{steps_version}",
            "select": "id,step,name,body,created_at,device_id",
            "order": "created_at.desc",
            "limit": str(PAGE),
        },
    ) or []
    return [_row(r, device_id) for r in rows]


def add(device_id: str, new: NewStepTip) -> StepTip:
    device_id = favorites._require_device(device_id)
    body = " ".join(new.body.split())
    name = " ".join((new.name or "").split()) or None
    if len(body) < moderation.MIN_LENGTH:
        raise Rejected("Write a little more: what should the next cook know at this step?")
    if reason := moderation.check(body, field="tip", max_length=MAX_BODY):
        raise Rejected(reason)
    if name and (reason := moderation.check(name, field="name", max_length=moderation.MAX_NAME)):
        raise Rejected(reason)
    if not favorites._call("GET", "recipes", params={"key": f"eq.{new.recipe_key}", "select": "key"}):
        raise NotFound("We couldn't find that recipe.")
    since = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    recent = favorites._call(
        "GET", "step_tips", params={"device_id": f"eq.{device_id}", "created_at": f"gt.{since}", "select": "id"}
    ) or []
    if len(recent) >= LIMIT_PER_HOUR:
        raise Rejected("You've added a lot of tips in the last hour. Try again a bit later.")
    rows = favorites._call(
        "POST",
        "step_tips",
        json={
            "recipe_key": new.recipe_key,
            "steps_version": new.steps_version,
            "step": new.step,
            "device_id": device_id,
            "name": name,
            "body": body,
        },
        prefer="return=representation",
    )
    return _row(rows[0], device_id)


def delete(device_id: str, tip_id: str) -> None:
    device_id = favorites._require_device(device_id)
    try:
        tip_id = str(uuid.UUID(tip_id))
    except ValueError as e:
        raise NotFound("That tip isn't yours or was already removed.") from e
    if not favorites._call("GET", "step_tips", params={"id": f"eq.{tip_id}", "device_id": f"eq.{device_id}", "select": "id"}):
        raise NotFound("That tip isn't yours or was already removed.")
    favorites._call("DELETE", "step_tips", params={"id": f"eq.{tip_id}", "device_id": f"eq.{device_id}"})


def new_step_for(old_step: int, mapping: list[tuple[int, int]]) -> int | None:
    """The rewritten step that came from `old_step` (the first, if it was split)."""
    for n, (first, last) in enumerate(mapping, start=1):
        if first <= old_step <= last:
            return n
    return None


def remap(recipe_key: str, old_version: int, new_version: int, mapping: list[tuple[int, int]]) -> int:
    """Move tips from the old steps onto the rewritten ones. Returns how many moved.
    A tip whose old step has no successor stays on the old version (hidden)."""
    rows = favorites._call(
        "GET",
        "step_tips",
        params={"recipe_key": f"eq.{recipe_key}", "steps_version": f"eq.{old_version}", "select": "id,step"},
    ) or []
    moved = 0
    for r in rows:
        step = new_step_for(r["step"], mapping)
        if step is None:
            continue
        favorites._call(
            "PATCH",
            "step_tips",
            params={"id": f"eq.{r['id']}"},
            json={"step": step, "steps_version": new_version},
            prefer="return=minimal",
        )
        moved += 1
    return moved
