"""SQLite cache of finished extractions (docs/decisions.md #9).

Re-pasting a video someone already processed returns the stored result
instantly, with no download, transcription, or Claude calls. Keys are the
video's identity (TikTok video id, Instagram reel code) so different
spellings of the same link match; pasted text is keyed by a hash.

Video links are also stored in the shared Supabase database when it's
configured (docs/decisions.md #15), so a video anyone has run loads instantly
for everyone and survives restarts. Pasted text stays local.

SQLite is best effort: the free host wipes its disk on restart, and any cache error is
logged and treated as a miss. Demo videos are the exception: their results are
committed under app/fixtures/demo/ (one file per cache key, written by
scripts/save_demo_fixture.py) and checked before SQLite, so a demo link is
instant even right after a restart and never needs TikTok or Claude. Set EXTRACTION_CACHE=off to always reprocess
(for example while tuning prompts).
"""

import hashlib
import json
import logging
import os
import re
import sqlite3
from contextlib import closing
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse

from app.adapters import supabase
from app.models import Macros, Product, Recipe, RecipeFacts, Step
from app.pipeline.result import Extraction

log = logging.getLogger(__name__)

# Bump when prompts or the output schema change, so old results aren't served.
CACHE_VERSION = 1


def enabled() -> bool:
    return os.environ.get("EXTRACTION_CACHE", "on").lower() not in ("off", "0", "false", "no")


def _db_path() -> Path:
    return Path(os.environ.get("CACHE_DB", Path(__file__).resolve().parent.parent / ".cache" / "extractions.sqlite3"))


DEMO_DIR = Path(__file__).resolve().parent / "fixtures" / "demo"


def demo_fixture_path(key: str) -> Path:
    return DEMO_DIR / (re.sub(r"[^A-Za-z0-9_-]", "_", key) + ".json")


def _demo_fixture(key: str, recipe_id: str) -> Extraction | None:
    path = demo_fixture_path(key)
    if not path.is_file():
        return None
    try:
        return _load(path.read_text(encoding="utf-8"), recipe_id)
    except (OSError, ValueError, KeyError) as e:
        # A fixture saved before a schema change; fall back to the normal pipeline.
        log.warning("Demo fixture %s is unreadable: %s", path.name, e)
        return None


def key_for_url(url: str) -> str:
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    path = parsed.path.rstrip("/")
    if host.endswith("tiktok.com") and (m := re.search(r"/video/(\d+)", path)):
        return f"tiktok:{m.group(1)}"
    if host.endswith("instagram.com") and (m := re.match(r"/(?:reel|reels|p)/([^/]+)", path)):
        return f"instagram:{m.group(1)}"
    # Short links (vm.tiktok.com/...) only resolve after fetching; key them as written.
    return f"url:{host}{path}"


def key_for_text(text: str) -> str:
    normalized = " ".join(text.lower().split())
    return "text:" + hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=5)
    conn.execute(
        "CREATE TABLE IF NOT EXISTS extractions (key TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL)"
    )
    return conn


def _dump(e: Extraction, **extra: object) -> str:
    return json.dumps(
        {
            **extra,
            "recipe": e.recipe.model_dump(mode="json"),
            "steps_version": e.steps_version,
            "steps": [s.model_dump(mode="json") for s in e.steps],
            "products": {k: p.model_dump(mode="json") for k, p in e.products.items()},
            "macros_total": e.macros_total.model_dump(mode="json"),
            **({"facts": e.facts.model_dump(mode="json")} if e.facts else {}),
        },
        ensure_ascii=False,
    )


def _load(data: str, recipe_id: str) -> Extraction:
    d = json.loads(data)
    recipe = Recipe.model_validate({**d["recipe"], "id": recipe_id})
    return Extraction(
        recipe=recipe,
        steps=[Step.model_validate(s) for s in d["steps"]],
        products={k: Product.model_validate(p) for k, p in d["products"].items()},
        macros_total=Macros.model_validate(d["macros_total"]),
        # Saved before steps were versioned: the original grouped steps.
        steps_version=d.get("steps_version", 1),
        facts=_load_facts(d.get("facts")),
    )


