"""Favorites without accounts (docs/decisions.md #15).

Each browser gets a random device id, kept in its local storage, plus a
two-word sync code (e.g. CrispyBasil) that brings the same favorites back
after clearing site data or on another device. Anyone who has the code can
see and change those favorites; that's the trade for having no login, and
favorites aren't sensitive.

Every saved recipe adds one to its shared count, which orders the Popular
list on the landing page. All data lives in Supabase; see supabase/migrations/.
"""

import logging
import re
import secrets
import time
import uuid
from datetime import UTC, datetime

from app.adapters import supabase
from app.models import QUICK_MINUTES, Device, FavoriteState, RecipeFilter, SharedRecipe
from app.pipeline.facts import card_fields

log = logging.getLogger(__name__)

# Food-friendly words; 120 x 124 = 14,880 codes. Codes are checked for
# collisions, never reused, and matched without regard to capitals.
ADJECTIVES = """
Amber Bold Brave Breezy Bright Brisk Bubbly Buttery Calm Candied Caramel Cheery
Chewy Chill Chunky Citrus Clever Cocoa Comfy Cozy Creamy Crispy Crunchy Curly
Daring Dewy Dreamy Dusky Eager Easy Fancy Fizzy Fluffy Fresh Frosty Fruity
Fuzzy Gentle Giddy Glazed Golden Grand Happy Hearty Herby Honest Honey Jolly
Juicy Keen Kind Lemony Lively Loaded Lucky Mellow Merry Mighty Minty Misty
Nifty Nimble Nutty Peachy Peppy Perky Plucky Plump Polite Proud Quick Quiet
Rapid Ripe Roasted Rosy Rustic Salty Saucy Savory Simple Smoky Smooth Snappy
Snug Sour Sparkly Spicy Sprightly Steady Sticky Stout Sugary Sunny Super Sweet
Swift Tangy Tasty Tender Tidy Toasty Trusty Tidal Velvet Vivid Warm Wavy
Whole Wild Witty Zany Zesty Zippy Bouncy Cheeky Dandy Frothy Glossy Hasty
""".split()
NOUNS = """
Almond Apple Apricot Bagel Banana Basil Bean Berry Biscuit Bread Broccoli
Brownie Bun Burrito Butter Cabbage Cake Carrot Cashew Celery Cheddar Cherry
Chili Chive Cocoa Coconut Cookie Corn Cracker Crepe Cumin Cupcake Curry Date
Donut Dumpling Fig Garlic Ginger Granola Grape Gravy Hazelnut Honey Hummus
Kale Kiwi Leek Lemon Lentil Lime Mango Maple Melon Mint Muffin Mushroom
Noodle Nutmeg Oat Olive Onion Orange Oregano Pancake Papaya Paprika Parsley
Pasta Peach Peanut Pear Pecan Pepper Pickle Pie Pita Plum Popcorn Potato
Pretzel Pudding Pumpkin Quinoa Radish Raisin Ramen Rice Risotto Saffron Sage
Salsa Scone Sesame Shallot Sorbet Spinach Sprout Squash Strudel Sushi Taco
Thyme Toast Tofu Tomato Truffle Tulip Turnip Vanilla Waffle Walnut Wasabi
Yam Yogurt Zucchini Falafel Gnocchi Kimchi Mochi Nacho Pesto Samosa Tahini
""".split()

CODE_PATTERN = re.compile(r"^[A-Za-z]{4,40}$")


class FavoritesUnavailable(Exception):
    """The shared database isn't configured or isn't answering."""


class NotFound(Exception):
    pass


class _Conflict(Exception):
    """A unique or foreign-key check failed in the database (HTTP 409)."""

    def __init__(self, body: str):
        self.body = body


def _call(method: str, table: str, **kwargs):
    if not supabase.configured():
        raise FavoritesUnavailable("Favorites aren't set up on this server.")
    try:
        return supabase.request(method, table, **kwargs)
    except supabase.SupabaseError as e:
        if e.status == 409:
            raise _Conflict(e.body) from e
        log.warning("Favorites call failed: %s", e)
        raise FavoritesUnavailable("Favorites aren't available right now. Try again soon.") from e


