"""Social cook-along: friends cook one recipe at the same time, each at their
own pace, and see where everyone is (docs/decisions.md #20).

A room is a 6-character code for a shared recipe (and serving size). Members
are just a first name and the step they're on; there are no accounts. Each
browser keeps its member id for the room and checks in every few seconds
(`touch`), which keeps "online" honest and updates its step. Rooms expire
after a day (supabase/migrations/0005). Everything goes through the backend's
secret key, like favorites.
"""

import secrets
import uuid
from datetime import UTC, datetime, timedelta

from app import favorites, moderation
from app.favorites import NotFound
from app.models import CookAlong, CookAlongMember, CookAlongSeat, CookAlongUpdate, JoinCookAlong, NewCookAlong

ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I/L: easy to read aloud
MAX_MEMBERS = 12
ONLINE_SECONDS = 30
REACTION_SECONDS = 60  # a reaction shows for a minute, then clears


class Rejected(Exception):
    """Can't do that; the message says why in plain words."""


def _now() -> datetime:
    return datetime.now(UTC)


def _code(code: str) -> str:
    code = code.strip().upper()
    if len(code) != 6 or any(c not in ALPHABET for c in code):
        raise NotFound("We couldn't find that cook-along. Check the link.")
    return code


def _member_id(member_id: str) -> str:
    try:
        return str(uuid.UUID(member_id))
    except ValueError as e:
        raise NotFound("You're not in this cook-along.") from e


def _name(name: str) -> str:
    name = " ".join(name.split())
    if not name:
        raise Rejected("Enter a first name so friends know who's who.")
    if reason := moderation.check(name, field="name", max_length=moderation.MAX_NAME):
        raise Rejected(reason)
    return name


def _parse(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00"))


def room(code: str) -> CookAlong:
    code = _code(code)
    rows = favorites._call(
        "GET", "cookalongs", params={"code": f"eq.{code}", "select": "code,recipe_key,servings,expires_at,recipes(title,source_url)"}
    )
    if not rows or _parse(rows[0]["expires_at"]) < _now():
        raise NotFound("This cook-along has ended. Start a new one from the recipe.")
    r = rows[0]
    members = favorites._call(
        "GET", "cookalong_members", params={"code": f"eq.{code}", "select": "*", "order": "joined_at.asc"}
    ) or []
    cutoff = _now() - timedelta(seconds=ONLINE_SECONDS)
    fresh = _now() - timedelta(seconds=REACTION_SECONDS)
    return CookAlong(
        code=code,
        recipe_key=r["recipe_key"],
        title=(r.get("recipes") or {}).get("title", ""),
        source_url=(r.get("recipes") or {}).get("source_url", ""),
        servings=r.get("servings"),
        expires_at=r["expires_at"],
        members=[
            CookAlongMember(
                id=m["id"],
                name=m["name"],
                step=m["step"],
                done=m["done"],
                # Only recent reactions, so browsers don't need their own clock to hide old ones.
                reaction=m.get("reaction") if m.get("reaction_at") and _parse(m["reaction_at"]) >= fresh else None,
                reaction_at=m.get("reaction_at") if m.get("reaction_at") and _parse(m["reaction_at"]) >= fresh else None,
                online=_parse(m["last_seen_at"]) >= cutoff,
            )
            for m in members
        ],
    )


def _add_member(code: str, name: str) -> str:
    rows = favorites._call(
        "POST", "cookalong_members", json={"code": code, "name": name}, prefer="return=representation"
    )
    return rows[0]["id"]


def create(new: NewCookAlong) -> CookAlongSeat:
    name = _name(new.name)
    if not favorites._call("GET", "recipes", params={"key": f"eq.{new.recipe_key}", "select": "key"}):
        raise NotFound("We couldn't find that recipe.")
    for _ in range(5):  # 31^6 codes; a collision is rare, so retry a few times
        code = "".join(secrets.choice(ALPHABET) for _ in range(6))
        try:
            favorites._call("POST", "cookalongs", json={"code": code, "recipe_key": new.recipe_key, "servings": new.servings},
                            prefer="return=minimal")
            break
        except favorites._Conflict:
            continue
    else:
        raise Rejected("Couldn't start a cook-along right now. Try again.")
    member_id = _add_member(code, name)
    return CookAlongSeat(room=room(code), member_id=member_id)


def join(code: str, body: JoinCookAlong) -> CookAlongSeat:
    current = room(code)
    if len(current.members) >= MAX_MEMBERS:
        raise Rejected(f"This cook-along is full ({MAX_MEMBERS} people).")
    member_id = _add_member(current.code, _name(body.name))
    return CookAlongSeat(room=room(current.code), member_id=member_id)


def touch(code: str, member_id: str, update: CookAlongUpdate) -> CookAlong:
    """Check in (keeps you "online"), and save your step, done, or reaction."""
    code, member_id = _code(code), _member_id(member_id)
    if not favorites._call(
        "GET", "cookalong_members", params={"id": f"eq.{member_id}", "code": f"eq.{code}", "select": "id"}
    ):
        raise NotFound("You're not in this cook-along.")
    patch: dict = {"last_seen_at": _now().isoformat()}
    if update.step is not None:
        patch["step"] = update.step
    if update.done is not None:
        patch["done"] = update.done
    if update.reaction is not None:
        patch["reaction"] = update.reaction
        patch["reaction_at"] = _now().isoformat()
    favorites._call("PATCH", "cookalong_members", params={"id": f"eq.{member_id}"}, json=patch, prefer="return=minimal")
    return room(code)


def leave(code: str, member_id: str) -> None:
    code, member_id = _code(code), _member_id(member_id)
    favorites._call("DELETE", "cookalong_members", params={"id": f"eq.{member_id}", "code": f"eq.{code}"})
