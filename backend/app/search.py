"""Vibe search over the shared recipes: "cozy and cheap", "high protein, no oven".

The shared database is small (tens of recipes), so search sends Claude a short
summary of every recipe (ingredients, cost and protein per serving, cooking
time) with the user's words and asks for the best matches with a one-line
reason. If Claude fails, or in stub mode, a plain keyword match is used.
Scope change recorded in docs/decisions.md #16.
"""

import json
import logging
import re
import threading
import time

from pydantic import BaseModel, Field

from app import favorites
from app.adapters import claude, supabase
from app.costs import compute_costs
from app.models import Ingredient, Product, SearchResult
from app.pipeline.facts import HIGH_PROTEIN_GRAMS, card_fields

log = logging.getLogger(__name__)

MAX_RESULTS = 6
CATALOG_SECONDS = 600  # rebuild the summaries at most every 10 minutes
_lock = threading.Lock()
_catalog: tuple[float, list[dict]] | None = None
_answers: dict[str, list[SearchResult]] = {}  # same words, same catalog -> same answer


def _summary(row: dict) -> dict | None:
    """What Claude needs to judge a vibe, kept short."""
    try:
        data = row["data"]
        servings = data["recipe"]["servings"]["value"]
        products = {k: Product.model_validate(p) for k, p in data.get("products", {}).items()}
        ingredients = [
            Ingredient.model_validate(i).model_copy(update={"product": products.get(i["id"])})
            for i in data["recipe"]["ingredients"]
        ]
        macros = data.get("macros_total") or {}
        timed = sum(s.get("timer_seconds") or 0 for s in data.get("steps", []))
        card = card_fields({"facts": data.get("facts"), "macros": macros, "servings": data["recipe"]["servings"]})
        return {
            "key": row["key"],
            "title": row["title"],
            "ingredients": [i.name for i in ingredients],
            "servings": servings,
            "cost_per_serving_usd": compute_costs(ingredients, servings).per_meal,
            "calories_per_serving": round((macros.get("calories") or 0) / servings),
            "protein_g_per_serving": round((macros.get("protein_g") or 0) / servings),
            "steps": len(data.get("steps", [])),
            # Estimated start to finish; falls back to the timers alone until estimated.
            **(
                {"total_minutes": card["total_minutes"]}
                if card["total_minutes"]
                else {"timed_minutes": round(timed / 60)}
            ),
            "diet_tags": card["diet_tags"],
        }
    except (KeyError, TypeError, ValueError) as e:
        log.warning("Skipping %s in search: %s", row.get("key"), e)
        return None


def catalog() -> list[dict]:
    global _catalog
    with _lock:
        if _catalog and time.monotonic() - _catalog[0] < CATALOG_SECONDS:
            return _catalog[1]
    rows = supabase.request("GET", "recipes", params={"select": "key,title,data"}) or []
    items = [s for s in (_summary(r) for r in rows) if s]
    with _lock:
        _catalog = (time.monotonic(), items)
        _answers.clear()
    return items


class Match(BaseModel):
    key: str
    reason: str = Field(description="One short, friendly sentence on why it fits, under 15 words")


class Matches(BaseModel):
    matches: list[Match]


SYSTEM = f"""You help college students who are new to cooking pick a recipe. You get a short list
of recipes (with cost and protein per serving, estimated minutes start to finish, or only the
timed cooking when there's no estimate yet, and diet tags) and what the student is in the mood
for, in their own words: a vibe, a craving, a budget, a diet, a time limit. Return up to
{MAX_RESULTS} recipes that fit, best first, each with a short, friendly reason that points to the
specific thing that fits ("Under $4 a serving and ready in 20 minutes"). Only use keys from the
list. Leave out recipes that don't fit; an empty list is fine. Respect hard limits like
vegetarian, no oven, or a price cap exactly: for a diet, only pick recipes with that diet tag
(high_protein means at least {HIGH_PROTEIN_GRAMS} g protein per serving)."""


def _keyword(query: str, items: list[dict]) -> list[Match]:
    words = [w for w in re.findall(r"[a-z]+", query.lower()) if len(w) > 2]
    scored = []
    for item in items:
        text = " ".join([item["title"], *item["ingredients"]]).lower()
        score = sum(text.count(w) for w in words)
        if score:
            scored.append((score, item["key"]))
    scored.sort(reverse=True)
    return [Match(key=k, reason="Matches your words.") for _, k in scored[:MAX_RESULTS]]


def search(query: str) -> list[SearchResult]:
    from app.pipeline.extract import pipeline_mode  # lazy: extract imports a lot

    query = " ".join(query.split())[:200]
    if not query or not supabase.configured():
        return []
    try:
        items = catalog()
    except supabase.SupabaseError as e:
        log.warning("Search catalog failed: %s", e)
        return []
    if not items:
        return []
    norm = query.lower()
    with _lock:
        if norm in _answers:
            return _answers[norm]

    matches: list[Match]
    if pipeline_mode() == "real":
        try:
            prompt = f"<recipes>\n{json.dumps(items, ensure_ascii=False)}\n</recipes>\n\n<mood>{query}</mood>"
            matches = claude.ask(system=SYSTEM, prompt=prompt, output=Matches, effort="low", max_tokens=2000).matches
        except claude.ClaudeError as e:
            log.warning("Vibe search fell back to keywords: %s", e)
            matches = _keyword(query, items)
    else:
        matches = _keyword(query, items)  # STUB: no Claude in stub mode

    # Only recipes that exist, each once, with the card fields the lists use.
    try:
        by_key = {r.key: r for r in favorites.recipes_by_keys([m.key for m in matches])}
    except supabase.SupabaseError as e:
        log.warning("Search results lookup failed: %s", e)
        return []
    seen: set[str] = set()
    results = []
    for m in matches:
        if m.key in by_key and m.key not in seen:
            seen.add(m.key)
            results.append(SearchResult(**by_key[m.key].model_dump(), reason=m.reason.strip()))
    results = results[:MAX_RESULTS]
    with _lock:
        if len(_answers) > 500:
            _answers.clear()
        _answers[norm] = results
    return results