def new_code() -> str:
    return secrets.choice(ADJECTIVES) + secrets.choice(NOUNS)


def create_device() -> Device:
    # One insert; the unique index on the code catches the rare repeat.
    for _ in range(20):
        try:
            rows = _call("POST", "devices", json={"sync_code": new_code()}, prefer="return=representation")
        except _Conflict:
            continue
        return Device(device_id=rows[0]["id"], sync_code=rows[0]["sync_code"])
    raise FavoritesUnavailable("Couldn't make a sync code. Try again.")


def restore(sync_code: str) -> Device:
    code = sync_code.strip().replace(" ", "")
    if not CODE_PATTERN.match(code):
        raise NotFound("That code should be two words, like CrispyBasil.")
    rows = _call("GET", "devices", params={"sync_code": f"ilike.{code}", "select": "id,sync_code"})
    if not rows:
        raise NotFound("We couldn't find that code. Check the spelling and try again.")
    _touch(rows[0]["id"])
    return Device(device_id=rows[0]["id"], sync_code=rows[0]["sync_code"])


def _device_id(device_id: str) -> str:
    try:
        return str(uuid.UUID(device_id))
    except ValueError as e:
        raise NotFound("Unknown device.") from e


# Every device-scoped request used to look the device up and update its
# last_seen_at: two database round trips before any real work. Both are now
# remembered in this process for a while (lost on restart, which is fine).
# last_seen_at only matters for the 30-day cleanup, so hourly is plenty; a
# device the cleanup removes was unseen for 30 days, so it isn't in here.
KNOWN_FOR = 600  # seconds a device stays checked
TOUCH_EVERY = 3600  # seconds between last_seen_at updates
_known: dict[str, float] = {}
_touched: dict[str, float] = {}


def forget_known_devices() -> None:
    """Drop the remembered checks (tests use a fresh database each time)."""
    _known.clear()
    _touched.clear()


def _touch(device_id: str) -> None:
    now = time.monotonic()
    if now - _touched.get(device_id, -TOUCH_EVERY) < TOUCH_EVERY:
        return
    _call(
        "PATCH", "devices", params={"id": f"eq.{device_id}"},
        json={"last_seen_at": datetime.now(UTC).isoformat()}, prefer="return=minimal",
    )
    _touched[device_id] = now


def _require_device(device_id: str) -> str:
    device_id = _device_id(device_id)
    now = time.monotonic()
    if now - _known.get(device_id, -KNOWN_FOR) >= KNOWN_FOR:
        if not _call("GET", "devices", params={"id": f"eq.{device_id}", "select": "id"}):
            _known.pop(device_id, None)
            raise NotFound("Unknown device.")
        _known[device_id] = now
    _touch(device_id)
    return device_id


def _count(recipe_key: str) -> int:
    rows = _call("GET", "recipes", params={"key": f"eq.{recipe_key}", "select": "favorite_count"})
    return rows[0]["favorite_count"] if rows else 0


def state(device_id: str, recipe_key: str) -> FavoriteState:
    device_id = _device_id(device_id)
    saved = _call(
        "GET", "favorites",
        params={"device_id": f"eq.{device_id}", "recipe_key": f"eq.{recipe_key}", "select": "recipe_key"},
    )
    return FavoriteState(recipe_key=recipe_key, favorited=bool(saved), favorite_count=_count(recipe_key))


def set_favorite(device_id: str, recipe_key: str, favorited: bool) -> FavoriteState:
    """Two database calls: change the favorite, then read the new count. The
    database itself rejects an unknown device or recipe (foreign keys)."""
    device_id = _device_id(device_id)
    if favorited:
        try:
            _call(
                "POST", "favorites", json={"device_id": device_id, "recipe_key": recipe_key},
                prefer="resolution=ignore-duplicates,return=minimal",
            )
        except _Conflict as e:
            if "device_id" in e.body:
                raise NotFound("Unknown device.") from e
            raise NotFound("That recipe isn't saved yet. Open it from its video link first.") from e
    else:
        _call(
            "DELETE", "favorites",
            params={"device_id": f"eq.{device_id}", "recipe_key": f"eq.{recipe_key}"}, prefer="return=minimal",
        )
    return FavoriteState(recipe_key=recipe_key, favorited=favorited, favorite_count=_count(recipe_key))


