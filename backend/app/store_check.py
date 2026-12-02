"""Does a store likely carry an item? (docs/decisions.md #27, GitHub issue #53)

There's no store inventory data until a price source is chosen (decision #1), so
this is Claude's estimate from what it knows about each chain, and the page
always calls it a guess. It's used two ways on the Groceries page:

- A warning: an item picked for a store that probably doesn't carry it
  ("Target may not carry this: no fresh fish counter"). The pick still stands.
- A suggestion: for an item with no store, a store already used on the list
  that likely carries it, so the list needs fewer stops. Still a tap to choose;
  nothing is assigned automatically (decision #26).

Answers are shared by everyone (table store_availability): whether a store
carries "chicken breast" doesn't depend on who asks, so each item and store is
asked about once. Bump CHECK_VERSION when the prompt changes so older answers
are asked again.
"""

import json
import logging
from collections import Counter
from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app import favorites, groceries
from app.adapters import claude
from app.models import ItemStoreChecks, StoreCheck, StoreHint, StoreHints
from app.pipeline.extract import pipeline_mode

log = logging.getLogger(__name__)

TABLE = "store_availability"
# 1: first version.
CHECK_VERSION = 1
# Pairs per Claude call; a whole list against two or three stores fits in one.
BATCH = 80
# Stores an item with no store is checked against for a suggestion: the ones the
# list already uses most (fewest extra stops).
SUGGEST_FROM = 3


class DraftCheck(BaseModel):
    item: str = Field(description="The item exactly as given")
    store: str = Field(description="The store exactly as given")
    carries: Literal["likely", "unlikely", "unsure"]
    note: str | None = Field(default=None, description="Only when unlikely: a few plain words on why, at most 8 words")


class DraftChecks(BaseModel):
    checks: list[DraftCheck]


SYSTEM = """You help college students in the Boston area split a grocery list across stores. For each
item and store you're given, say whether a typical location of that store usually sells the item,
in any brand, including the store's own brand.

- likely: a typical location usually has it.
- unlikely: a typical location usually doesn't. For example, a store with no fresh meat or seafood
  counter and no packaged version of the item, or a chain that doesn't sell that kind of product.
  Only say unlikely when you're fairly confident; a wrong "unlikely" sends someone to an extra store.
- unsure: you don't know the store (a local shop or a name you don't recognize), or it depends a lot
  on how big the location is.

Treat store names as the US chains most people know. Judge a regular location, not a specialty one.
note: only for unlikely, a few plain words a student would understand ("no fresh fish counter",
"sells only its own brand of snacks"). Otherwise null.
Answer once for every pair, using the item and store names exactly as written."""


def name_key(text: str) -> str:
    """Lowercase with single spaces: how items and stores are matched."""
    return " ".join(text.lower().split())


def _quoted(values: list[str]) -> str:
    """A PostgREST in.(...) list, quoted so names with commas or spaces work."""
    return "(" + ",".join('"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"' for v in values) + ")"


def _cached(items: set[str]) -> dict[tuple[str, str], StoreCheck]:
    if not items:
        return {}
    rows = favorites._call(
        "GET",
        TABLE,
        params={
            "item_name": f"in.{_quoted(sorted(items))}",
            "version": f"eq.{CHECK_VERSION}",
            "select": "item_name,store,carries,note",
        },
    ) or []
    return {
        (r["item_name"], r["store"]): StoreCheck(store=r["store"], carries=r["carries"], note=r.get("note"))
        for r in rows
    }


