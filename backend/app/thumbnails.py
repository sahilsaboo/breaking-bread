"""Recipe card pictures: each video's cover image, stored in Supabase Storage.

The cover link yt-dlp reports is signed and expires within hours, so a copy
is saved once (public bucket `thumbnails`, supabase/migrations/0003) and its
URL goes in recipes.thumbnail_url. Decision #14 was revised to allow this.

Best effort everywhere: a missing picture never fails a recipe. New videos get
theirs right after processing; recipes saved before this existed get theirs
from `backfill()` on startup (app/step_upgrade.py starts it).
"""

import logging
import re
import threading

import httpx2

from app.adapters import supabase, video

log = logging.getLogger(__name__)

BUCKET = "thumbnails"
MAX_BYTES = 2 * 1024 * 1024
_EXT = {"image/jpeg": "jpg", "image/webp": "webp", "image/png": "png"}


def _path(key: str, content_type: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", key) + "." + _EXT[content_type]


def store_cover(key: str, cover_url: str) -> str | None:
    """Download the cover, store it, and record its URL on the recipe. Returns the URL."""
    try:
        r = httpx2.get(cover_url, timeout=httpx2.Timeout(15.0), follow_redirects=True,
                       headers={"User-Agent": "Mozilla/5.0"})
        r.raise_for_status()
        content_type = r.headers.get("content-type", "").split(";")[0].strip().lower()
        if content_type not in _EXT or not r.content or len(r.content) > MAX_BYTES:
            log.warning("Cover for %s skipped: %s, %d bytes", key, content_type or "no type", len(r.content))
            return None
        url = supabase.upload(BUCKET, _path(key, content_type), r.content, content_type)
        supabase.request("PATCH", "recipes", params={"key": f"eq.{key}"}, json={"thumbnail_url": url},
                         prefer="return=minimal")
        log.info("Stored cover for %s", key)
        return url
    except (httpx2.HTTPError, supabase.SupabaseError) as e:
        log.warning("Cover for %s failed: %s", key, e)
        return None


def store_cover_in_background(key: str, cover_url: str | None) -> None:
    """After a new video is processed: don't make the user wait for the picture."""
    if not cover_url or not supabase.configured():
        return
    threading.Thread(target=store_cover, args=(key, cover_url), name="store-cover", daemon=True).start()


def backfill() -> int:
    """Covers for shared recipes that don't have one yet. Returns how many were stored."""
    try:
        rows = supabase.request(
            "GET", "recipes", params={"thumbnail_url": "is.null", "select": "key,source_url"}
        ) or []
    except supabase.SupabaseError as e:
        # Most likely migration 0003 hasn't been run yet (no thumbnail_url column).
        log.warning("Cover backfill skipped: %s", e)
        return 0
    done = 0
    for row in rows:
        try:
            info = video.fetch_metadata(row["source_url"])
        except video.VideoError as e:
            log.warning("Cover for %s: couldn't read the video: %s", row["key"], e)
            continue
        if info.thumbnail and store_cover(row["key"], info.thumbnail):
            done += 1
    return done
