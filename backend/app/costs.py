"""Cost rules from docs/technical-spec.md.

Trip cost: what you'll spend at the store, i.e. full packages for items not owned.
Per-meal cost: what one serving actually uses, counting owned items too.
Trip split: trip cost = what this meal uses from the bought packages + what is
left over for next time (most of a spice jar, most of a bottle of oil).
"""

import math
from decimal import ROUND_HALF_UP, Decimal

from app.models import Costs, Ingredient


def to_cents(amount: float) -> float:
    """Round money half-up to cents (plain round() gives round(0.225, 2) == 0.22)."""
    return float(Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def packages_needed(ingredient: Ingredient) -> int:
    """Smallest number of packages that covers the amount used (at least one)."""
    if ingredient.product is None:
        return 0
    if ingredient.grams is None:
        return 1
    return max(1, math.ceil(ingredient.grams / ingredient.product.package_size_grams))


def trip_total(ingredients: list[Ingredient]) -> float:
    return to_cents(
        sum(
            packages_needed(i) * i.product.package_price
            for i in ingredients
            if i.product is not None and not i.owned
        )
    )


def per_meal(ingredients: list[Ingredient], servings: int) -> float:
    used = sum(
        i.grams / i.product.package_size_grams * i.product.package_price
        for i in ingredients
        if i.product is not None and i.grams is not None
    )
    return to_cents(used / servings)


def used_from_trip(ingredient: Ingredient) -> float:
    """Value of the bought packages this meal uses up.

    Without a weight we can't tell how much is used, so the whole purchase
    counts as used rather than claiming leftovers we can't back up.
    """
    bought = packages_needed(ingredient) * ingredient.product.package_price
    if ingredient.grams is None:
        return bought
    return min(bought, ingredient.grams / ingredient.product.package_size_grams * ingredient.product.package_price)


def compute_costs(ingredients: list[Ingredient], servings: int, leftover_names: int = 3) -> Costs:
    total = trip_total(ingredients)
    bought = [i for i in ingredients if i.product is not None and not i.owned]
    used = to_cents(sum(used_from_trip(i) for i in bought))
    leftovers = sorted(
        ((packages_needed(i) * i.product.package_price - used_from_trip(i), i.name) for i in bought),
        reverse=True,
    )
    return Costs(
        trip_total=total,
        trip_used=min(used, total),
        trip_leftover=to_cents(max(0.0, total - used)),
        top_leftovers=[name for value, name in leftovers[:leftover_names] if value >= 0.5],
        per_meal=per_meal(ingredients, servings),
    )