def _load_facts(raw: dict | None) -> RecipeFacts | None:
    if not raw:
        return None
    try:
        return RecipeFacts.model_validate(raw)
    except ValueError as e:
        # Stored by an older facts schema; the startup backfill writes new ones.
        log.warning("Ignoring unreadable recipe facts: %s", e)
        return None


def shareable(key: str) -> bool:
    """Only whole videos go in the shared database: not pasted text, and not
    short links, whose video id isn't known until they're fetched."""
    return key.startswith(("tiktok:", "instagram:"))


def _shared_get(key: str, recipe_id: str) -> Extraction | None:
    try:
        rows = supabase.request(
            "GET", "recipes", params={"key": f"eq.{key}", "version": f"eq.{CACHE_VERSION}", "select": "data"}
        )
        if not rows:
            return None
        # Opening a recipe keeps it from being cleaned up (30 days unused).
        supabase.request(
            "PATCH", "recipes", params={"key": f"eq.{key}"}, json={"last_used_at": datetime.now(UTC).isoformat()},
            prefer="return=minimal",
        )
        return _load(json.dumps(rows[0]["data"]), recipe_id)
    except (supabase.SupabaseError, ValueError, KeyError) as e:
        log.warning("Shared cache read failed for %s: %s", key, e)
        return None


def _shared_put(key: str, extraction: Extraction) -> None:
    recipe = extraction.recipe
    try:
        supabase.request(
            "POST",
            "recipes",
            json={
                "key": key,
                "version": CACHE_VERSION,
                "data": json.loads(_dump(extraction)),
                "title": recipe.title,
                "creator": recipe.creator,
                "source_url": recipe.source_url,
                "last_used_at": datetime.now(UTC).isoformat(),
            },
            # Upsert without touching favorite_count.
            prefer="resolution=merge-duplicates,return=minimal",
        )
    except supabase.SupabaseError as e:
        log.warning("Shared cache write failed for %s: %s", key, e)


def get(key: str, *, recipe_id: str) -> Extraction | None:
    """The stored extraction for `key`, re-labeled with a fresh recipe id, or
    None. Checks a committed demo fixture, then the shared database, then
    the local SQLite cache."""
    if not enabled():
        return None
    hit = _demo_fixture(key, recipe_id)
    if hit is not None and shareable(key) and supabase.configured():
        shared = _shared_get(key, recipe_id)
        if shared is None:
            # Demo videos also need a shared row, or nobody could favorite them.
            _shared_put(key, hit)
        elif shared.steps_version > hit.steps_version:
            # The backend upgraded the shared row's steps (app/step_upgrade.py)
            # but the committed fixture is older: serve the newer steps.
            hit = replace(hit, steps=shared.steps, steps_version=shared.steps_version)
        if shared is not None and shared.facts and (hit.facts is None or shared.facts.version > hit.facts.version):
            # Same for time, diet, and leftovers (app/facts_backfill.py).
            hit = replace(hit, facts=shared.facts)
    if hit is None and shareable(key) and supabase.configured():
        hit = _shared_get(key, recipe_id)
    if hit is None:
        hit = _sqlite_get(key, recipe_id)
    if hit is not None and shareable(key):
        hit.key = key
    return hit


def _sqlite_get(key: str, recipe_id: str) -> Extraction | None:
    try:
        with closing(_connect()) as conn:
            row = conn.execute("SELECT data FROM extractions WHERE key = ? AND version = ?", (key, CACHE_VERSION)).fetchone()
        return _load(row[0], recipe_id) if row else None
    except (sqlite3.Error, OSError, ValueError, KeyError) as e:
        log.warning("Cache read failed for %s: %s", key, e)
        return None


def put(keys: list[str], extraction: Extraction) -> None:
    if not enabled():
        return
    if supabase.configured():
        for key in dict.fromkeys(k for k in keys if shareable(k)):
            _shared_put(key, extraction)
    try:
        data = _dump(extraction)
        with closing(_connect()) as conn, conn:  # closing() closes; the inner `conn` commits
            conn.executemany(
                "INSERT OR REPLACE INTO extractions (key, version, data) VALUES (?, ?, ?)",
                [(k, CACHE_VERSION, data) for k in dict.fromkeys(keys)],
            )
    except (sqlite3.Error, OSError, ValueError) as e:
        log.warning("Cache write failed: %s", e)
