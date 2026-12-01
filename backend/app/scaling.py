"""Cook-mode steps for a serving count other than the video's (portion scaling).

The plan page scales amounts, groceries, and cost with plain math
(app/pipeline/plan.py). Step text has amounts written into it, so cook mode
asks for steps rewritten by Claude once per recipe and size. Results are kept
in memory (small, and cheap to redo after a restart).
"""

import threading
from collections import OrderedDict

from app.models import Step
from app.pipeline.extract import pipeline_mode
from app.pipeline.guidance import scale_steps
from app.pipeline.plan import scale_ingredient
from app.pipeline.result import Extraction

_MAX = 200
_cache: OrderedDict[tuple, list[Step]] = OrderedDict()
_lock = threading.Lock()


def steps_for(extraction: Extraction, recipe_id: str, servings: int) -> list[Step]:
    recipe = extraction.recipe
    original = recipe.servings.value
    if servings == original or pipeline_mode() != "real":
        # STUB: without Claude, cook mode shows the original steps.
        return extraction.steps
    key = (extraction.key or recipe_id, extraction.steps_version, servings)
    with _lock:
        if key in _cache:
            _cache.move_to_end(key)
            return _cache[key]
    factor = servings / original
    ingredients = [scale_ingredient(i, factor) for i in recipe.ingredients]
    steps = scale_steps(recipe, extraction.steps, ingredients, servings)
    with _lock:
        _cache[key] = steps
        while len(_cache) > _MAX:
            _cache.popitem(last=False)
    return steps
