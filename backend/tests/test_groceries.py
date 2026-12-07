"""Groceries (docs/decisions.md #25), against the fake Supabase."""

from fastapi.testclient import TestClient

from app.jobs import Store, store as app_store
from app.main import app
from tests.test_favorites import KEY, URL, db, run  # noqa: F401  (db is a fixture)
from tests.test_pipeline import fakes, wait  # noqa: F401  (fakes is a fixture)

OTHER = "tiktok:456"
OTHER_URL = "https://www.tiktok.com/@cook/video/456"


def setup(client):
    run(Store())
    run(Store(), url=OTHER_URL)
    return client.post("/api/devices").json()["device_id"]


def week(client, me, keys, owned=()):
    return client.put(
        f"/api/devices/{me}/groceries/week",
        json={"recipes": [{"key": k} for k in keys], "owned": list(owned)},
    )


def by_name(groceries):
    return {i["name"]: i for i in groceries["items"]}


def test_week_sync_keeps_check_offs(fakes, db):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    assert client.get(f"/api/devices/{me}/groceries").json()["items"] == []

    first = week(client, me, [KEY, OTHER]).json()
    rice = by_name(first)["rice"]
    # Both fake videos are the same recipe, so rice is bought once for it.
    assert rice["source"] == "week" and rice["recipes"] == ["Garlic Butter Rice"]
    assert rice["product"]["price_type"] == "estimate" and rice["store"] is None
    assert first["remaining"] == first["total"] > 0

    checked = client.patch(f"/api/devices/{me}/groceries/items/{rice['id']}", json={"checked": True}).json()
    assert checked["remaining"] == round(first["total"] - rice["line_total"], 2)

    # Changing the week rebuilds it; rice is still on it, so it stays checked.
    again = week(client, me, [KEY], owned=["garlic", "not-in-the-week"]).json()
    assert by_name(again)["rice"]["checked"] is True
    assert "garlic" not in by_name(again)  # owned: not on the list

    assert client.delete(f"/api/devices/{me}/groceries/sources", params={"source": "week"}).json()["items"] == []


def test_recipe_extras_and_order(fakes, db):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    job = app_store.create_job(url=URL, text=None)
    recipe_id = wait(app_store, job.job_id).recipe_id

    client.post(f"/api/devices/{me}/groceries/extras", json={"name": "  paper   towels "})
    added = client.put(
        f"/api/devices/{me}/groceries/recipe", json={"recipe_id": recipe_id, "owned_ingredient_ids": ["butter"], "servings": 8}
    ).json()
    week(client, me, [OTHER])
    items = client.get(f"/api/devices/{me}/groceries").json()["items"]
    # Week first, then recipes, then extras, whatever order they were added in.
    assert [i["source"] for i in items] == ["week"] * 3 + [f"recipe:{KEY}"] * 2 + ["extra"]
    assert items[3]["source_title"] == "Garlic Butter Rice"
    assert "butter" not in {i["name"] for i in added["items"]}
    extra = items[-1]
    assert extra["name"] == "paper towels" and extra["line_total"] is None and extra["product"] is None

    # A store for splitting by store later (issue #53), then cleared.
    stored = client.patch(f"/api/devices/{me}/groceries/items/{extra['id']}", json={"store": "Target"}).json()
    assert stored["items"][-1]["store"] == "Target"
    cleared = client.patch(f"/api/devices/{me}/groceries/items/{extra['id']}", json={"clear_store": True}).json()
    assert cleared["items"][-1]["store"] is None

    client.patch(f"/api/devices/{me}/groceries/items/{extra['id']}", json={"checked": True})
    after = client.delete(f"/api/devices/{me}/groceries/checked").json()
    assert "paper towels" not in by_name(after)
    gone = client.delete(f"/api/devices/{me}/groceries/items/{items[0]['id']}").json()
    assert len(gone["items"]) == 4


def test_rejections(fakes, db):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    assert client.post(f"/api/devices/{me}/groceries/extras", json={"name": "   "}).status_code == 422
    assert client.post(f"/api/devices/{me}/groceries/extras", json={"name": ""}).status_code == 422
    assert week(client, me, ["tiktok:000"]).status_code == 404
    assert client.put(f"/api/devices/{me}/groceries/recipe", json={"recipe_id": "rcp_nope"}).status_code == 404
    other = client.post("/api/devices").json()["device_id"]
    item = week(client, me, [KEY]).json()["items"][0]
    # Another browser can't change this list.
    assert client.patch(f"/api/devices/{other}/groceries/items/{item['id']}", json={"checked": True}).status_code == 404
    assert client.patch(f"/api/devices/{me}/groceries/items/not-a-uuid", json={"checked": True}).status_code == 404


def store(client, me, item, value):
    body = {"clear_store": True} if value is None else {"store": value}
    return client.patch(f"/api/devices/{me}/groceries/items/{item['id']}", json=body)


