from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.jobs import Store
from app.main import app
from tests.test_favorites import KEY, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import fakes  # noqa: F401  (fixture)


def start(client, name="Sam", key=KEY, servings=None):
    return client.post("/api/cookalongs", json={"recipe_key": key, "name": name, "servings": servings})


def test_start_join_and_follow_along(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    r = start(client, servings=6)
    assert r.status_code == 201
    seat = r.json()
    code, host = seat["room"]["code"], seat["member_id"]
    assert len(code) == 6 and seat["room"]["servings"] == 6 and seat["room"]["title"]
    assert [m["name"] for m in seat["room"]["members"]] == ["Sam"]

    friend = client.post(f"/api/cookalongs/{code.lower()}/members", json={"name": "Alex"}).json()["member_id"]
    assert seat["room"]["step"] == 1

    # No leader: either person moves the shared screen, forward or back.
    room = client.patch(f"/api/cookalongs/{code}/members/{friend}", json={"step": 4, "reaction": "help"}).json()
    assert room["step"] == 4 and room["step_updated_by"] == "Alex"
    alex = next(m for m in room["members"] if m["name"] == "Alex")
    assert alex["reaction"] == "help" and alex["online"] and alex["reaction_at"]
    moved_at = room["step_updated_at"]

    room = client.patch(f"/api/cookalongs/{code}/members/{host}", json={"step": 3}).json()
    assert room["step"] == 3 and room["step_updated_by"] == "Sam" and room["step_updated_at"] >= moved_at

    # A plain check-in doesn't move anything.
    assert client.patch(f"/api/cookalongs/{code}/members/{friend}", json={}).json()["step"] == 3

    assert client.delete(f"/api/cookalongs/{code}/members/{friend}").status_code == 204
    assert [m["name"] for m in client.get(f"/api/cookalongs/{code}").json()["members"]] == ["Sam"]


def test_people_who_stop_checking_in_show_offline(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    seat = start(client).json()
    old = (datetime.now(UTC) - timedelta(minutes=5)).isoformat()
    db.tables["cookalong_members"][0]["last_seen_at"] = old
    assert client.get(f"/api/cookalongs/{seat['room']['code']}").json()["members"][0]["online"] is False


def test_reactions_clear_after_a_minute(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    seat = start(client).json()
    code, me = seat["room"]["code"], seat["member_id"]
    assert client.patch(f"/api/cookalongs/{code}/members/{me}", json={"reaction": "nice"}).json()["members"][0]["reaction"] == "nice"
    db.tables["cookalong_members"][0]["reaction_at"] = (datetime.now(UTC) - timedelta(minutes=2)).isoformat()
    assert client.get(f"/api/cookalongs/{code}").json()["members"][0]["reaction"] is None


def test_bad_codes_names_and_ended_rooms(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    assert client.get("/api/cookalongs/NOPE00").status_code == 404
    assert start(client, name="sh1thead").status_code == 422
    assert start(client, key="tiktok:000").status_code == 404
    seat = start(client).json()
    code = seat["room"]["code"]
    assert client.patch(f"/api/cookalongs/{code}/members/not-a-uuid", json={}).status_code == 404
    db.tables["cookalongs"][0]["expires_at"] = (datetime.now(UTC) - timedelta(hours=1)).isoformat()
    r = client.get(f"/api/cookalongs/{code}")
    assert r.status_code == 404 and "ended" in r.json()["detail"]


def test_rooms_are_capped(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    code = start(client).json()["room"]["code"]
    for n in range(11):
        assert client.post(f"/api/cookalongs/{code}/members", json={"name": f"Cook {n}"}).status_code == 201
    r = client.post(f"/api/cookalongs/{code}/members", json={"name": "One more"})
    assert r.status_code == 422 and "full" in r.json()["detail"]
