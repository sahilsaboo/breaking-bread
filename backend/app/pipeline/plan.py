"""Turn an extraction into the results page for one ZIP code and pantry.

Steps, products, and macros were produced during extraction; this step only
applies what the user owns and does the math. Per-serving cost and macros
both divide by the recipe's one serving count, so they always describe the
same portion. Prices are estimates until
the pricing source is chosen (docs/decisions.md #1), so the ZIP code isn't
used for lookups yet.
"""

from app.costs import compute_costs, packages_needed, to_cents
from app.models import GroceryItem, Ingredient, Macros, MealPlan, Servings
from app.pipeline.facts import diet_tags
from app.pipeline.result import Extraction


class UnknownIngredientError(ValueError):
    pass


def macros_per_serving(total: Macros, servings: int) -> Macros:
    return Macros(
        calories=round(total.calories / servings, 1),
        protein_g=round(total.protein_g / servings, 1),
        carbs_g=round(total.carbs_g / servings, 1),
        fat_g=round(total.fat_g / servings, 1),
        approximate=total.approximate,
    )


def scale_ingredient(i: Ingredient, factor: float) -> Ingredient:
    """Amounts for a different serving count. Rounded to kitchen-friendly
    precision; the UI turns 0.75 into ¾."""
    if factor == 1:
        return i
    return i.model_copy(
        update={
            "quantity": round(i.quantity * factor, 2) if i.quantity is not None else None,
            "grams": round(i.grams * factor, 1) if i.grams is not None else None,
        }
    )


def build_plan(
    extraction: Extraction, zip_code: str | None, owned_ids: list[str], servings: int | None = None
) -> MealPlan:
    recipe = extraction.recipe
    original = recipe.servings.value
    target = servings or original
    factor = target / original
    known = {i.id for i in recipe.ingredients}
    unknown = set(owned_ids) - known
    if unknown:
        raise UnknownIngredientError(f"Unknown ingredient ids: {sorted(unknown)}")

    ingredients = [
        scale_ingredient(i, factor).model_copy(update={"owned": i.id in owned_ids, "product": extraction.products.get(i.id)})
        for i in recipe.ingredients
    ]
    grocery_list = [
        GroceryItem(
            ingredient_id=i.id,
            name=i.name,
            product=i.product,
            packages=packages_needed(i),
            line_total=to_cents(packages_needed(i) * i.product.package_price),
        )
        for i in ingredients
        if not i.owned and i.product is not None
    ]
    # A size the user picked isn't a guess, even if the video's count was.
    plan_servings = recipe.servings if target == original else Servings(value=target, estimated=False)

    return MealPlan(
        recipe_id=recipe.id,
        source_url=recipe.source_url,
        title=recipe.title,
        zip_code=zip_code,
        servings=plan_servings,
        ingredients=ingredients,
        grocery_list=grocery_list,
        steps=extraction.steps,
        costs=compute_costs(ingredients, target),
        # Scaling changes the total and the count together, so per serving stays the same.
        macros_per_serving=macros_per_serving(extraction.macros_total, original),
        original_servings=original,
        steps_version=extraction.steps_version,
        steps_servings=original,
        recipe_key=extraction.key,
        # Time is for the video's serving count; it isn't scaled.
        total_minutes=extraction.facts.total_minutes if extraction.facts else None,
        hands_on_minutes=extraction.facts.hands_on_minutes if extraction.facts else None,
        diet_tags=diet_tags(extraction.facts, extraction.macros_total, original),
        leftovers=extraction.facts.leftovers if extraction.facts else None,
    )
