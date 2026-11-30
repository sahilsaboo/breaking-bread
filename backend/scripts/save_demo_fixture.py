"""Run one demo video through the real pipeline and commit its result.

    .venv/bin/python scripts/save_demo_fixture.py <TikTok or Reel link>
    .venv/bin/python scripts/save_demo_fixture.py <link> --from-recipe <recipe page URL>

Writes app/fixtures/demo/<video key>.json. The backend serves that file for
any spelling of the same video's link, instantly and without TikTok or Claude,
even right after Render restarts (docs/decisions.md #9). Needs
ANTHROPIC_API_KEY in backend/.env; a run costs the same as one real recipe.

With --from-recipe, nothing is rerun: it copies a result you already checked
on a running site (for example
https://breaking-bread-gamma.vercel.app/recipes/rcp_123/results). Whole-recipe
macros are rebuilt from the per-serving numbers, so the page shows the same
values.

Check the result in the app before committing it: this is exactly what the
demo will show. Rerun the script to replace a fixture.
"""

import json
import os
import re
import sys
from datetime import date
from urllib.parse import urlparse
from urllib.request import Request, urlopen

# Force a fresh run: skip the local cache and any existing fixture.
os.environ["EXTRACTION_CACHE"] = "off"

from dotenv import load_dotenv  # noqa: E402

load_dotenv()

from app import cache  # noqa: E402
from app.models import Macros, MealPlan, Recipe  # noqa: E402
from app.pipeline.extract import pipeline_mode, real_extraction, validate_link  # noqa: E402
from app.pipeline.result import Extraction  # noqa: E402


def from_site(recipe_page: str) -> Extraction:
    """Rebuild a finished extraction from a running site's API."""
    parsed = urlparse(recipe_page)
    m = re.search(r"/recipes/(rcp_[A-Za-z0-9]+)", parsed.path)
    if not m:
        sys.exit("--from-recipe needs a recipe page URL containing /recipes/rcp_...")
    api = f"{parsed.scheme}://{parsed.netloc}/api/recipes/{m.group(1)}"
    with urlopen(api, timeout=120) as r:  # waits out a sleeping Render backend
        recipe = Recipe.model_validate_json(r.read())
    # Owning nothing returns every ingredient with its product attached.
    body = json.dumps({"zip_code": "02139", "owned_ingredient_ids": []}).encode()
    request = Request(f"{api}/plan", data=body, headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=120) as r:
        plan = MealPlan.model_validate_json(r.read())
    n = plan.servings.value
    per = plan.macros_per_serving
    return Extraction(
        recipe=recipe,
        steps=plan.steps,
        products={i.id: i.product for i in plan.ingredients if i.product is not None},
        macros_total=Macros(
            calories=per.calories * n, protein_g=per.protein_g * n, carbs_g=per.carbs_g * n, fat_g=per.fat_g * n,
            approximate=per.approximate,
        ),
    )


def main() -> None:
    args = sys.argv[1:]
    source = None
    if len(args) == 3 and args[1] == "--from-recipe":
        source = args[2]
    elif len(args) != 1:
        sys.exit(__doc__)
    url = validate_link(args[0])
    key = cache.key_for_url(url)
    if key.startswith("url:"):
        sys.exit("Use the full video link (with /video/<id> or /reel/<code>), not a short link.")

    if source:
        result = from_site(source)
        if cache.key_for_url(result.recipe.source_url or "") != key:
            sys.exit(f"That recipe came from {result.recipe.source_url}, not {key}.")
        save(key, url, result)
        return

    if pipeline_mode() != "real":
        sys.exit("Set ANTHROPIC_API_KEY in backend/.env (and not PIPELINE_MODE=stub) to run the real pipeline.")

    print(f"Running the pipeline for {key}; this takes a few minutes...")
    result = real_extraction(
        recipe_id="rcp_demo",
        url=url,
        text=None,
        on_stage=lambda stage: print(f"  {stage.value}"),
        skip_stage=lambda stage: print(f"  skipped {stage.value}"),
    )
    save(key, url, result)


def save(key: str, url: str, result: Extraction) -> None:
    path = cache.demo_fixture_path(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    # Indented so a reviewer can read the diff.
    data = json.loads(cache._dump(result, key=key, saved_from=url, saved_on=date.today().isoformat()))
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(f"Wrote {path.relative_to(path.parents[3])}: {result.recipe.title}, "
          f"{len(result.recipe.ingredients)} ingredients, {len(result.steps)} steps")


if __name__ == "__main__":
    main()