def test_stores_are_remembered_per_item(fakes, db):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    job = app_store.create_job(url=URL, text=None)
    recipe_id = wait(app_store, job.job_id).recipe_id
    first = week(client, me, [KEY]).json()
    assert first["stores"] == ["Trader Joe's", "Whole Foods", "Target"] and first["own_stores"] == []
    # The same rice on the list twice: from My week and from a recipe added on its own.
    client.put(f"/api/devices/{me}/groceries/recipe", json={"recipe_id": recipe_id})

    rice = by_name(first)["rice"]
    picked = store(client, me, rice, "  Star   Market ").json()
    assert {i["source"]: i["store"] for i in picked["items"] if i["name"] == "rice"} == {
        "week": "Star Market", f"recipe:{KEY}": "Star Market"
    }
    assert picked["stores"] == ["Trader Joe's", "Whole Foods", "Target", "Star Market"]
    assert picked["own_stores"] == ["Star Market"]
    # Only the capitals differ: the store already offered is used.
    butter = by_name(picked)["butter"]
    assert by_name(store(client, me, butter, "target").json())["butter"]["store"] == "Target"

    # Gone from the list, then back (a new week): it lands at the same store.
    client.delete(f"/api/devices/{me}/groceries/sources", params={"source": "week"})
    client.delete(f"/api/devices/{me}/groceries/sources", params={"source": f"recipe:{KEY}"})
    back = by_name(week(client, me, [KEY]).json())
    assert back["rice"]["store"] == "Star Market" and back["butter"]["store"] == "Target"
    assert back["garlic"]["store"] is None
    # Extras too, matched without regard to capitals or spaces.
    extra = by_name(client.post(f"/api/devices/{me}/groceries/extras", json={"name": "Paper Towels"}).json())
    extra = store(client, me, extra["Paper Towels"], "Target").json()
    client.delete(f"/api/devices/{me}/groceries/items/{by_name(extra)['Paper Towels']['id']}")
    again = client.post(f"/api/devices/{me}/groceries/extras", json={"name": "paper  towels"}).json()
    assert by_name(again)["paper towels"]["store"] == "Target"

    # Clearing a store forgets it for that item.
    cleared = store(client, me, back["butter"], None).json()
    assert by_name(cleared)["butter"]["store"] is None
    client.delete(f"/api/devices/{me}/groceries/sources", params={"source": "week"})
    assert by_name(week(client, me, [KEY]).json())["butter"]["store"] is None


def test_forget_a_store(fakes, db):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    rice = by_name(week(client, me, [KEY]).json())["rice"]
    # A new store typed in lowercase gets capitals; others are kept as typed.
    assert by_name(store(client, me, rice, "costco").json())["rice"]["store"] == "Costco"
    garlic = by_name(client.get(f"/api/devices/{me}/groceries").json())["garlic"]
    assert by_name(store(client, me, garlic, "h  mart").json())["garlic"]["store"] == "H Mart"
    assert by_name(store(client, me, garlic, "CVS").json())["garlic"]["store"] == "CVS"
    forgot = client.delete(f"/api/devices/{me}/groceries/stores", params={"store": "costco"}).json()
    assert by_name(forgot)["rice"]["store"] is None
    assert forgot["own_stores"] == ["CVS"] and "Costco" not in forgot["stores"]
    client.delete(f"/api/devices/{me}/groceries/sources", params={"source": "week"})
    assert by_name(week(client, me, [KEY]).json())["rice"]["store"] is None


def test_store_limits(fakes, db, monkeypatch):  # noqa: F811
    from app import groceries

    monkeypatch.setattr(groceries, "MAX_OWN_STORES", 1)
    client = TestClient(app)
    me = setup(client)
    items = week(client, me, [KEY]).json()["items"]
    assert store(client, me, items[0], "Costco").status_code == 200
    assert store(client, me, items[1], "Aldi").status_code == 422
    # Stores already offered are still fine.
    assert store(client, me, items[1], "costco").status_code == 200
    assert store(client, me, items[1], "Whole Foods").status_code == 200
    assert store(client, me, items[1], "x" * 41).status_code == 422


