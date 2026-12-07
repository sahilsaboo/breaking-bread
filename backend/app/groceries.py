"""Groceries: one shopping list per browser, kept with the favorites sync code
(docs/decisions.md #25, GitHub issue #52).

The list is made of sources:
- "week": My week's grocery list (after its pantry check). The browser that
  changes My week sends the whole week here (`sync_week`), and the server
  rebuilds it with app/week.py, so it always matches the week page.
- "recipe:<key>": one recipe's grocery list, added from its plan page. Sending
  a week that includes the recipe removes it, so it isn't counted twice.
- "extra": things typed in ("paper towels").

Re-sending a source replaces its items but keeps each item's check-off and
store (matched by ingredient), so a list half-shopped stays half-shopped.

Splitting by store (docs/decisions.md #26, issue #53): the user picks the store
for each item. Prices are still estimates with no store data (decision #1), so
nothing is guessed. A pick applies to every item with that name on the list and
is remembered per browser (table grocery_store_prefs), so chicken picked for
Star Market lands there again next week. Each item also keeps its full Product,
so a real price source can fill in stores later.
"""

import re
from concurrent.futures import ThreadPoolExecutor
import secrets
import uuid
from datetime import UTC, datetime

from app import favorites
from app.costs import to_cents
from app.models import (
    GroceryEntry,
    GroceryList,
    GroceryShare,
    GroceryStorePicks,
    GroceryUpdate,
    MealPlan,
    RecipeGroceriesRequest,
    WeekRequest,
)
from app.pipeline.plan import build_plan
from app.pipeline.result import Extraction
from app.week import WeekError, build_week

TABLE = "grocery_items"
PREFS = "grocery_store_prefs"
SHARES = "grocery_shares"
# For database calls a request can make at the same time.
_pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="groceries")
# A shared list's id in the API paths, in place of the owner's device id (decision #28).
SHARE_PREFIX = "gl_"
_SHARE_GONE = "This shared grocery list was turned off, or the link is wrong. Ask for a new link."
WEEK = "week"
EXTRA = "extra"
MAX_EXTRAS = 100
# Offered to everyone; users add their own (decided by Sahil, docs/decisions.md #26).
SUGGESTED_STORES = ("Trader Joe's", "Whole Foods", "Target")
MAX_OWN_STORES = 20
_UNAVAILABLE = "Your grocery list isn't available right now. Try again soon."


class Rejected(ValueError):
    """A request the list can't take; the message is shown to the user."""


def _call(method: str, table: str = TABLE, **kwargs):
    try:
        return favorites._call(method, table, **kwargs)
    except favorites.FavoritesUnavailable as e:
        raise favorites.FavoritesUnavailable(_UNAVAILABLE) from e


def owner(list_id: str) -> str:
    """The device whose list this is. `list_id` is the browser's own device id, or
    "gl_<token>" from a share link, which gives the same list without the owner's
    device id (that would also open their favorites and history)."""
    if list_id.startswith(SHARE_PREFIX):
        token = list_id[len(SHARE_PREFIX):]
        rows = None
        if re.fullmatch(r"[A-Za-z0-9_-]{16,64}", token):
            rows = _call("GET", SHARES, params={"token": f"eq.{token}", "select": "device_id"})
        if not rows:
            raise favorites.NotFound(_SHARE_GONE)
        return favorites._require_device(rows[0]["device_id"])
    return favorites._require_device(list_id)


def share(device_id: str) -> GroceryShare:
    """This browser's share link, made the first time. Only the owner can share."""
    device_id = favorites._require_device(device_id)
    rows = _call("GET", SHARES, params={"device_id": f"eq.{device_id}", "select": "token"})
    if rows:
        token = rows[0]["token"]
    else:
        token = secrets.token_urlsafe(12)  # 16 characters, about 96 random bits
        _call("POST", SHARES, json={"token": token, "device_id": device_id}, prefer="return=minimal")
    return GroceryShare(token=token, path=f"/g/{token}")


def stop_sharing(device_id: str) -> None:
    """Turn the link off. Sharing again makes a new link."""
    device_id = favorites._require_device(device_id)
    _call("DELETE", SHARES, params={"device_id": f"eq.{device_id}"}, prefer="return=minimal")


