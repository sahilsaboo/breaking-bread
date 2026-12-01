from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from app import ratings
from app.jobs import Store
from app.main import app
from tests.test_favorites import KEY, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import fakes  # noqa: F401  (fixture)

OTHER = "tiktok:456"


def devices(client, n):
    return [client.post("/api/devices").json()["device_id"] for _ in range(n)]


def rate(client, device, stars, key=KEY):
    return client.put(f"/api/devices/{device}/ratings/{key}", json={"stars": stars})


def test_week_starts_monday_eastern():
    # Sunday 10pm Eastern is still the week that began the Monday before.
    start = ratings.week_start(datetime(2026, 11, 29, 22, 0, tzinfo=ratings.EASTERN))
    assert start.isoformat() == "2026-11-23T00:00:00-05:00"
    # One minute into Monday starts a new week.
    assert ratings.week_start(datetime(2026, 11, 30, 0, 1, tzinfo=ratings.EASTERN)).date().isoformat() == "2026-11-30"


def test_rate_change_and_read_back(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    (me,) = devices(client, 1)
    assert client.get(f"/api/devices/{me}/ratings/{KEY}").json()["stars"] is None
    assert rate(client, me, 4).json()["stars"] == 4
    assert rate(client, me, 5).status_code == 200  # rating again replaces it
    assert client.get(f"/api/devices/{me}/ratings/{KEY}").json()["stars"] == 5
    assert len(db.tables["ratings"]) == 1
    assert rate(client, me, 6).status_code == 422
    assert rate(client, me, 3, key="tiktok:000").status_code == 404


def test_dish_of_the_week_needs_more_than_one_rating_to_win(fakes, db):  # noqa: F811
    run(Store())
    run(Store(), url="https://www.tiktok.com/@cook/video/456")
    client = TestClient(app)
    assert client.get("/api/recipes/dish-of-the-week").json() is None  # quiet week: no card

    a, b, c, d = devices(client, 4)
    rate(client, a, 5, key=OTHER)  # one perfect rating...
    for dev in (b, c, d):
        rate(client, dev, 5 if dev != d else 4)  # ...vs three that average 4.7
    dish = client.get("/api/recipes/dish-of-the-week").json()
    assert dish["recipe"]["key"] == KEY and dish["ratings"] == 3 and dish["average"] == 4.7
    assert dish["week_start"].endswith("-05:00") or dish["week_start"].endswith("-04:00")


def test_only_this_weeks_ratings_count(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    (me,) = devices(client, 1)
    rate(client, me, 5)
    last_week = (ratings.week_start() - timedelta(days=2)).isoformat()
    db.tables["ratings"][0]["updated_at"] = last_week
    assert client.get("/api/recipes/dish-of-the-week").json() is None
