"""Cooking history (docs/decisions.md #23), against the fake Supabase."""

from fastapi.testclient import TestClient

from app.jobs import Store
from app.main import app
from tests.test_favorites import KEY, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import fakes  # noqa: F401  (fixture)

OTHER = "tiktok:456"


def test_record_list_and_remove(fakes, db):  # noqa: F811
    run(Store())
    run(Store(), url="https://www.tiktok.com/@cook/video/456")
    client = TestClient(app)
    me = client.post("/api/devices").json()["device_id"]
    client.put(f"/api/devices/{me}/ratings/{KEY}", json={"stars": 4})

    first = client.post(f"/api/devices/{me}/cooks", json={"recipe_key": KEY, "servings": 3})
    assert first.status_code == 201
    entry = first.json()
    assert entry["recipe"]["key"] == KEY and entry["servings"] == 3 and entry["stars"] == 4
    assert entry["recipe"]["total_minutes"] == 15
    # Finishing again soon after (a refresh, "See the steps again") isn't a second cook.
    again = client.post(f"/api/devices/{me}/cooks", json={"recipe_key": KEY, "servings": 3}).json()
    assert again["id"] == entry["id"]
    client.post(f"/api/devices/{me}/cooks", json={"recipe_key": OTHER})

    history = client.get(f"/api/devices/{me}/cooks").json()
    assert [(h["recipe"]["key"], h["stars"]) for h in history] == [(OTHER, None), (KEY, 4)]  # newest first

    # Another browser sees only its own, and can't delete someone else's.
    other = client.post("/api/devices").json()["device_id"]
    assert client.get(f"/api/devices/{other}/cooks").json() == []
    assert client.delete(f"/api/devices/{other}/cooks/{entry['id']}").status_code == 404

    assert client.delete(f"/api/devices/{me}/cooks/{entry['id']}").status_code == 204
    assert [h["recipe"]["key"] for h in client.get(f"/api/devices/{me}/cooks").json()] == [OTHER]


def test_unknown_recipe_or_device(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    me = client.post("/api/devices").json()["device_id"]
    assert client.post(f"/api/devices/{me}/cooks", json={"recipe_key": "tiktok:000"}).status_code == 404
    assert client.post(f"/api/devices/{me}/cooks", json={"recipe_key": KEY, "servings": 99}).status_code == 422
    missing = "00000000-0000-4000-8000-999999999999"
    assert client.post(f"/api/devices/{missing}/cooks", json={"recipe_key": KEY}).status_code == 404
