"""Meal prep: several shared recipes, one grocery list (docs/decisions.md #17).

Each recipe is scaled to its chosen servings (app/pipeline/plan.py), then the
same ingredient across recipes is merged by name, so the week buys one bottle
of olive oil instead of three. Merged amounts are added up in grams; an
ingredient with no known weight counts as one whole package per recipe, so
it's never under-bought. Costs use the same rules as one recipe
(app/costs.py): the trip is what you pay at the store, and the per-serving
figure is the average over every serving in the week.
"""

import re

from app import cache
from app.costs import compute_costs, packages_needed, to_cents
from app.models import (
    Ingredient,
    WeekGroceryItem,
    WeekIngredient,
    WeekPlan,
    WeekRecipe,
    WeekRequest,
)
from app.pipeline.plan import build_plan, scale_ingredient


class WeekError(ValueError):
    pass


def ingredient_id(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "item"


def build_week(body: WeekRequest, *, ignore_unknown_owned: bool = False) -> WeekPlan:
    """`ignore_unknown_owned` drops owned ids that aren't in these recipes instead of
    failing (grocery sync from a browser whose pantry checks are older than its week)."""
    owned = set(body.owned)
    recipes: list[WeekRecipe] = []
    missing: list[str] = []
    # Merged by ingredient id: the combined Ingredient plus which recipes use it.
    merged: dict[str, Ingredient] = {}
    used_by: dict[str, list[str]] = {}
    total_servings = 0

    seen: set[str] = set()
    for n, item in enumerate(body.recipes):
        if item.key in seen or not cache.shareable(item.key):
            if item.key not in seen:
                missing.append(item.key)
            continue
        seen.add(item.key)
        extraction = cache.get(item.key, recipe_id=f"week_{n}")
        if extraction is None:
            missing.append(item.key)
            continue
        recipe = extraction.recipe
        servings = item.servings or recipe.servings.value
        plan = build_plan(extraction, body.zip_code, [], servings)
        recipes.append(
            WeekRecipe(key=item.key, title=recipe.title, source_url=recipe.source_url or "", servings=servings,
                       per_meal=plan.costs.per_meal)
        )
        total_servings += servings
        factor = servings / recipe.servings.value
        for ing in recipe.ingredients:
            product = extraction.products.get(ing.id)
            scaled = scale_ingredient(ing, factor)
            grams = scaled.grams
            if grams is None and product is not None:
                grams = product.package_size_grams  # unknown weight: one whole package for this recipe
            iid = ingredient_id(ing.name)
            if iid in merged:
                prev = merged[iid]
                merged[iid] = prev.model_copy(
                    update={
                        "grams": (prev.grams or 0) + (grams or 0) if (prev.grams or grams) else None,
                        "product": prev.product or product,
                    }
                )
            else:
                merged[iid] = scaled.model_copy(update={"id": iid, "grams": grams, "product": product, "quantity": None, "unit": None})
            if recipe.title not in used_by.setdefault(iid, []):
                used_by[iid].append(recipe.title)

    if not recipes:
        raise WeekError("We couldn't find any of these recipes. They may have been removed.")

    unknown = owned - set(merged)
    if unknown and ignore_unknown_owned:
        owned -= unknown
    elif unknown:
        raise WeekError(f"Unknown ingredient ids: {sorted(unknown)}")

    ingredients = [i.model_copy(update={"owned": i.id in owned}) for i in merged.values()]
    grocery = [
        WeekGroceryItem(
            ingredient_id=i.id,
            name=i.name,
            product=i.product,
            packages=packages_needed(i),
            line_total=to_cents(packages_needed(i) * i.product.package_price),
            recipes=used_by[i.id],
        )
        for i in ingredients
        if not i.owned and i.product is not None
    ]
    return WeekPlan(
        zip_code=body.zip_code,
        recipes=recipes,
        ingredients=[
            WeekIngredient(id=i.id, name=i.name, recipes=used_by[i.id], staple=i.staple, owned=i.owned)
            for i in ingredients
        ],
        grocery_list=grocery,
        costs=compute_costs(ingredients, total_servings),
        total_servings=total_servings,
        missing=missing,
    )