def _ask(pairs: list[tuple[str, str]], names: dict[tuple[str, str], tuple[str, str]]) -> dict[tuple[str, str], StoreCheck]:
    """One Claude call for these (item key, store key) pairs; returns the ones it answered."""
    by_item: dict[str, list[str]] = {}
    for pair in pairs:
        item, store = names[pair]
        by_item.setdefault(item, []).append(store)
    prompt = "<pairs>\n" + json.dumps(
        [{"item": item, "stores": stores} for item, stores in by_item.items()], ensure_ascii=False
    ) + "\n</pairs>"
    answer = claude.ask(system=SYSTEM, prompt=prompt, output=DraftChecks, effort="low", max_tokens=8000)
    wanted = set(pairs)
    found: dict[tuple[str, str], StoreCheck] = {}
    for c in answer.checks:
        pair = (name_key(c.item), name_key(c.store))
        if pair in wanted:
            note = " ".join(c.note.split())[:120] if c.carries == "unlikely" and c.note else None
            found[pair] = StoreCheck(store=pair[1], carries=c.carries, note=note or None)
    return found


def _save(found: dict[tuple[str, str], StoreCheck]) -> None:
    now = datetime.now(UTC).isoformat()
    rows = [
        {"item_name": item, "store": store, "carries": c.carries, "note": c.note, "version": CHECK_VERSION, "checked_at": now}
        for (item, store), c in found.items()
    ]
    if rows:
        favorites._call("POST", TABLE, json=rows, prefer="resolution=merge-duplicates,return=minimal")


def check(pairs: list[tuple[str, str]]) -> dict[tuple[str, str], StoreCheck]:
    """Answers for (item name, store name) pairs, keyed by (item key, store key).

    Saved answers first; the rest go to Claude in batches and are saved. A pair
    Claude couldn't answer is left out (the page treats it as unsure).
    """
    names = {(name_key(i), name_key(s)): (i, s) for i, s in pairs if i.strip() and s.strip()}
    if not names:
        return {}
    found = _cached({item for item, _ in names})
    found = {k: v for k, v in found.items() if k in names}
    missing = [pair for pair in names if pair not in found]
    # STUB: without Claude (tests, local runs with no key) nothing is guessed.
    if missing and pipeline_mode() == "real":
        for start in range(0, len(missing), BATCH):
            try:
                asked = _ask(missing[start : start + BATCH], names)
            except claude.ClaudeError as e:
                log.warning("Store check failed: %s", e)
                break
            try:
                _save(asked)
            except favorites.FavoritesUnavailable as e:
                log.warning("Couldn't save store checks: %s", e)
            found.update(asked)
    return found


def item_stores(device_id: str, item_id: str) -> ItemStoreChecks:
    """Every store in the picker, checked for one item."""
    listing = groceries.get_list(device_id)
    item = next((i for i in listing.items if i.id == item_id), None)
    if item is None:
        raise favorites.NotFound("That item isn't on your list.")
    found = check([(item.name, s) for s in listing.stores])
    return ItemStoreChecks(
        item_id=item.id,
        checks=[
            found.get((name_key(item.name), name_key(s)), StoreCheck(store=s, carries="unsure")).model_copy(update={"store": s})
            for s in listing.stores
        ],
    )


def hints(device_id: str) -> StoreHints:
    """Warnings for items picked for a store that probably doesn't carry them, and
    suggestions for items with no store from the stores the list already uses."""
    listing = groceries.get_list(device_id)
    open_items = [i for i in listing.items if not i.checked]
    used = Counter(i.store for i in open_items if i.store)
    # Most-used first, ties in the picker's order.
    order = {s: n for n, s in enumerate(listing.stores)}
    suggest_from = sorted(used, key=lambda s: (-used[s], order.get(s, len(order))))[:SUGGEST_FROM]

    pairs = []
    for i in open_items:
        pairs += [(i.name, i.store)] if i.store else [(i.name, s) for s in suggest_from]
    found = check(pairs)

    out: list[StoreHint] = []
    for i in open_items:
        if i.store:
            c = found.get((name_key(i.name), name_key(i.store)))
            if c and c.carries == "unlikely":
                out.append(StoreHint(item_id=i.id, unlikely=True, note=c.note))
            continue
        for s in suggest_from:
            c = found.get((name_key(i.name), name_key(s)))
            if c and c.carries == "likely":
                out.append(StoreHint(item_id=i.id, suggested_store=s))
                break
    return StoreHints(hints=out)
