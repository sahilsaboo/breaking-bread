"""Fill in time, diet tags, and leftovers (app/pipeline/facts.py) for shared
recipes saved before they existed, or written by an older FACTS_VERSION.

Runs on startup in the same background thread as the steps upgrade
(app/step_upgrade.py), after it, so the facts read the newest steps. One
small Claude call per recipe that needs it; restarts after that do nothing.
Committed demo fixtures borrow the shared row's facts (app/cache.py), so they
need no script.
"""

import json
import logging

from app import cache
from app.adapters import claude, supabase
from app.pipeline import facts

log = logging.getLogger(__name__)


def backfill() -> int:
    """Returns how many shared recipes got new facts."""
    try:
        rows = supabase.request(
            "GET", "recipes", params={"version": f"eq.{cache.CACHE_VERSION}", "select": "key,data"}
        ) or []
    except supabase.SupabaseError as e:
        log.warning("Facts backfill skipped: %s", e)
        return 0
    done = 0
    for row in rows:
        data = row["data"]
        if not facts.needs_facts(data.get("facts")):
            continue
        try:
            e = cache._load(json.dumps(data), data.get("recipe", {}).get("id", "facts"))
            new = facts.write_facts(e.recipe, e.steps)
            # PATCH only `data`, so last_used_at and favorite_count stay as they were.
            supabase.request(
                "PATCH", "recipes", params={"key": f"eq.{row['key']}"},
                json={"data": {**data, "facts": new.model_dump(mode="json")}}, prefer="return=minimal",
            )
            done += 1
        except (claude.ClaudeError, supabase.SupabaseError, ValueError, KeyError) as e:
            log.warning("Facts backfill failed for %s: %s", row["key"], e)
    return done
