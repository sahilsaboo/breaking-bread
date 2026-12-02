"""Store checks (docs/decisions.md #27): does a store likely carry an item? Fake Claude, fake Supabase."""

import json

from fastapi.testclient import TestClient

from app import store_check
from app.adapters import claude
from app.main import app
from tests.test_favorites import KEY, db  # noqa: F401  (db is a fixture)
from tests.test_groceries import by_name, setup, store, week
from tests.test_pipeline import fakes  # noqa: F401  (fakes is a fixture)


def fake_claude(monkeypatch, *, fail=False):
    """Claude says Target has no salmon (no fresh fish counter); everything else is likely."""
    calls: list[list[tuple[str, str]]] = []
    original = claude.ask

    def ask(*, system, prompt, output, **kw):
        if output is not store_check.DraftChecks:
            return original(system=system, prompt=prompt, output=output, **kw)
        if fail:
            raise claude.ClaudeError("down")
        groups = json.loads(prompt.split("<pairs>\n")[1].split("\n</pairs>")[0])
        pairs = [(g["item"], s) for g in groups for s in g["stores"]]
        calls.append(pairs)
        return store_check.DraftChecks(checks=[
            store_check.DraftCheck(item=i, store=s, carries="unlikely", note="No fresh fish counter")
            if "salmon" in i.lower() and s.lower() == "target"
            else store_check.DraftCheck(item=i, store=s, carries="likely")
            for i, s in pairs
        ])

    monkeypatch.setattr(claude, "ask", ask)
    monkeypatch.setattr(store_check, "pipeline_mode", lambda: "real")
    return calls


def hints(client, me):
    return {h["item_id"]: h for h in client.get(f"/api/devices/{me}/groceries/store-hints").json()["hints"]}


def test_warns_and_suggests_and_remembers(fakes, db, monkeypatch):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    items = by_name(week(client, me, [KEY]).json())
    store(client, me, items["rice"], "Target")
    salmon = by_name(client.post(f"/api/devices/{me}/groceries/extras", json={"name": "Salmon  Fillets"}).json())
    store(client, me, salmon["Salmon Fillets"], "Target")
    calls = fake_claude(monkeypatch)

    got = hints(client, me)
    # Salmon at Target: probably not there, and the pick stands.
    assert got[salmon["Salmon Fillets"]["id"]] == {
        "item_id": salmon["Salmon Fillets"]["id"], "suggested_store": None, "unlikely": True, "note": "No fresh fish counter"
    }
    assert items["rice"]["id"] not in got  # Target likely has rice: nothing to say
    # No store yet: the store the list already uses, since it likely has them.
    assert got[items["garlic"]["id"]]["suggested_store"] == "Target"
    assert got[items["butter"]["id"]]["suggested_store"] == "Target"
    assert len(calls) == 1 and len(calls[0]) == 4  # every pair in one call

    # Asked once: the answers are saved and shared.
    assert hints(client, me) == got and len(calls) == 1
    other = setup(client)
    week(client, other, [KEY])
    rice_elsewhere = by_name(client.get(f"/api/devices/{other}/groceries").json())["rice"]
    store(client, other, rice_elsewhere, "Target")
    hints(client, other)
    assert len(calls) == 1
    assert {r["item_name"] for r in db.tables["store_availability"]} == {"rice", "garlic", "butter", "salmon fillets"}


def test_picker_checks_every_store(fakes, db, monkeypatch):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    salmon = by_name(client.post(f"/api/devices/{me}/groceries/extras", json={"name": "salmon"}).json())["salmon"]
    store(client, me, salmon, "Costco")
    calls = fake_claude(monkeypatch)

    got = client.get(f"/api/devices/{me}/groceries/items/{salmon['id']}/stores").json()
    assert [(c["store"], c["carries"]) for c in got["checks"]] == [
        ("Trader Joe's", "likely"), ("Whole Foods", "likely"), ("Target", "unlikely"), ("Costco", "likely")
    ]
    assert got["checks"][2]["note"] == "No fresh fish counter" and got["approximate"] is True
    assert len(calls) == 1
    client.get(f"/api/devices/{me}/groceries/items/{salmon['id']}/stores")
    assert len(calls) == 1  # saved

    missing = client.get(f"/api/devices/{me}/groceries/items/00000000-0000-4000-8000-000000000000/stores")
    assert missing.status_code == 404


def test_no_guesses_without_claude(fakes, db, monkeypatch):  # noqa: F811
    client = TestClient(app)
    me = setup(client)
    items = by_name(week(client, me, [KEY]).json())
    store(client, me, items["rice"], "Target")
    # Stub mode (no API key): nothing is guessed. (The fakes fixture runs the pipeline for real.)
    monkeypatch.setattr(store_check, "pipeline_mode", lambda: "stub")
    assert hints(client, me) == {}
    checks = client.get(f"/api/devices/{me}/groceries/items/{items['rice']['id']}/stores").json()["checks"]
    assert {c["carries"] for c in checks} == {"unsure"}

    # Claude down: the list still works, with nothing to show and nothing saved.
    fake_claude(monkeypatch, fail=True)
    assert hints(client, me) == {}
    assert db.tables["store_availability"] == []
