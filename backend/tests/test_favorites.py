"""Shared recipes, favorites, sync codes, and Popular, against a fake Supabase."""

import copy
import csv
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import cache, favorites
from app.adapters import supabase
from app.jobs import Store
from app.main import app
from app.models import JobStatus
from tests.test_pipeline import URL, fakes, wait  # noqa: F401  (fakes is a fixture)

KEY = "tiktok:123"


class FakeSupabase:
    """Just enough PostgREST for app/: eq./ilike./gt. filters, select with one
    embedded table, order, limit, upserts, and the favorite_count trigger."""

    def __init__(self):
        self.tables = {"recipes": [], "devices": [], "favorites": [], "comments": [], "cookalongs": [], "cookalong_members": [], "ratings": [], "step_tips": [], "cooks": [], "grocery_items": [], "grocery_store_prefs": [], "store_availability": [], "grocery_shares": []}
        self.calls = 0
        self.down = False

    def _match(self, row, params):
        for col, cond in params.items():
            if col in ("select", "order", "limit"):
                continue
            op, _, value = cond.partition(".")
            cell = row.get(col)
            if isinstance(cell, bool):
                cell = str(cell).lower()  # PostgREST spells booleans true/false
            if op == "eq" and str(cell) != value:
                return False
            if op == "ilike" and str(cell).lower() != value.lower():
                return False
            if op == "gt" and not (cell > (int(value) if isinstance(cell, int) else value)):
                return False
            if op == "gte" and not (cell >= (int(value) if isinstance(cell, int) else value)):
                return False
            if op == "in" and str(cell) not in next(csv.reader([value[1:-1]], escapechar="\\")):
                return False
        return True

    @staticmethod
    def _field(row, field):
        """(name, value) for `col` or a JSON path like `alias:data->facts`."""
        name, _, path = field.rpartition(":") if ":" in field else (field, "", field)
        keys = path.split("->")
        value = row.get(keys[0])
        for k in keys[1:]:
            value = value.get(k) if isinstance(value, dict) else None
        return (name or keys[-1]), copy.deepcopy(value)

    def _select(self, row, select):
        if not select or select == "*":
            return copy.deepcopy(row)
        out = {}
        for part in select.replace(")", "").split(","):
            if "(" in part:
                table, first = part.split("(")
                ref = next((r for r in self.tables[table] if r["key"] == row["recipe_key"]), None)
                fields = [first] + select.split("(")[1].rstrip(")").split(",")[1:]
                out[table] = dict(self._field(ref, f) for f in fields) if ref else None
                break
            name, value = self._field(row, part)
            out[name] = value
        return out

    def request(self, method, table, *, params=None, json=None, prefer=None):
        self.calls += 1
        if self.down:
            raise supabase.SupabaseError("down")
        params = params or {}
        rows = self.tables[table]
        if method == "GET":
            found = [r for r in rows if self._match(r, params)]
            if order := params.get("order"):
                for spec in reversed(order.split(",")):
                    col, _, direction = spec.partition(".")
                    found.sort(key=lambda r: r.get(col) or 0, reverse=direction == "desc")
            if limit := params.get("limit"):
                found = found[: int(limit)]
            return [self._select(r, params.get("select")) for r in found]
        if method == "POST" and isinstance(json, list):  # bulk insert
            for row in json:
                self.request("POST", table, params=params, json=row, prefer=prefer)
            return None
        if method == "POST":
            pk = {"recipes": ("key",), "devices": ("id",), "favorites": ("device_id", "recipe_key"), "comments": ("id",),
                  "cookalongs": ("code",), "cookalong_members": ("id",), "ratings": ("device_id", "recipe_key"), "step_tips": ("id",), "cooks": ("id",), "grocery_items": ("id",),
                  "grocery_store_prefs": ("device_id", "item_name"),
                  "store_availability": ("item_name", "store"), "grocery_shares": ("token",)}[table]
            new = dict(json)
            now = datetime.now(UTC)
            if table == "cookalongs":
                new.setdefault("created_at", now.isoformat())
                new.setdefault("step", 1)
                new.setdefault("step_updated_at", now.isoformat())
                new.setdefault("step_updated_by", None)
                new.setdefault("expires_at", (now + timedelta(days=1)).isoformat())
            if table == "cookalong_members":
                new.setdefault("id", f"20000000-0000-4000-8000-{len(rows):012d}")
                for col, value in (("step", 1), ("done", False), ("reaction", None), ("reaction_at", None),
                                   ("joined_at", f"{now.isoformat()}{len(rows):04d}"), ("last_seen_at", now.isoformat())):
                    new.setdefault(col, value)
            if table == "step_tips":
                new.setdefault("id", f"30000000-0000-4000-8000-{len(rows):012d}")
                new.setdefault("created_at", f"{now.isoformat()}{len(rows):04d}")
            if table == "grocery_items":
                # self.calls only grows, so ids stay unique and created_at keeps insert order after deletes.
                new.setdefault("id", f"50000000-0000-4000-8000-{self.calls:012d}")
                new.setdefault("created_at", f"2026-01-01T00:00:00+00:00{self.calls:06d}")
            if table == "cooks":
                new.setdefault("id", f"40000000-0000-4000-8000-{len(rows):012d}")
                new.setdefault("cooked_at", f"{now.isoformat()}{len(rows):04d}")
            if table == "comments":
                new.setdefault("id", f"10000000-0000-4000-8000-{len(rows):012d}")
                new.setdefault("created_at", datetime.now(UTC).isoformat())
            if table == "devices":
                new.setdefault("id", f"00000000-0000-4000-8000-{len(rows):012d}")
            if table == "recipes":
                new.setdefault("favorite_count", 0)
            # Like Postgres via PostgREST: constraint violations are 409s.
            if table in ("favorites", "cooks"):
                for col, ref_table, ref_col in (("device_id", "devices", "id"), ("recipe_key", "recipes", "key")):
                    if not any(r[ref_col] == new[col] for r in self.tables[ref_table]):
                        body = f'{{"code":"23503","details":"Key ({col})=({new[col]}) is not present in table \\"{ref_table}\\"."}}'
                        raise supabase.SupabaseError("409", 409, body)
            if table == "devices" and any(r["sync_code"].lower() == new["sync_code"].lower() for r in rows):
                raise supabase.SupabaseError("409", 409, '{"code":"23505"}')
            existing = next((r for r in rows if all(r[k] == new[k] for k in pk)), None)
            if existing:
                if "merge-duplicates" in (prefer or ""):
                    existing.update(json)
                return None
            rows.append(new)
            if table == "favorites":
                self._recipe(new["recipe_key"])["favorite_count"] += 1
            return [copy.deepcopy(new)] if "representation" in (prefer or "") else None
        if method == "PATCH":
            for r in rows:
                if self._match(r, params):
                    r.update(json)
            return None
        if method == "DELETE":
            gone = [r for r in rows if self._match(r, params)]
            self.tables[table] = [r for r in rows if r not in gone]
            for r in gone:
                if table == "favorites":
                    self._recipe(r["recipe_key"])["favorite_count"] -= 1
            return None
        raise AssertionError(method)

    def _recipe(self, key):
        return next(r for r in self.tables["recipes"] if r["key"] == key)


