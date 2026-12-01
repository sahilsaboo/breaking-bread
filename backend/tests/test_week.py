import pytest
from fastapi.testclient import TestClient

from app.jobs import Store
from app.main import app
from tests.test_favorites import KEY, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import fakes  # noqa: F401  (fixture)

OTHER = "tiktok:456"


def week(client, recipes, owned=()):
    return client.post("/api/week", json={"zip_code": "02139", "recipes": recipes, "owned": list(owned)})


def test_two_recipes_share_one_grocery_list(fakes, db):  # noqa: F811
    one = run(Store())
    run(Store(), url="https://www.tiktok.com/@cook/video/456")  # same sample recipe, another video
    client = TestClient(app)
    single = week(client, [{"key": KEY}]).json()
    both = week(client, [{"key": KEY}, {"key": OTHER}]).json()

    n = one.recipe.servings.value
    assert both["total_servings"] == 2 * n
    assert [r["key"] for r in both["recipes"]] == [KEY, OTHER]
    # Same ingredient in both recipes: one line, twice the amount.
    assert len(both["grocery_list"]) == len(single["grocery_list"])
    assert both["costs"]["trip_total"] >= single["costs"]["trip_total"]
    assert both["costs"]["per_meal"] == pytest.approx(single["costs"]["per_meal"], abs=0.02)
    assert sum(i["line_total"] for i in both["grocery_list"]) == pytest.approx(both["costs"]["trip_total"])


def test_servings_and_owned_items(fakes, db):  # noqa: F811
    one = run(Store())
    client = TestClient(app)
    base = week(client, [{"key": KEY}]).json()
    bigger = week(client, [{"key": KEY, "servings": one.recipe.servings.value * 3}]).json()
    assert bigger["total_servings"] == one.recipe.servings.value * 3
    assert bigger["costs"]["trip_total"] >= base["costs"]["trip_total"]

    first = base["ingredients"][0]["id"]
    owned = week(client, [{"key": KEY}], owned=[first]).json()
    assert first not in [g["ingredient_id"] for g in owned["grocery_list"]]
    assert next(i for i in owned["ingredients"] if i["id"] == first)["owned"] is True


def test_missing_and_bad_input(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    r = week(client, [{"key": KEY}, {"key": "tiktok:000"}, {"key": "text:abc"}]).json()
    assert r["missing"] == ["tiktok:000", "text:abc"]
    assert week(client, [{"key": "tiktok:000"}]).status_code == 422
    assert week(client, [{"key": KEY}], owned=["not-an-ingredient"]).status_code == 422
    assert week(client, []).status_code == 422


def test_week_without_a_zip(fakes, db):  # noqa: F811
    run(Store())
    r = TestClient(app).post("/api/week", json={"recipes": [{"key": KEY}]})
    assert r.status_code == 200 and r.json()["zip_code"] is None