def test_pick_a_store_for_several(fakes, db):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    job = app_store.create_job(url=URL, text=None)
    recipe_id = wait(app_store, job.job_id).recipe_id
    items = by_name(week(client, me, [KEY]).json())
    client.put(f"/api/devices/{me}/groceries/recipe", json={"recipe_id": recipe_id})
    picks = {"item_ids": [items["rice"]["id"], items["garlic"]["id"]], "store": "trader joe's"}
    done = client.put(f"/api/devices/{me}/groceries/stores", json=picks).json()
    # Both picked, spelled like the offered store, and the recipe's rice and garlic moved too.
    assert {(i["source"], i["name"]): i["store"] for i in done["items"]} == {
        ("week", "rice"): "Trader Joe's", ("week", "garlic"): "Trader Joe's", ("week", "butter"): None,
        (f"recipe:{KEY}", "rice"): "Trader Joe's", (f"recipe:{KEY}", "garlic"): "Trader Joe's",
        (f"recipe:{KEY}", "butter"): None,
    }
    # Remembered for next time.
    client.delete(f"/api/devices/{me}/groceries/sources", params={"source": "week"})
    again = by_name(week(client, me, [KEY]).json())
    assert again["rice"]["store"] == again["garlic"]["store"] == "Trader Joe's"

    # null takes them off any store and forgets them.
    cleared = client.put(f"/api/devices/{me}/groceries/stores", json={"item_ids": [again["rice"]["id"], again["garlic"]["id"]], "store": None})
    assert all(i["store"] is None for i in cleared.json()["items"])
    client.delete(f"/api/devices/{me}/groceries/sources", params={"source": "week"})
    assert by_name(week(client, me, [KEY]).json())["rice"]["store"] is None

    # Unknown or malformed ids.
    assert client.put(f"/api/devices/{me}/groceries/stores", json={"item_ids": ["00000000-0000-4000-8000-000000000000"], "store": "Target"}).status_code == 404
    assert client.put(f"/api/devices/{me}/groceries/stores", json={"item_ids": ["nope"], "store": "Target"}).status_code == 404
    assert client.put(f"/api/devices/{me}/groceries/stores", json={"item_ids": [], "store": "Target"}).status_code == 422


def test_share_a_list_by_link(fakes, db, monkeypatch):  # noqa: F811
    from app import store_check

    monkeypatch.setattr(store_check, "pipeline_mode", lambda: "stub")  # no store guesses here
    client = TestClient(app)
    me = setup(client)
    week(client, me, [KEY])
    link = client.post(f"/api/devices/{me}/groceries/share").json()
    assert link["path"] == f"/g/{link['token']}" and len(link["token"]) >= 16
    # Same link every time until sharing stops.
    assert client.post(f"/api/devices/{me}/groceries/share").json() == link
    shared = f"gl_{link['token']}"

    # Whoever has the link sees the live list and can change all of it.
    theirs = client.get(f"/api/devices/{shared}/groceries").json()
    assert theirs == client.get(f"/api/devices/{me}/groceries").json()
    rice = by_name(theirs)["rice"]
    client.patch(f"/api/devices/{shared}/groceries/items/{rice['id']}", json={"checked": True})
    store(client, shared, by_name(theirs)["garlic"], "Target")
    client.post(f"/api/devices/{shared}/groceries/extras", json={"name": "oat milk"})
    mine = by_name(client.get(f"/api/devices/{me}/groceries").json())
    assert mine["rice"]["checked"] and mine["garlic"]["store"] == "Target" and "oat milk" in mine
    assert client.get(f"/api/devices/{shared}/groceries/store-hints").status_code == 200

    # The link doesn't give out the owner's device (favorites, history), and can't make links.
    assert client.post(f"/api/devices/{shared}/groceries/share").status_code == 404
    assert client.get(f"/api/devices/{shared}/favorites").status_code in (404, 422)
    assert client.get("/api/devices/gl_not-a-real-token-at-all/groceries").status_code == 404
    assert client.get("/api/devices/gl_x/groceries").status_code == 404

    # Stop sharing: the old link stops working; sharing again makes a new one.
    assert client.delete(f"/api/devices/{me}/groceries/share").status_code == 204
    gone = client.get(f"/api/devices/{shared}/groceries")
    assert gone.status_code == 404 and "turned off" in gone.json()["detail"]
    assert client.post(f"/api/devices/{me}/groceries/share").json()["token"] != link["token"]


def test_week_replaces_the_same_recipe_added_alone(fakes, db):  # noqa: F811
    """A recipe added on its own, then put in My week, is listed once, not twice."""
    client = TestClient(app)
    me = setup(client)
    job = app_store.create_job(url=URL, text=None)
    recipe_id = wait(app_store, job.job_id).recipe_id
    client.put(f"/api/devices/{me}/groceries/recipe", json={"recipe_id": recipe_id})
    other_job = app_store.create_job(url=OTHER_URL, text=None)
    other_id = wait(app_store, other_job.job_id).recipe_id
    client.put(f"/api/devices/{me}/groceries/recipe", json={"recipe_id": other_id})

    items = week(client, me, [KEY]).json()["items"]
    sources = {i["source"] for i in items}
    # KEY is covered by the week now; the recipe that isn't in the week stays.
    assert sources == {"week", f"recipe:{OTHER}"}
    names = [i["name"] for i in items if i["source"] == "week"]
    assert len(names) == len(set(names))
