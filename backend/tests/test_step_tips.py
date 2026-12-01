from fastapi.testclient import TestClient

from app import step_tips
from app.adapters import claude
from app.jobs import Store
from app.main import app
from app.pipeline import guidance
from tests.test_favorites import KEY, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import fakes  # noqa: F401  (fixture)
from tests.test_step_upgrade import fake_ask, old_steps


def tip(client, device, body, step=2, version=4, name=None, key=KEY):
    return client.post(
        f"/api/devices/{device}/step-tips",
        json={"recipe_key": key, "steps_version": version, "step": step, "body": body, "name": name},
    )


def listed(client, version=4, device=None):
    params = {"steps_version": version, **({"device_id": device} if device else {})}
    return client.get(f"/api/recipes/shared/{KEY}/step-tips", params=params).json()


def test_post_list_and_delete_own(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    me, other = (client.post("/api/devices").json()["device_id"] for _ in range(2))
    r = tip(client, me, "  Turn the heat   down here; mine burned. ", name="Sam")
    assert r.status_code == 201
    mine = r.json()
    assert mine["body"] == "Turn the heat down here; mine burned." and mine["step"] == 2 and mine["mine"]

    assert [t["id"] for t in listed(client, device=other)] == [mine["id"]]
    assert listed(client, device=other)[0]["mine"] is False
    assert listed(client, version=3) == []  # tips belong to one version of the steps

    assert client.delete(f"/api/devices/{other}/step-tips/{mine['id']}").status_code == 404
    assert client.delete(f"/api/devices/{me}/step-tips/{mine['id']}").status_code == 204
    assert listed(client) == []


def test_rejections_say_why(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    me = client.post("/api/devices").json()["device_id"]
    r = tip(client, me, "see www.spam-site.com")
    assert r.status_code == 422 and "Links" in r.json()["detail"]
    assert tip(client, me, "ok").status_code == 422
    assert tip(client, me, "x" * 201).status_code == 422
    assert tip(client, me, "Stir more often", key="tiktok:000").status_code == 404
    for n in range(10):
        assert tip(client, me, f"Tip number {n} for this step").status_code == 201
    r = tip(client, me, "One more tip for this step")
    assert r.status_code == 422 and "hour" in r.json()["detail"]


def test_new_step_for_follows_splits_and_merges():
    # old 1 -> new 1-2 (split), old 2-3 -> new 3 (merge), old 4 dropped
    mapping = [(1, 1), (1, 1), (2, 3)]
    assert step_tips.new_step_for(1, mapping) == 1
    assert step_tips.new_step_for(3, mapping) == 3
    assert step_tips.new_step_for(4, mapping) is None


def test_remap_moves_tips_onto_rewritten_steps(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    me = client.post("/api/devices").json()["device_id"]
    tip(client, me, "Preheat the pan first", step=1, version=1)
    tip(client, me, "Taste before salting", step=3, version=1)
    tip(client, me, "This step was dropped", step=9, version=1)
    moved = step_tips.remap(KEY, 1, 4, [(1, 1), (2, 3)])
    assert moved == 2
    assert sorted((t["step"], t["body"]) for t in listed(client, version=4)) == [
        (1, "Preheat the pan first"),
        (2, "Taste before salting"),
    ]
    assert [t["body"] for t in listed(client, version=1)] == ["This step was dropped"]


def test_rewrite_reports_where_each_step_came_from(monkeypatch):
    monkeypatch.setattr(claude, "ask", fake_ask)
    steps, mapping = guidance.shorten_steps_mapped(old_steps())
    assert len(steps) == len(mapping) == 4
    assert mapping[:3] == [(1, 1), (1, 1), (2, 2)]
