from fastapi.testclient import TestClient

from app import search
from app.adapters import claude
from app.jobs import Store
from app.main import app
from tests.test_favorites import KEY, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import fakes  # noqa: F401  (fixture)


def fresh(monkeypatch):
    monkeypatch.setattr(search, "_catalog", None)
    monkeypatch.setattr(search, "_answers", {})


def test_keyword_search_in_stub_mode(fakes, db, monkeypatch):  # noqa: F811
    fresh(monkeypatch)
    first = run(Store())  # the fakes fixture runs the pipeline in real mode with a fake Claude
    monkeypatch.setattr("app.pipeline.extract.pipeline_mode", lambda: "stub")
    word = first.recipe.ingredients[0].name.split()[0]
    r = TestClient(app).get("/api/recipes/search", params={"q": word})
    assert r.status_code == 200
    (hit,) = r.json()
    assert hit["key"] == KEY and hit["reason"]
    assert TestClient(app).get("/api/recipes/search", params={"q": "zzzzqqq"}).json() == []


def test_catalog_summaries_carry_cost_and_protein(fakes, db, monkeypatch):  # noqa: F811
    fresh(monkeypatch)
    run(Store())
    (item,) = search.catalog()
    assert item["key"] == KEY
    assert item["cost_per_serving_usd"] > 0
    # Estimated minutes start to finish once a recipe has them (timed_minutes is only the fallback).
    assert {"protein_g_per_serving", "total_minutes", "diet_tags", "ingredients"} <= set(item)


def test_claude_matches_are_checked_against_the_catalog(fakes, db, monkeypatch):  # noqa: F811
    fresh(monkeypatch)
    run(Store())
    monkeypatch.setattr("app.pipeline.extract.pipeline_mode", lambda: "real")
    monkeypatch.setattr(
        claude,
        "ask",
        lambda **_: search.Matches(
            matches=[
                search.Match(key="tiktok:made-up", reason="Not real"),
                search.Match(key=KEY, reason="Cheap and cozy"),
                search.Match(key=KEY, reason="Duplicate"),
            ]
        ),
    )
    results = search.search("cozy and cheap")
    assert [(r.key, r.reason) for r in results] == [(KEY, "Cheap and cozy")]


def test_claude_failure_falls_back_to_keywords(fakes, db, monkeypatch):  # noqa: F811
    fresh(monkeypatch)
    first = run(Store())
    monkeypatch.setattr("app.pipeline.extract.pipeline_mode", lambda: "real")

    def fail(**_):
        raise claude.ClaudeError("down")

    monkeypatch.setattr(claude, "ask", fail)
    assert [r.key for r in search.search(first.recipe.ingredients[0].name)] == [KEY]


def test_query_length_is_checked():
    client = TestClient(app)
    assert client.get("/api/recipes/search", params={"q": "a"}).status_code == 422
    assert client.get("/api/recipes/search", params={"q": "x" * 201}).status_code == 422
