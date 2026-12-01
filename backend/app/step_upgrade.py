"""Bring cached recipes' steps up to the current steps prompt (STEPS_VERSION).

Re-running extraction would re-download every video and cost several Claude
calls per recipe, and the transcript times that place each step in the video
aren't cached. Instead one Claude call rewrites the old steps, and each new
step keeps its original step's video clip.

On startup the backend upgrades every shared (Supabase) recipe in a background
thread (and then fills in time, diet tags, and leftovers, app/facts_backfill.py, and
missing recipe card pictures, app/thumbnails.py); a row is only touched when its steps are older, so restarts after that
do nothing. Committed demo fixtures are upgraded with
`scripts/upgrade_steps.py`, since Render can't write to the repo.
"""

import json
import logging
import os
import threading
from dataclasses import replace

from app import cache, facts_backfill, favorites, step_tips, thumbnails
from app.adapters import claude, supabase
from app.pipeline.guidance import shorten_steps_mapped
from app.pipeline.result import STEPS_VERSION, Extraction

log = logging.getLogger(__name__)


def needs_upgrade(data: dict) -> bool:
    return data.get("steps_version", 1) < STEPS_VERSION


def upgrade_mapped(extraction: Extraction) -> tuple[Extraction, list[tuple[int, int]] | None]:
    """The upgraded extraction, plus where each new step came from (None if unchanged)."""
    if extraction.steps_version >= STEPS_VERSION:
        return extraction, None
    steps, mapping = shorten_steps_mapped(extraction.steps)
    return replace(extraction, steps=steps, steps_version=STEPS_VERSION), mapping


def upgrade(extraction: Extraction) -> Extraction:
    return upgrade_mapped(extraction)[0]


def upgrade_data_mapped(data: dict) -> tuple[dict, list[tuple[int, int]] | None]:
    e, mapping = upgrade_mapped(cache._load(json.dumps(data), data.get("recipe", {}).get("id", "upgrade")))
    new = {**data, "steps_version": e.steps_version, "steps": [s.model_dump(mode="json") for s in e.steps]}
    return new, mapping


def upgrade_data(data: dict) -> dict:
    """A stored extraction (cache JSON) with its steps upgraded; other keys untouched."""
    return upgrade_data_mapped(data)[0]


def upgrade_shared() -> int:
    """Upgrade every shared recipe with old steps. Returns how many changed."""
    rows = supabase.request(
        "GET", "recipes", params={"version": f"eq.{cache.CACHE_VERSION}", "select": "key,data"}
    ) or []
    done = 0
    for row in rows:
        if not needs_upgrade(row["data"]):
            continue
        try:
            old_version = row["data"].get("steps_version", 1)
            new, mapping = upgrade_data_mapped(row["data"])
            # PATCH only `data`, so last_used_at and favorite_count stay as they were.
            supabase.request(
                "PATCH", "recipes", params={"key": f"eq.{row['key']}"}, json={"data": new}, prefer="return=minimal"
            )
            done += 1
            if mapping:
                # Step tips point at step numbers; move them onto the rewritten steps.
                try:
                    moved = step_tips.remap(row["key"], old_version, new["steps_version"], mapping)
                    if moved:
                        log.info("Moved %d step tip(s) for %s", moved, row["key"])
                except favorites.FavoritesUnavailable as e:
                    # Most likely migration 0007 hasn't been run; the steps upgrade still stands.
                    log.warning("Couldn't move step tips for %s: %s", row["key"], e)
            log.info("Upgraded steps for %s (%d -> %d steps)", row["key"], len(row["data"]["steps"]), len(new["steps"]))
        except (claude.ClaudeError, supabase.SupabaseError, ValueError, KeyError) as e:
            log.warning("Step upgrade failed for %s: %s", row["key"], e)
    return done


def enabled() -> bool:
    from app.pipeline.extract import pipeline_mode

    return (
        os.environ.get("STEP_UPGRADE", "on").lower() not in ("off", "0", "false", "no")
        and pipeline_mode() == "real"
        and supabase.configured()
        and cache.enabled()
    )


def start_background_upgrade() -> None:
    if not enabled():
        return

    def run() -> None:
        try:
            n = upgrade_shared()
            log.info("Step upgrade finished: %d shared recipe(s) upgraded", n)
        except supabase.SupabaseError as e:
            log.warning("Step upgrade couldn't list shared recipes: %s", e)
        # Same thread, after the steps: time, diet tags, and leftovers (they read the
        # new steps), then recipe card pictures for older recipes.
        log.info("Facts backfill finished: %d recipe(s) filled in", facts_backfill.backfill())
        log.info("Picture backfill finished: %d picture(s) stored", thumbnails.backfill())

    threading.Thread(target=run, name="step-upgrade", daemon=True).start()
