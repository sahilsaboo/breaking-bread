from app.costs import compute_costs, packages_needed, to_cents
from app.models import Ingredient, Product


def ingredient(grams, package_grams, price, owned=False, name="x"):
    return Ingredient(
        id=name,
        name=name,
        grams=grams,
        estimated=False,
        source="caption",
        confidence=1,
        owned=owned,
        product=Product(
            store_id="s",
            store_name="s",
            product_name="p",
            package_size_grams=package_grams,
            package_price=price,
            price_type="estimate",
        ),
    )


def test_packages_needed_rounds_up_and_buys_at_least_one():
    assert packages_needed(ingredient(9, 50, 0.79)) == 1
    assert packages_needed(ingredient(50, 50, 0.79)) == 1
    assert packages_needed(ingredient(51, 50, 0.79)) == 2
    assert packages_needed(ingredient(None, 50, 0.79)) == 1


def test_trip_total_skips_owned_items():
    items = [ingredient(9, 50, 0.79), ingredient(28, 454, 4.99, owned=True)]
    assert compute_costs(items, servings=2).trip_total == 0.79


def test_per_meal_counts_owned_items_by_amount_used():
    # garlic: 9/50 * 0.79 = 0.1422; butter: 28/454 * 4.99 = 0.30776 -> 0.44995 / 2
    items = [ingredient(9, 50, 0.79), ingredient(28, 454, 4.99, owned=True)]
    assert compute_costs(items, servings=2).per_meal == 0.22


def test_money_rounds_half_up():
    assert to_cents(0.225) == 0.23
    assert to_cents(0.224) == 0.22


def test_costs_are_always_approximate():
    assert compute_costs([], servings=1).approximate is True


def test_trip_splits_into_used_and_leftover():
    # cumin: 2/40 * 3.00 = 0.15 used, 2.85 left; chicken: 900g of a 907g pack = 6.94 used
    items = [ingredient(2, 40, 3.00, name="cumin"), ingredient(900, 907, 6.99, name="chicken")]
    costs = compute_costs(items, servings=3)
    assert costs.trip_total == 9.99
    assert costs.trip_used == 7.09
    assert costs.trip_leftover == 2.90
    assert round(costs.trip_used + costs.trip_leftover, 2) == costs.trip_total
    assert costs.top_leftovers == ["cumin"]


def test_owned_items_are_not_part_of_the_trip_split():
    items = [ingredient(2, 40, 3.00, name="cumin", owned=True), ingredient(10, 50, 1.00, name="garlic")]
    costs = compute_costs(items, servings=1)
    assert costs.trip_total == 1.00
    assert costs.trip_leftover == 0.80
    assert costs.top_leftovers == ["garlic"]


def test_unknown_weight_counts_as_fully_used():
    costs = compute_costs([ingredient(None, 50, 2.00, name="lime")], servings=1)
    assert costs.trip_used == 2.00
    assert costs.trip_leftover == 0
    assert costs.top_leftovers == []