@pytest.fixture
def db(monkeypatch, tmp_path):
    fake = FakeSupabase()
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_test")
    monkeypatch.setenv("EXTRACTION_CACHE", "on")
    monkeypatch.setenv("CACHE_DB", str(tmp_path / "local.sqlite3"))
    monkeypatch.setattr(cache, "DEMO_DIR", tmp_path / "no-demo")
    monkeypatch.setattr(supabase, "request", fake.request)
    favorites.forget_known_devices()  # each test has its own database
    return fake


def run(store, url=URL):
    job = wait(store, store.create_job(url=url, text=None).job_id)
    assert job.status == JobStatus.done
    return store.get_extraction(job.recipe_id)


# --- Shared cache ---------------------------------------------------------------


def test_a_video_anyone_ran_is_instant_after_a_restart(fakes, db, monkeypatch, tmp_path):  # noqa: F811
    _, calls = fakes
    first = run(Store())
    assert first.key == KEY
    assert [r["key"] for r in db.tables["recipes"]] == [KEY]
    work = (len(calls["claude"]), calls["download"])

    monkeypatch.setenv("CACHE_DB", str(tmp_path / "wiped.sqlite3"))  # Render wiped its disk
    again = run(Store(), url="https://www.tiktok.com/@cook/video/123?_r=1")

    assert (len(calls["claude"]), calls["download"]) == work
    assert again.key == KEY and again.steps == first.steps


def test_pasted_text_stays_out_of_the_shared_database(fakes, db):  # noqa: F811
    store = Store()
    job = wait(store, store.create_job(url=None, text="1 cup rice, 2 tbsp butter").job_id)
    assert job.status == JobStatus.done
    assert store.get_extraction(job.recipe_id).key is None
    assert db.tables["recipes"] == []


def test_a_down_database_falls_back_to_the_pipeline(fakes, db):  # noqa: F811
    db.down = True
    assert run(Store()).key == KEY


def test_plan_exposes_the_recipe_key(fakes, db):  # noqa: F811
    store = Store()
    job = wait(store, store.create_job(url=URL, text=None).job_id)
    from app.main import store as _  # noqa: F401
    from app.pipeline.plan import build_plan

    assert build_plan(store.get_extraction(job.recipe_id), "02139", []).recipe_key == KEY


def test_a_demo_video_is_added_to_the_shared_database_so_it_can_be_saved(fakes, db, monkeypatch, tmp_path):  # noqa: F811
    _, calls = fakes
    extraction = run(Store())
    db.tables["recipes"].clear()  # as if it only ever came from the committed file
    monkeypatch.setattr(cache, "DEMO_DIR", tmp_path / "demo")
    path = cache.demo_fixture_path(KEY)
    path.parent.mkdir()
    path.write_text(cache._dump(extraction), encoding="utf-8")
    work = (len(calls["claude"]), calls["download"])

    run(Store())

    assert (len(calls["claude"]), calls["download"]) == work
    assert [r["key"] for r in db.tables["recipes"]] == [KEY]
    client = TestClient(app)
    device = client.post("/api/devices").json()
    assert client.put(f"/api/devices/{device['device_id']}/favorites/{KEY}").json()["favorite_count"] == 1


