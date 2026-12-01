from dataclasses import dataclass

from app.models import Macros, Product, Recipe, RecipeFacts, Step

# Bump when the steps prompt changes in a way old cached steps should follow.
# Old steps are rewritten in place (app/step_upgrade.py) instead of re-running
# extraction, so their video times are kept. 1: long grouped steps; 2: one short action each
# (~30 words, too many steps); 3: one task each, up to ~40 words, quick actions grouped
# (old steps barely regrouped); 4: old steps regrouped toward 8-18 steps.
STEPS_VERSION = 4


@dataclass
class Extraction:
    """Everything the pipeline learns about one recipe before planning.

    Steps, products, and macros don't depend on the user's ZIP code or what
    they own, so they're produced once here; planning only does the math,
    including dividing cost and macros by the same serving count.
    """

    recipe: Recipe
    steps: list[Step]
    products: dict[str, Product]  # by ingredient id
    macros_total: Macros  # whole recipe, not per serving
    # The video's shared-database key (tiktok:<id>), used for favorites.
    # None for pasted text and short links that never resolved.
    key: str | None = None
    # Which steps prompt wrote `steps` (see STEPS_VERSION).
    steps_version: int = STEPS_VERSION
    # Time, diet, and leftovers (app/pipeline/facts.py). None until written; saved
    # recipes without them are filled in on startup (app/facts_backfill.py).
    facts: RecipeFacts | None = None
