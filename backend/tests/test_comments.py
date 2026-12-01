import pytest
from fastapi.testclient import TestClient

from app import moderation
from app.jobs import Store
from app.main import app
from tests.test_favorites import KEY, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import fakes  # noqa: F401  (fixture)


@pytest.mark.parametrize(
    "text",
    [
        "Used scallions instead of onion and it was great.",
        "Doubled the garlic. Cook the chicken in two batches!",
        "Mr. Assman's tip: rest the pasta for 2 minutes.",
    ],
)
def test_ordinary_tips_pass(text):
    assert moderation.check(text) is None


@pytest.mark.parametrize(
    "text",
    [
        "this recipe is shit",
        "sh1t recipe",
        "check out www.spam-site.com",
        "https://example.com for more",
        "email me at cook@example.com",
        "call 617 555 0199 now",
        "follow @cookingking",
        "soooooooooo good",
        "THIS IS THE BEST RECIPE EVER MADE TRUST ME",
        "ok",
        "x" * 501,
    ],
)
def test_screen_blocks_what_a_tip_never_needs(text):
    assert moderation.check(text)


def post(client, device, body, name=None, key=KEY):
    return client.post(f"/api/devices/{device}/comments", json={"recipe_key": key, "body": body, "name": name})


def test_post_list_and_delete_own(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    me = client.post("/api/devices").json()["device_id"]
    other = client.post("/api/devices").json()["device_id"]

    r = post(client, me, "  Added a squeeze of   lemon at the end. ", name="Sam")
    assert r.status_code == 201
    mine = r.json()
    assert mine["body"] == "Added a squeeze of lemon at the end." and mine["name"] == "Sam" and mine["mine"]

    listed = client.get(f"/api/recipes/shared/{KEY}/comments", params={"device_id": other}).json()
    assert [c["id"] for c in listed] == [mine["id"]] and listed[0]["mine"] is False
    assert client.get(f"/api/recipes/shared/{KEY}/comments", params={"device_id": me}).json()[0]["mine"] is True

    assert client.delete(f"/api/devices/{other}/comments/{mine['id']}").status_code == 404  # not theirs
    assert client.delete(f"/api/devices/{me}/comments/{mine['id']}").status_code == 204
    assert client.get(f"/api/recipes/shared/{KEY}/comments").json() == []


def test_rejections_say_why(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    me = client.post("/api/devices").json()["device_id"]
    r = post(client, me, "visit www.spam-site.com")
    assert r.status_code == 422 and "Links" in r.json()["detail"]
    assert post(client, me, "Nice tip", name="sh1thead").status_code == 422
    assert post(client, me, "Nice tip", key="tiktok:000").status_code == 404
    assert post(client, "00000000-0000-4000-8000-999999999999", "Nice tip").status_code == 404


def test_a_few_per_hour(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    me = client.post("/api/devices").json()["device_id"]
    for n in range(5):
        assert post(client, me, f"Tip number {n} about the sauce").status_code == 201
    r = post(client, me, "One more tip about the sauce")
    assert r.status_code == 422 and "hour" in r.json()["detail"]
