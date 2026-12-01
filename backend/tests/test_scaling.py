import pytest

from app import scaling
from app.adapters import claude
from app.models import Step
from app.pipeline import guidance
from app.pipeline.guidance import DraftScaledStep, DraftScaledSteps
from tests.test_api import TIKTOK, client, finished_job, instant_stages  # noqa: F401  (fixtures)


def plan(client, recipe_id, **body):  # noqa: F811
    return client.post(f"/api/recipes/{recipe_id}/plan", json={"zip_code": "02139", **body}).json()


def test_doubling_scales_amounts_and_trip_but_not_per_serving(client):  # noqa: F811
    recipe_id = finished_job(client, url=TIKTOK)["recipe_id"]
    base = plan(client, recipe_id)
    n = base["servings"]["value"]
    double = plan(client, recipe_id, servings=n * 2)

    assert double["servings"] == {"value": n * 2, "estimated": False}
    assert double["original_servings"] == n and double["steps_servings"] == n
    for a, b in zip(base["ingredients"], double["ingredients"]):
        if a["grams"] is not None:
            assert b["grams"] == pytest.approx(a["grams"] * 2, abs=0.1)
        if a["quantity"] is not None:
            assert b["quantity"] == pytest.approx(a["quantity"] * 2, abs=0.01)
    assert double["costs"]["trip_total"] >= base["costs"]["trip_total"]
    assert double["costs"]["per_meal"] == pytest.approx(base["costs"]["per_meal"], abs=0.02)
    assert double["macros_per_serving"] == base["macros_per_serving"]


def test_same_servings_is_unchanged(client):  # noqa: F811
    recipe_id = finished_job(client, url=TIKTOK)["recipe_id"]
    base = plan(client, recipe_id)
    assert plan(client, recipe_id, servings=base["servings"]["value"]) == base


def test_servings_are_bounded(client):  # noqa: F811
    recipe_id = finished_job(client, url=TIKTOK)["recipe_id"]
    path = f"/api/recipes/{recipe_id}/plan"
    assert client.post(path, json={"zip_code": "02139", "servings": 0}).status_code == 422
    assert client.post(path, json={"zip_code": "02139", "servings": 25}).status_code == 422


def test_steps_endpoint_returns_original_steps_in_stub_mode(client):  # noqa: F811
    recipe_id = finished_job(client, url=TIKTOK)["recipe_id"]
    base = plan(client, recipe_id)
    r = client.post(f"/api/recipes/{recipe_id}/steps", json={"servings": 8})
    assert r.status_code == 200
    assert r.json() == base["steps"]
    assert client.post("/api/recipes/nope/steps", json={"servings": 2}).status_code == 404


def steps():
    return [
        Step(order=1, instruction="Add 2 cups of corn.", terms=[], video_start_seconds=3.0, video_end_seconds=6.0),
        Step(order=2, instruction="Sear the chicken for 4 minutes.", timer_seconds=240, video_start_seconds=9.0),
    ]


def draft(*texts):
    return DraftScaledSteps(steps=[DraftScaledStep(instruction=t, timer_seconds=None, doneness_cue=None,
                                                   safety_note=None, equipment_swap=None) for t in texts])


def test_scaled_steps_keep_clips(monkeypatch):
    from app.models import Recipe, Servings

    monkeypatch.setattr(claude, "ask", lambda **_: draft("Add 4 cups of corn.", "Sear the chicken in two batches."))
    recipe = Recipe(id="r", source_url=None, title="t", servings=Servings(value=2, estimated=False), ingredients=[])
    out = guidance.scale_steps(recipe, steps(), [], 4)
    assert out[0].instruction == "Add 4 cups of corn."
    assert (out[0].video_start_seconds, out[1].video_start_seconds) == (3.0, 9.0)


def test_scaled_steps_must_keep_the_step_count(monkeypatch):
    from app.models import Recipe, Servings

    monkeypatch.setattr(claude, "ask", lambda **_: draft("Only one step."))
    recipe = Recipe(id="r", source_url=None, title="t", servings=Servings(value=2, estimated=False), ingredients=[])
    with pytest.raises(claude.ClaudeError):
        guidance.scale_steps(recipe, steps(), [], 4)


def test_scaled_steps_are_cached_per_size(monkeypatch):
    from app.models import Macros, Recipe, Servings
    from app.pipeline.result import Extraction

    calls = []
    monkeypatch.setattr(scaling, "pipeline_mode", lambda: "real")
    monkeypatch.setattr(scaling, "scale_steps", lambda r, s, i, n: calls.append(n) or s)
    monkeypatch.setattr(scaling, "_cache", type(scaling._cache)())
    e = Extraction(
        recipe=Recipe(id="r", source_url=None, title="t", servings=Servings(value=2, estimated=False), ingredients=[]),
        steps=steps(), products={}, macros_total=Macros(calories=1, protein_g=1, carbs_g=1, fat_g=1, approximate=True),
        key="tiktok:1",
    )
    scaling.steps_for(e, "r", 4)
    scaling.steps_for(e, "r", 4)
    scaling.steps_for(e, "r", 2)  # the video's own size: no call
    assert calls == [4]