# --- Favorites and sync codes ---------------------------------------------------


def test_sync_codes_are_two_plain_words():
    for _ in range(50):
        code = favorites.new_code()
        assert favorites.CODE_PATTERN.match(code)
        assert sum(c.isupper() for c in code) == 2


def test_favorite_count_follows_saves_from_two_devices(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    a = client.post("/api/devices").json()
    b = client.post("/api/devices").json()
    assert a["sync_code"] != b["sync_code"]

    assert client.put(f"/api/devices/{a['device_id']}/favorites/{KEY}").json()["favorite_count"] == 1
    assert client.put(f"/api/devices/{a['device_id']}/favorites/{KEY}").json()["favorite_count"] == 1  # idempotent
    state = client.put(f"/api/devices/{b['device_id']}/favorites/{KEY}").json()
    assert state == {"recipe_key": KEY, "favorited": True, "favorite_count": 2}

    saved = client.get(f"/api/devices/{a['device_id']}/favorites").json()
    assert [(r["key"], r["favorite_count"]) for r in saved] == [(KEY, 2)]

    gone = client.delete(f"/api/devices/{b['device_id']}/favorites/{KEY}").json()
    assert gone["favorited"] is False and gone["favorite_count"] == 1
    assert client.get(f"/api/devices/{b['device_id']}/favorites/{KEY}").json()["favorited"] is False


def test_sync_code_restores_favorites_ignoring_case_and_spaces(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    device = client.post("/api/devices").json()
    client.put(f"/api/devices/{device['device_id']}/favorites/{KEY}")

    code = device["sync_code"]
    spaced = code[0] + code[1:].replace(next(c for c in code[1:] if c.isupper()), " " + next(c for c in code[1:] if c.isupper()), 1)
    restored = client.post("/api/devices/restore", json={"sync_code": f"  {spaced.lower()} "}).json()
    assert restored["device_id"] == device["device_id"]
    assert [r["key"] for r in client.get(f"/api/devices/{restored['device_id']}/favorites").json()] == [KEY]


def test_saving_takes_two_database_calls(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    device = client.post("/api/devices").json()
    before = db.calls
    client.put(f"/api/devices/{device['device_id']}/favorites/{KEY}")
    assert db.calls - before == 2


def test_a_repeated_sync_code_gets_a_new_one(fakes, db, monkeypatch):  # noqa: F811
    codes = iter(["CrispyBasil", "CrispyBasil", "SunnyMango"])
    monkeypatch.setattr(favorites, "new_code", lambda: next(codes))
    client = TestClient(app)
    assert client.post("/api/devices").json()["sync_code"] == "CrispyBasil"
    assert client.post("/api/devices").json()["sync_code"] == "SunnyMango"


def test_an_unknown_device_is_404_with_the_message_the_frontend_expects(fakes, db):  # noqa: F811
    run(Store())
    r = TestClient(app).put(f"/api/devices/00000000-0000-4000-8000-00000000abcd/favorites/{KEY}")
    assert r.status_code == 404 and r.json()["detail"] == "Unknown device."


def test_bad_codes_and_unknown_recipes_are_404(fakes, db):  # noqa: F811
    client = TestClient(app)
    assert client.post("/api/devices/restore", json={"sync_code": "NoSuchCode"}).status_code == 404
    assert client.post("/api/devices/restore", json={"sync_code": "drop table;"}).status_code == 404
    device = client.post("/api/devices").json()
    assert client.put(f"/api/devices/{device['device_id']}/favorites/tiktok:999").status_code == 404
    assert client.get("/api/devices/not-a-uuid/favorites").status_code == 404


def test_favorites_say_so_when_the_database_is_off():
    client = TestClient(app)
    assert client.post("/api/devices").status_code == 503
    assert client.get("/api/recipes/popular").json() == []


def test_popular_sorts_by_saves(fakes, db):  # noqa: F811
    run(Store())
    run(Store(), url="https://www.tiktok.com/@cook/video/456")
    run(Store(), url="https://www.tiktok.com/@cook/video/789")  # nobody saved this one
    client = TestClient(app)
    devices = [client.post("/api/devices").json()["device_id"] for _ in range(3)]
    for d in devices:
        client.put(f"/api/devices/{d}/favorites/tiktok:456")
    client.put(f"/api/devices/{devices[0]}/favorites/{KEY}")

    popular = client.get("/api/recipes/popular").json()
    assert [(r["key"], r["favorite_count"]) for r in popular] == [("tiktok:456", 3), (KEY, 1), ("tiktok:789", 0)]
    assert popular[0]["source_url"]


def test_share_links_find_a_recipe_by_video_key(fakes, db):  # noqa: F811
    run(Store())
    client = TestClient(app)
    r = client.get(f"/api/recipes/shared/{KEY}")
    assert r.status_code == 200
    assert r.json()["key"] == KEY and r.json()["source_url"]
    assert client.get("/api/recipes/shared/tiktok:000").status_code == 404
