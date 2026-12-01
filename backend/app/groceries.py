"""Groceries: one shopping list per browser, kept with the favorites sync code
(docs/decisions.md #25, GitHub issue #52).

The list is made of sources:
- "week": My week's grocery list (after its pantry check). The browser that
  changes My week sends the whole week here (`sync_week`), and the server
  rebuilds it with app/week.py, so it always matches the week page.
- "recipe:<key>": one recipe's grocery list, added from its plan page.
- "extra": things typed in ("paper towels").

Re-sending a source replaces its items but keeps each item's check-off and
store (matched by ingredient), so a list half-shopped stays half-shopped.

Built for splitting the list by store later (issue #53): every item keeps its
full Product (including the price source's store fields) and has a `store`
the user can set; the page groups items with one function that can group by
store instead of by source.
"""

import uuid

from app import favorites
from app.costs import to_cents
from app.models import (
    GroceryEntry,
    GroceryList,
    GroceryUpdate,
    MealPlan,
    RecipeGroceriesRequest,
    WeekRequest,
)
from app.pipeline.plan import build_plan
from app.pipeline.result import Extraction
from app.week import WeekError, build_week

TABLE = "grocery_items"
WEEK = "week"
EXTRA = "extra"
MAX_EXTRAS = 100
_UNAVAILABLE = "Your grocery list isn't available right now. Try again soon."


class Rejected(ValueError):
    """A request the list can't take; the message is shown to the user."""


def _call(method: str, **kwargs):
    try:
        return favorites._call(method, TABLE, **kwargs)
    except favorites.FavoritesUnavailable as e:
        raise favorites.FavoritesUnavailable(_UNAVAILABLE) from e


def _rows(device_id: str, source: str | None = None) -> list[dict]:
    params = {"device_id": f"eq.{device_id}", "select": "*", "order": "created_at.asc,position.asc"}
    if source is not None:
        params["source"] = f"eq.{source}"
    return _call("GET", params=params) or []


def _entry(row: dict) -> GroceryEntry:
    return GroceryEntry(
        id=row["id"],
        source=row["source"],
        source_title=row.get("source_title"),
        name=row["name"],
        product=row.get("product"),
        packages=row.get("packages"),
        line_total=row.get("line_total"),
        recipes=row.get("recipes") or [],
        checked=bool(row.get("checked")),
        store=row.get("store"),
    )


def _list(device_id: str) -> GroceryList:
    rows = _rows(device_id)
    # Week first, then each recipe in the order it was added, then extras.
    first_seen: dict[str, int] = {}
    for n, r in enumerate(rows):
        first_seen.setdefault(r["source"], n)

    def rank(r: dict) -> tuple:
        source = r["source"]
        group = 0 if source == WEEK else 2 if source == EXTRA else 1
        return (group, first_seen[source], r.get("position") or 0)

    items = [_entry(r) for r in sorted(rows, key=rank)]
    priced = [i for i in items if i.line_total is not None]
    return GroceryList(
        items=items,
        total=to_cents(sum(i.line_total for i in priced)),
        remaining=to_cents(sum(i.line_total for i in priced if not i.checked)),
    )


def _replace(device_id: str, source: str, title: str | None, items: list[dict]) -> None:
    """Swap one source's items, keeping check-offs and stores for items still on it."""
    kept = {r["item_key"]: r for r in _rows(device_id, source)}
    _call("DELETE", params={"device_id": f"eq.{device_id}", "source": f"eq.{source}"}, prefer="return=minimal")
    if not items:
        return
    rows = []
    for n, item in enumerate(items):
        old = kept.get(item["item_key"], {})
        rows.append({
            **item,
            "device_id": device_id,
            "source": source,
            "source_title": title,
            "position": n,
            "checked": bool(old.get("checked")),
            "store": old.get("store"),
        })
    _call("POST", json=rows, prefer="return=minimal")