_BASE_FIELDS = "key,title,creator,source_url,favorite_count"
# Time and diet tags for the cards, read out of the stored recipe JSON (no extra columns).
_FACT_FIELDS = "facts:data->facts,macros:data->macros_total,servings:data->recipe->servings"
# Off when the database predates migration 0003 (no thumbnail_url column yet),
# so the lists keep working without pictures until it's run.
_thumbnail_column = True


def _recipe_fields() -> str:
    return _BASE_FIELDS + (",thumbnail_url" if _thumbnail_column else "") + "," + _FACT_FIELDS


def card(row: dict) -> SharedRecipe:
    """A recipe card from a row selected with _recipe_fields()."""
    base = {k: row.get(k) for k in ("key", "title", "creator", "source_url", "favorite_count", "thumbnail_url")}
    return SharedRecipe(**base, **card_fields(row))


def matches(recipe: SharedRecipe, filters: list[RecipeFilter]) -> bool:
    """Every filter fits. Recipes without time estimates yet never count as quick."""
    for f in filters:
        if f == "quick":
            if recipe.total_minutes is None or recipe.total_minutes > QUICK_MINUTES:
                return False
        elif f not in recipe.diet_tags:
            return False
    return True


def _get_recipes(table: str, params: dict[str, str]) -> list:
    """A GET that selects recipe fields, retried without thumbnail_url if that column is missing."""
    global _thumbnail_column
    while True:
        try:
            return supabase.request("GET", table, params={k: v.format(fields=_recipe_fields()) for k, v in params.items()}) or []
        except supabase.SupabaseError as e:
            if _thumbnail_column and "thumbnail_url" in (e.body or str(e)):
                log.warning("recipes.thumbnail_url is missing; run supabase/migrations/0003. Lists show no pictures.")
                _thumbnail_column = False
                continue
            raise


def list_favorites(device_id: str) -> list[SharedRecipe]:
    device_id = _require_device(device_id)
    try:
        rows = _get_recipes(
            "favorites",
            {"device_id": f"eq.{device_id}", "select": "created_at,recipes({fields})", "order": "created_at.desc"},
        )
    except supabase.SupabaseError as e:
        log.warning("Favorites call failed: %s", e)
        raise FavoritesUnavailable("Favorites aren't available right now. Try again soon.") from e
    return [card(r["recipes"]) for r in rows if r.get("recipes")]


def popular(limit: int = 12, filters: list[RecipeFilter] | None = None) -> list[SharedRecipe]:
    """Every recipe in the shared database, most saved first, then most
    recently used. Unused, unsaved ones age out after 30 days. With filters
    (diet tags, "quick"), only recipes that fit all of them; the catalog is
    small (tens of recipes), so they're filtered here rather than in SQL."""
    if not supabase.configured():
        return []  # The home page just leaves the section out.
    params = {"select": "{fields}", "order": "favorite_count.desc,last_used_at.desc"}
    if not filters:
        params["limit"] = str(limit)
    try:
        rows = _get_recipes("recipes", params)
    except supabase.SupabaseError as e:
        log.warning("Popular recipes call failed: %s", e)
        return []
    cards = [card(r) for r in rows]
    if filters:
        cards = [c for c in cards if matches(c, filters)]
    return cards[:limit]


def shared(key: str) -> SharedRecipe | None:
    """One shared recipe by its video key (tiktok:<id>), for share links. None if
    it isn't in the shared database (never processed, or cleaned up)."""
    if not supabase.configured():
        return None
    try:
        rows = _get_recipes("recipes", {"key": f"eq.{key}", "select": "{fields}"})
    except supabase.SupabaseError as e:
        log.warning("Shared recipe lookup failed for %s: %s", key, e)
        return None
    return card(rows[0]) if rows else None


def recipes_by_keys(keys: list[str]) -> list[SharedRecipe]:
    """Card fields for several recipes at once (vibe search results)."""
    if not keys or not supabase.configured():
        return []
    quoted = ",".join('"' + k.replace('"', "") + '"' for k in keys)
    rows = _get_recipes("recipes", {"key": f"in.({quoted})", "select": "{fields}"})
    return [card(r) for r in rows]
