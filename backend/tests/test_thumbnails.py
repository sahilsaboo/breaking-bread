from types import SimpleNamespace

import pytest

from app import favorites, thumbnails
from app.adapters import supabase, video
from tests.test_favorites import FakeSupabase


class FakeResponse:
    def __init__(self, content=b"\xff\xd8jpeg", content_type="image/jpeg", status=200):
        self.content = content
        self.headers = {"content-type": content_type}
        self.status_code = status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise thumbnails.httpx2.HTTPStatusError("bad", request=None, response=None)


@pytest.fixture
def fake_db(monkeypatch):
    fake = FakeSupabase()
    fake.tables["recipes"].append({"key": "tiktok:1", "title": "Bowl", "source_url": "https://www.tiktok.com/@a/video/1", "favorite_count": 0})
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SECRET_KEY", "sb_secret_test")
    monkeypatch.setattr(supabase, "request", fake.request)
    uploads = []
    monkeypatch.setattr(supabase, "upload", lambda bucket, path, data, ct: uploads.append((bucket, path, ct)) or f"https://example.supabase.co/storage/v1/object/public/{bucket}/{path}")
    return SimpleNamespace(db=fake, uploads=uploads)


def test_store_cover_saves_picture_and_url(monkeypatch, fake_db):
    monkeypatch.setattr(thumbnails.httpx2, "get", lambda *a, **k: FakeResponse())
    url = thumbnails.store_cover("tiktok:1", "https://cdn.example/cover.jpg")
    assert fake_db.uploads == [("thumbnails", "tiktok_1.jpg", "image/jpeg")]
    assert fake_db.db.tables["recipes"][0]["thumbnail_url"] == url
    assert favorites.popular()[0].thumbnail_url == url


def test_store_cover_skips_things_that_arent_pictures(monkeypatch, fake_db):
    monkeypatch.setattr(thumbnails.httpx2, "get", lambda *a, **k: FakeResponse(b"<html>", "text/html"))
    assert thumbnails.store_cover("tiktok:1", "https://cdn.example/cover") is None
    assert fake_db.uploads == []
    assert "thumbnail_url" not in fake_db.db.tables["recipes"][0]


def test_backfill_reads_the_cover_from_the_video(monkeypatch, fake_db):
    def is_null(r, params, original=fake_db.db._match):
        if params.get("thumbnail_url") == "is.null":
            return r.get("thumbnail_url") is None
        return original(r, params)

    monkeypatch.setattr(fake_db.db, "_match", is_null)
    monkeypatch.setattr(video, "fetch_metadata", lambda url: video.VideoInfo(url=url, title="", description="", uploader=None, duration=10, thumbnail="https://cdn.example/c.jpg"))
    monkeypatch.setattr(thumbnails.httpx2, "get", lambda *a, **k: FakeResponse())
    assert thumbnails.backfill() == 1
    assert thumbnails.backfill() == 0  # nothing left to do on the next restart


def test_lists_still_work_before_the_migration(monkeypatch, fake_db):
    real = fake_db.db.request

    def no_column(method, table, *, params=None, **kw):
        if "thumbnail_url" in (params or {}).get("select", ""):
            raise supabase.SupabaseError("400", 400, '{"message":"column recipes.thumbnail_url does not exist"}')
        return real(method, table, params=params, **kw)

    monkeypatch.setattr(supabase, "request", no_column)
    monkeypatch.setattr(favorites, "_thumbnail_column", True)
    (recipe,) = favorites.popular()
    assert recipe.thumbnail_url is None
    assert favorites._thumbnail_column is False
