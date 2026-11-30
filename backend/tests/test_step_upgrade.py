import json

from app import cache, step_upgrade
from app.adapters import claude, supabase
from app.models import Step
from app.pipeline import guidance
from app.pipeline.guidance import DraftShortStep, DraftShortSteps
from app.pipeline.result import STEPS_VERSION, Extraction


def old_steps():
    return [
        Step(order=1, instruction="Wash your hands. Rinse the lime and chop the cilantro.", video_start_seconds=2.0, video_end_seconds=8.0),
        Step(order=2, instruction="Simmer the sauce for 5 minutes.", timer_seconds=300, video_start_seconds=10.0, video_end_seconds=20.0),
    ]


def fake_ask(**_):
    def s(from_step, text, timer=None):
        return DraftShortStep(from_step=from_step, instruction=text, timer_seconds=timer, doneness_cue=None,
                              safety_note=None, equipment_swap=None, terms=[])
    return DraftShortSteps(steps=[s(1, "Wash your hands."), s(1, "Rinse the lime and chop the cilantro."),
                                  s(2, "Simmer the sauce.", 300), s(9, "Serve.")])


def test_split_steps_keep_their_original_video_clip(monkeypatch):
    monkeypatch.setattr(claude, "ask", fake_ask)
    new = guidance.shorten_steps(old_steps())
    assert [s.order for s in new] == [1, 2, 3, 4]
    assert (new[1].video_start_seconds, new[1].video_end_seconds) == (2.0, 8.0)
    assert (new[2].video_start_seconds, new[2].timer_seconds) == (10.0, 300)
    # A from_step that doesn't exist gets no clip rather than a wrong one.
    assert new[3].video_start_seconds is None


def test_merged_steps_play_from_first_start_to_last_end(monkeypatch):
    def merge(**_):
        return DraftShortSteps(steps=[DraftShortStep(from_step=1, to_step=2, instruction="Wash, chop, and simmer.",
                                                     timer_seconds=300, doneness_cue=None, safety_note=None,
                                                     equipment_swap=None, terms=[])])
    monkeypatch.setattr(claude, "ask", merge)
    (step,) = guidance.shorten_steps(old_steps())
    assert (step.video_start_seconds, step.video_end_seconds) == (2.0, 20.0)


def stored(steps_version=None):
    from app.models import Macros, Recipe, Servings
    e = Extraction(
        recipe=Recipe(id="r", source_url=None, title="t", servings=Servings(value=2, estimated=False), ingredients=[]),
        steps=old_steps(),
        products={},
        macros_total=Macros(calories=1, protein_g=1, carbs_g=1, fat_g=1, approximate=True),
    )
    data = json.loads(cache._dump(e))
    if steps_version is None:
        del data["steps_version"]
    else:
        data["steps_version"] = steps_version
    return data


def test_unversioned_data_is_old_and_new_extractions_are_current():
    assert step_upgrade.needs_upgrade(stored())
    assert not step_upgrade.needs_upgrade(stored(STEPS_VERSION))
    assert json.loads(cache._dump(cache._load(json.dumps(stored(STEPS_VERSION)), "r")))["steps_version"] == STEPS_VERSION


def test_upgrade_shared_patches_only_old_rows(monkeypatch):
    monkeypatch.setattr(claude, "ask", fake_ask)
    calls = []

    def fake_request(method, table, *, params=None, json=None, prefer=None):
        calls.append((method, params, json))
        if method == "GET":
            return [{"key": "tiktok:1", "data": stored()}, {"key": "tiktok:2", "data": stored(STEPS_VERSION)}]
        return None

    monkeypatch.setattr(supabase, "request", fake_request)
    assert step_upgrade.upgrade_shared() == 1
    patches = [c for c in calls if c[0] == "PATCH"]
    assert len(patches) == 1
    assert patches[0][1] == {"key": "eq.tiktok:1"}
    assert set(patches[0][2]) == {"data"}  # never touches last_used_at or favorite_count
    assert patches[0][2]["data"]["steps_version"] == STEPS_VERSION
    assert len(patches[0][2]["data"]["steps"]) == 4


def test_background_upgrade_is_off_in_tests():
    assert not step_upgrade.enabled()


def test_demo_fixture_uses_upgraded_shared_steps(monkeypatch):
    fixture = cache._load(json.dumps(stored()), "r")
    shared = cache._load(json.dumps(stored(STEPS_VERSION)), "r")
    shared.steps = shared.steps[:1]
    monkeypatch.setenv("EXTRACTION_CACHE", "on")
    monkeypatch.setattr(cache, "_demo_fixture", lambda key, rid: fixture)
    monkeypatch.setattr(cache, "_shared_get", lambda key, rid: shared)
    monkeypatch.setattr(supabase, "configured", lambda: True)
    hit = cache.get("tiktok:1", recipe_id="r")
    assert hit.steps_version == STEPS_VERSION
    assert len(hit.steps) == 1