def name_key(name: str) -> str:
    """How store picks match items: "Chicken  Breast" and "chicken breast" are one item."""
    return " ".join(name.lower().split())


def quoted_in(values: list[str]) -> str:
    """A PostgREST in.(...) list, quoted so names with commas or spaces work."""
    return "(" + ",".join('"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"' for v in values) + ")"


def _prefs(device_id: str) -> dict[str, str]:
    rows = _call("GET", PREFS, params={"device_id": f"eq.{device_id}", "select": "item_name,store"}) or []
    return {r["item_name"]: r["store"] for r in rows}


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
    # The items and the remembered store picks don't depend on each other: ask for both at once.
    rows_call = _pool.submit(_rows, device_id)
    prefs_call = _pool.submit(_prefs, device_id)
    rows, prefs = rows_call.result(), prefs_call.result()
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
    own = _own_stores(rows, prefs)
    return GroceryList(
        items=items,
        total=to_cents(sum(i.line_total for i in priced)),
        remaining=to_cents(sum(i.line_total for i in priced if not i.checked)),
        stores=[*SUGGESTED_STORES, *own],
        own_stores=own,
    )


def _own_stores(rows: list[dict], prefs: dict[str, str]) -> list[str]:
    """Stores the user added: any picked store that isn't a suggested one, A to Z."""
    suggested = {s.casefold() for s in SUGGESTED_STORES}
    seen: dict[str, str] = {}
    for store in [*(r.get("store") for r in rows), *prefs.values()]:
        if store and store.casefold() not in suggested:
            seen.setdefault(store.casefold(), store)
    return sorted(seen.values(), key=str.casefold)


def _replace(device_id: str, source: str, title: str | None, items: list[dict]) -> None:
    """Swap one source's items, keeping check-offs and stores for items still on it.
    New items go to the store picked for that name before, if any."""
    kept = {r["item_key"]: r for r in _rows(device_id, source)}
    prefs = _prefs(device_id) if items else {}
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
            "store": old.get("store") or prefs.get(name_key(item["name"])),
        })
    _call("POST", json=rows, prefer="return=minimal")


def get_list(device_id: str) -> GroceryList:
    return _list(owner(device_id))


def sync_week(device_id: str, body: WeekRequest) -> GroceryList:
    device_id = owner(device_id)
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
    # A recipe added on its own and also in the week would be on the list twice,
    # doubling its cost: the week's list covers it now.
    duplicates = ",".join(f'"recipe:{r.key}"' for r in body.recipes)
    _call("DELETE", params={"device_id": f"eq.{device_id}", "source": f"in.({duplicates})"}, prefer="return=minimal")
    return _list(device_id)


def recipe_source(plan: MealPlan) -> str:
    return f"recipe:{plan.recipe_key or plan.recipe_id}"


def add_recipe(device_id: str, body: RecipeGroceriesRequest, extraction: Extraction) -> GroceryList:
    device_id = owner(device_id)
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
    device_id = owner(device_id)
    _call("DELETE", params={"device_id": f"eq.{device_id}", "source": f"eq.{source}"}, prefer="return=minimal")
    return _list(device_id)


def add_extra(device_id: str, name: str) -> GroceryList:
    device_id = owner(device_id)
    name = " ".join(name.split())
    if not name:
        raise Rejected("Type what you want to add.")
    if len(_rows(device_id, EXTRA)) >= MAX_EXTRAS:
        raise Rejected(f"Your list has {MAX_EXTRAS} extra items already. Clear some first.")
    _call("POST", json={
        "device_id": device_id, "source": EXTRA, "item_key": f"extra-{uuid.uuid4().hex}", "name": name,
        "position": 0, "checked": False, "store": _prefs(device_id).get(name_key(name)),
    }, prefer="return=minimal")
    return _list(device_id)


def _item_id(item_id: str) -> str:
    try:
        return str(uuid.UUID(item_id))
    except ValueError as e:
        raise favorites.NotFound("That item isn't on your list.") from e


