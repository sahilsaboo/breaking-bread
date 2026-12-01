"""Time, diet tags, and leftovers (app/pipeline/facts.py): checks, cards, filters, backfill."""

from fastapi.testclient import TestClient

from app import facts_backfill, search
from app.jobs import Store
from app.main import app
from app.models import Ingredient, Macros, Recipe, Servings
from app.pipeline import facts
from tests.test_favorites import KEY, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import draft_facts, fakes  # noqa: F401  (fakes is a fixture)


def recipe(*names):
    return Recipe(
        id="r",
        source_url=None,
        title="Test",
        servings=Servings(value=2, estimated=False),
        ingredients=[
            Ingredient(id=str(n), name=name, estimated=False, source="caption", confidence=1) for n, name in enumerate(names)
        ],
    )


def tags(*names, **claims):
    draft = draft_facts().model_copy(
        update={"vegetarian": True, "vegan": True, "gluten_free": True, "dairy_free": True, **claims}
    )
    return facts.to_facts(draft, recipe(*names), []).diet


def test_keyword_checks_only_remove_tags():
    assert tags("tofu", "rice noodles", "peanut butter", "coconut milk", "eggplant") == [
        "vegetarian", "vegan", "gluten_free", "dairy_free",
    ]
    assert tags("tofu", "soy sauce") == ["vegetarian", "vegan", "dairy_free"]
    assert tags("chicken thighs", "rice") == ["gluten_free", "dairy_free"]
    assert tags("pasta", "butter", "parmesan") == ["vegetarian"]
    assert tags("rice", "eggs") == ["vegetarian", "gluten_free", "dairy_free"]
    assert tags("rice", "honey") == ["vegetarian", "gluten_free", "dairy_free"]
    # Never adds what Claude didn't say.
    assert tags("rice", vegetarian=False, vegan=False, gluten_free=False, dairy_free=False) == []


def test_high_protein_comes_from_the_macros():
    lean = Macros(calories=800, protein_g=40, carbs_g=80, fat_g=20, approximate=True)
    assert facts.diet_tags(None, lean, 2) == []  # 20 g a serving
    assert facts.diet_tags(None, lean, 1) == ["high_protein"]
    assert facts.diet_tags(None, {"protein_g": 50}, 2) == ["high_protein"]
    assert facts.diet_tags(None, None, 2) == []


def test_needs_facts_follows_the_version():
    assert facts.needs_facts(None)
    assert facts.needs_facts({"version": facts.FACTS_VERSION - 1})
    assert not facts.needs_facts({"version": facts.FACTS_VERSION})


def test_cards_show_time_and_tags_and_filter(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    (card,) = client.get("/api/recipes/popular").json()
    assert card["total_minutes"] == 15
    assert card["diet_tags"] == ["vegetarian", "gluten_free"]

    def keys(*filters):
        query = "&".join(f"filter={f}" for f in filters)
        return [r["key"] for r in client.get(f"/api/recipes/popular?{query}").json()]

    assert keys("vegetarian", "quick") == [KEY]
    assert keys("vegan") == []
    assert keys("high_protein") == []
    assert client.get("/api/recipes/popular?filter=keto").status_code == 422
    # Favorites and share links use the same cards.
    assert client.get(f"/api/recipes/shared/{KEY}").json()["total_minutes"] == 15


def test_search_catalog_includes_time_and_tags(fakes, db):  # noqa: F811
    run(Store())
    search._catalog = None
    (item,) = search.catalog()
    assert item["total_minutes"] == 15 and item["diet_tags"] == ["vegetarian", "gluten_free"]
    assert "timed_minutes" not in item


def test_backfill_fills_old_recipes_once(fakes, db):  # noqa: F811
    state, calls = fakes
    run(Store())
    row = db.tables["recipes"][0]
    del row["data"]["facts"]
    search._catalog = None
    assert TestClient(app).get("/api/recipes/popular").json()[0]["total_minutes"] is None

    assert facts_backfill.backfill() == 1
    assert row["data"]["facts"]["total_minutes"] == 15
    n = len(calls["claude"])
    assert facts_backfill.backfill() == 0  # nothing left to do
    assert len(calls["claude"]) == n

    # A failed call leaves the row for next time.
    del row["data"]["facts"]
    state["facts_fail"] = True
    assert facts_backfill.backfill() == 0
    assert "facts" not in row["data"]
