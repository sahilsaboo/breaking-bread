"""Recipe comments: what cooks learned or did differently (docs/decisions.md #18).

No accounts: a comment belongs to the device that posted it (the same random
id as favorites, app/favorites.py), which is the only one that can delete it.
Every comment and name is screened by app/moderation.py before it's stored,
and each device can post a few per hour.
"""

import uuid
from datetime import UTC, datetime, timedelta

from app import favorites, moderation
from app.favorites import NotFound
from app.models import Comment, NewComment

LIMIT_PER_HOUR = 5
PAGE = 50


class Rejected(Exception):
    """The comment can't be posted; the message says why, in plain words."""


def _row(r: dict, device_id: str | None) -> Comment:
    return Comment(
        id=r["id"],
        name=r.get("name"),
        body=r["body"],
        created_at=r["created_at"],
        mine=bool(device_id) and r.get("device_id") == device_id,
    )


def list_comments(recipe_key: str, device_id: str | None = None) -> list[Comment]:
    try:
        device_id = str(uuid.UUID(device_id)) if device_id else None
    except ValueError:
        device_id = None  # just means nothing is marked as yours
    rows = favorites._call(
        "GET",
        "comments",
        params={
            "recipe_key": f"eq.{recipe_key}",
            "select": "id,name,body,created_at,device_id",
            "order": "created_at.desc",
            "limit": str(PAGE),
        },
    ) or []
    return [_row(r, device_id) for r in rows]


def add(device_id: str, new: NewComment) -> Comment:
    device_id = favorites._require_device(device_id)
    body = " ".join(new.body.split())
    name = " ".join((new.name or "").split()) or None
    if reason := moderation.check(body):
        raise Rejected(reason)
    if name and (reason := moderation.check(name, field="name", max_length=moderation.MAX_NAME)):
        raise Rejected(reason)
    if not favorites._call("GET", "recipes", params={"key": f"eq.{new.recipe_key}", "select": "key"}):
        raise NotFound("We couldn't find that recipe.")
    since = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    recent = favorites._call(
        "GET", "comments", params={"device_id": f"eq.{device_id}", "created_at": f"gt.{since}", "select": "id"}
    ) or []
    if len(recent) >= LIMIT_PER_HOUR:
        raise Rejected("You've posted a lot in the last hour. Try again a bit later.")
    rows = favorites._call(
        "POST",
        "comments",
        json={"recipe_key": new.recipe_key, "device_id": device_id, "name": name, "body": body},
        prefer="return=representation",
    )
    return _row(rows[0], device_id)


def delete(device_id: str, comment_id: str) -> None:
    device_id = favorites._require_device(device_id)
    try:
        comment_id = str(uuid.UUID(comment_id))
    except ValueError as e:
        raise NotFound("That comment isn't yours or was already removed.") from e
    found = favorites._call(
        "GET", "comments", params={"id": f"eq.{comment_id}", "device_id": f"eq.{device_id}", "select": "id"}
    )
    if not found:
        raise NotFound("That comment isn't yours or was already removed.")
    favorites._call("DELETE", "comments", params={"id": f"eq.{comment_id}", "device_id": f"eq.{device_id}"})

