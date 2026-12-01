"""Cooking history: the dishes a browser has cooked, with dates (docs/decisions.md #23).

A cook is recorded when someone reaches "You cooked it!" in cook mode, under
the browser's favorites device id, so it follows the sync code to other
devices like favorites do. Finishing the same recipe again within a few hours
(a refresh, or "See the steps again") doesn't add a second entry. The list
shows each recipe's card, the servings cooked, and this browser's star rating.
Only shared recipes (video links) can be recorded; pasted text has no key.
"""

import uuid
from datetime import UTC, datetime, timedelta

from app import favorites
from app.adapters import supabase
from app.models import CookEntry, NewCook

REPEAT_WINDOW = timedelta(hours=6)
MAX_ENTRIES = 100

_FIELDS = "id,recipe_key,servings,cooked_at,recipes({fields})"


def _entries(rows: list, stars: dict[str, int]) -> list[CookEntry]:
    return [
        CookEntry(
            id=r["id"],
            recipe=favorites.card(r["recipes"]),
            cooked_at=r["cooked_at"],
            servings=r.get("servings"),
            stars=stars.get(r["recipe_key"]),
        )
        for r in rows
        if r.get("recipes")
    ]


def _stars(device_id: str) -> dict[str, int]:
    rows = favorites._call("GET", "ratings", params={"device_id": f"eq.{device_id}", "select": "recipe_key,stars"})
    return {r["recipe_key"]: r["stars"] for r in rows or []}


def _get(params: dict[str, str]) -> list:
    try:
        return favorites._get_recipes("cooks", params)
    except supabase.SupabaseError as e:
        raise favorites.FavoritesUnavailable("Your cooking history isn't available right now. Try again soon.") from e


def record(device_id: str, body: NewCook) -> CookEntry:
    device_id = favorites._require_device(device_id)
    since = (datetime.now(UTC) - REPEAT_WINDOW).isoformat()
    recent = _get({
        "device_id": f"eq.{device_id}", "recipe_key": f"eq.{body.recipe_key}", "cooked_at": f"gte.{since}",
        "select": _FIELDS, "order": "cooked_at.desc", "limit": "1",
    })
    if not recent:
        try:
            favorites._call(
                "POST", "cooks",
                json={"device_id": device_id, "recipe_key": body.recipe_key, "servings": body.servings},
                prefer="return=minimal",
            )
        except favorites._Conflict as e:
            # The foreign key on recipe_key: not a shared recipe (or cleaned up).
            raise favorites.NotFound("We couldn't find that recipe.") from e
        recent = _get({
            "device_id": f"eq.{device_id}", "recipe_key": f"eq.{body.recipe_key}",
            "select": _FIELDS, "order": "cooked_at.desc", "limit": "1",
        })
    entries = _entries(recent, _stars(device_id))
    if not entries:
        raise favorites.NotFound("We couldn't find that recipe.")
    return entries[0]


def list_history(device_id: str) -> list[CookEntry]:
    """Newest first, up to MAX_ENTRIES."""
    device_id = favorites._require_device(device_id)
    rows = _get({
        "device_id": f"eq.{device_id}", "select": _FIELDS, "order": "cooked_at.desc", "limit": str(MAX_ENTRIES),
    })
    return _entries(rows, _stars(device_id))


def delete(device_id: str, cook_id: str) -> None:
    device_id = favorites._require_device(device_id)
    try:
        cook_id = str(uuid.UUID(cook_id))
    except ValueError as e:
        raise favorites.NotFound("That entry isn't in your history.") from e
    found = favorites._call("GET", "cooks", params={"id": f"eq.{cook_id}", "device_id": f"eq.{device_id}", "select": "id"})
    if not found:
        raise favorites.NotFound("That entry isn't in your history.")
    favorites._call("DELETE", "cooks", params={"id": f"eq.{cook_id}", "device_id": f"eq.{device_id}"})