def update_item(device_id: str, item_id: str, body: GroceryUpdate) -> GroceryList:
    """Check an item off, or pick its store. A store applies to every item with the
    same name and is remembered for next time; clearing it forgets it."""
    device_id = owner(device_id)
    item_id = _item_id(item_id)
    rows = _rows(device_id)
    item = next((r for r in rows if r["id"] == item_id), None)
    if item is None:
        raise favorites.NotFound("That item isn't on your list.")
    if body.checked is not None:
        _call("PATCH", params={"id": f"eq.{item_id}", "device_id": f"eq.{device_id}"},
              json={"checked": body.checked}, prefer="return=minimal")
    if body.clear_store or body.store is not None:
        store = None if body.clear_store else _store_name(device_id, rows, body.store or "")
        _set_store(device_id, rows, {name_key(item["name"])}, store)
    return _list(device_id)


def set_stores(device_id: str, body: GroceryStorePicks) -> GroceryList:
    """Buy several items at one store (or at none), in one go. Like picking each one:
    other items with the same names move too, and the picks are remembered."""
    device_id = owner(device_id)
    wanted = {_item_id(i) for i in body.item_ids}
    rows = _rows(device_id)
    chosen = [r for r in rows if r["id"] in wanted]
    if not chosen:
        raise favorites.NotFound("Those items aren't on your list.")
    store = _store_name(device_id, rows, body.store) if body.store is not None else None
    _set_store(device_id, rows, {name_key(r["name"]) for r in chosen}, store)
    return _list(device_id)


def _store_name(device_id: str, rows: list[dict], raw: str) -> str | None:
    """The store as the user typed it, with spaces tidied, or spelled like one they
    already have when only the capitals differ ("target" -> "Target"). A new store
    typed all in lowercase gets capitals ("h mart" -> "H Mart"); anything else
    is kept as typed ("CVS", "McDonald's")."""
    name = " ".join(raw.split())
    if not name:
        return None
    own = _own_stores(rows, _prefs(device_id))
    for known in (*SUGGESTED_STORES, *own):
        if known.casefold() == name.casefold():
            return known
    if len(own) >= MAX_OWN_STORES:
        raise Rejected(f"You have {MAX_OWN_STORES} stores already. Forget one you don't use first.")
    if name == name.lower():
        name = " ".join(word[:1].upper() + word[1:] for word in name.split())
    return name


def _set_store(device_id: str, rows: list[dict], keys: set[str], store: str | None) -> None:
    """Every item whose name is in `keys` goes to `store` (None: no store), remembered per name."""
    ids = [r["id"] for r in rows if name_key(r["name"]) in keys]
    if ids:
        _call("PATCH", params={"id": f"in.({','.join(ids)})", "device_id": f"eq.{device_id}"},
              json={"store": store}, prefer="return=minimal")
    if store:
        now = datetime.now(UTC).isoformat()
        _call("POST", PREFS, json=[
            {"device_id": device_id, "item_name": key, "store": store, "updated_at": now} for key in sorted(keys)
        ], prefer="resolution=merge-duplicates,return=minimal")
    else:
        _call("DELETE", PREFS, params={"device_id": f"eq.{device_id}", "item_name": f"in.{quoted_in(sorted(keys))}"},
              prefer="return=minimal")


def forget_store(device_id: str, store: str) -> GroceryList:
    """Take a store off every item and stop offering it (for a typo or a store
    the user stopped going to)."""
    device_id = owner(device_id)
    target = " ".join(store.split()).casefold()
    rows = _rows(device_id)
    ids = [r["id"] for r in rows if (r.get("store") or "").casefold() == target]
    if ids:
        _call("PATCH", params={"id": f"in.({','.join(ids)})", "device_id": f"eq.{device_id}"},
              json={"store": None}, prefer="return=minimal")
    for spelling in {s for s in _prefs(device_id).values() if s.casefold() == target}:
        _call("DELETE", PREFS, params={"device_id": f"eq.{device_id}", "store": f"eq.{spelling}"},
              prefer="return=minimal")
    return _list(device_id)


def delete_item(device_id: str, item_id: str) -> GroceryList:
    device_id = owner(device_id)
    _call("DELETE", params={"id": f"eq.{_item_id(item_id)}", "device_id": f"eq.{device_id}"}, prefer="return=minimal")
    return _list(device_id)


def clear_checked(device_id: str) -> GroceryList:
    """Remove checked-off items. Checked week or recipe items come back unchecked if
    that source is sent again with them still on it."""
    device_id = owner(device_id)
    _call("DELETE", params={"device_id": f"eq.{device_id}", "checked": "eq.true"}, prefer="return=minimal")
    return _list(device_id)