def get_list(device_id: str) -> GroceryList:
    return _list(favorites._require_device(device_id))


def sync_week(device_id: str, body: WeekRequest) -> GroceryList:
    device_id = favorites._require_device(device_id)
    try:
        plan = build_week(body, ignore_unknown_owned=True)
    except WeekError as e:
        raise favorites.NotFound(str(e)) from e
    _replace(device_id, WEEK, None, [
        {
            "item_key": g.ingredient_id,
            "name": g.name,
            "product": g.product.model_dump(mode="json"),
            "packages": g.packages,
            "line_total": g.line_total,
            "recipes": g.recipes,
        }
        for g in plan.grocery_list
    ])
    return _list(device_id)


def recipe_source(plan: MealPlan) -> str:
    return f"recipe:{plan.recipe_key or plan.recipe_id}"


def add_recipe(device_id: str, body: RecipeGroceriesRequest, extraction: Extraction) -> GroceryList:
    device_id = favorites._require_device(device_id)
    plan = build_plan(extraction, None, body.owned_ingredient_ids, body.servings)
    _replace(device_id, recipe_source(plan), plan.title, [
        {
            "item_key": g.ingredient_id,
            "name": g.name,
            "product": g.product.model_dump(mode="json"),
            "packages": g.packages,
            "line_total": g.line_total,
            "recipes": [],
        }
        for g in plan.grocery_list
    ])
    return _list(device_id)


def clear_source(device_id: str, source: str) -> GroceryList:
    device_id = favorites._require_device(device_id)
    _call("DELETE", params={"device_id": f"eq.{device_id}", "source": f"eq.{source}"}, prefer="return=minimal")
    return _list(device_id)


def add_extra(device_id: str, name: str) -> GroceryList:
    device_id = favorites._require_device(device_id)
    name = " ".join(name.split())
    if not name:
        raise Rejected("Type what you want to add.")
    if len(_rows(device_id, EXTRA)) >= MAX_EXTRAS:
        raise Rejected(f"Your list has {MAX_EXTRAS} extra items already. Clear some first.")
    _call("POST", json={
        "device_id": device_id, "source": EXTRA, "item_key": f"extra-{uuid.uuid4().hex}", "name": name,
        "position": 0, "checked": False,
    }, prefer="return=minimal")
    return _list(device_id)


def _item_id(item_id: str) -> str:
    try:
        return str(uuid.UUID(item_id))
    except ValueError as e:
        raise favorites.NotFound("That item isn't on your list.") from e


def update_item(device_id: str, item_id: str, body: GroceryUpdate) -> GroceryList:
    device_id = favorites._require_device(device_id)
    item_id = _item_id(item_id)
    change: dict = {}
    if body.checked is not None:
        change["checked"] = body.checked
    if body.clear_store:
        change["store"] = None
    elif body.store is not None:
        change["store"] = " ".join(body.store.split()) or None
    if not _call("GET", params={"id": f"eq.{item_id}", "device_id": f"eq.{device_id}", "select": "id"}):
        raise favorites.NotFound("That item isn't on your list.")
    if change:
        _call("PATCH", params={"id": f"eq.{item_id}", "device_id": f"eq.{device_id}"}, json=change,
              prefer="return=minimal")
    return _list(device_id)


def delete_item(device_id: str, item_id: str) -> GroceryList:
    device_id = favorites._require_device(device_id)
    _call("DELETE", params={"id": f"eq.{_item_id(item_id)}", "device_id": f"eq.{device_id}"}, prefer="return=minimal")
    return _list(device_id)


def clear_checked(device_id: str) -> GroceryList:
    """Remove checked-off items. Checked week or recipe items come back unchecked if
    that source is sent again with them still on it."""
    device_id = favorites._require_device(device_id)
    _call("DELETE", params={"device_id": f"eq.{device_id}", "checked": "eq.true"}, prefer="return=minimal")
    return _list(device_id)
