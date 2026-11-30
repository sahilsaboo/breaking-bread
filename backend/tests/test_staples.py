import pytest

from app.models import Ingredient
from app.staples import is_staple


@pytest.mark.parametrize(
    "name",
    ["Salt", "Kosher salt", "Black Pepper", "pepper", "Olive Oil", "Avocado Oil Spray", "cooking spray", "Water", "Sugar", "All-purpose flour"],
)
def test_staples(name):
    assert is_staple(name)


@pytest.mark.parametrize(
    "name",
    ["Bell pepper", "Jalapeño Pepper", "Red pepper flakes", "Brown sugar", "Unsalted butter", "Garlic salt", "Coconut water", "Chicken Breast", "Sesame oil"],
)
def test_not_staples(name):
    assert not is_staple(name)


def test_staple_is_in_the_api_output_and_ignored_on_input():
    i = Ingredient(id="a", name="Salt", estimated=False, source="caption", confidence=1)
    data = i.model_dump()
    assert data["staple"] is True
    assert Ingredient.model_validate(data).staple is True
