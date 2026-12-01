"""Recipe card pictures: a late frame of the finished dish, stored in Supabase Storage.

Covers turned out to be the creator's face as often as the food, so the
picture now comes from the video itself: four frames from the last third
(app/adapters/frames.py), and one small Claude vision call picks the clearest
shot of the finished dish. If there's no video track or no frame shows the
dish, the platform cover is used instead. Decision #14 records this.

Stored once in the public bucket `thumbnails` (supabase/migrations/0003) as
`<key>-frame.jpg` or `<key>-cover.<ext>`; the name says where it came from, so
the startup backfill knows which recipes still need a frame. Best effort
everywhere: a missing picture never fails a recipe.
"""

import logging
import re
import tempfile
import threading
from pathlib import Path

import httpx2
from pydantic import BaseModel, Field

from app.adapters import claude, frames, supabase, video

log = logging.getLogger(__name__)

BUCKET = "thumbnails"
# Bump when frame grabbing changes, so recipes that fell back to the cover are
# tried again. 2: the download includes the video track (before, TikTok's
# audio-only mp3 left nothing to take frames from).
FRAME_ATTEMPT = 2
MAX_BYTES = 2 * 1024 * 1024
_EXT = {"image/jpeg": "jpg", "image/webp": "webp", "image/png": "png"}


def _name(key: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", key)


def _save(key: str, data: bytes, content_type: str, kind: str) -> str:
    # A cover is named for the frame attempt it fell back from (see FRAME_ATTEMPT).
    suffix = f"cover-v{FRAME_ATTEMPT}" if kind == "cover" else kind
    url = supabase.upload(BUCKET, f"{_name(key)}-{suffix}.{_EXT[content_type]}", data, content_type)
    supabase.request("PATCH", "recipes", params={"key": f"eq.{key}"}, json={"thumbnail_url": url}, prefer="return=minimal")
    log.info("Stored %s picture for %s", kind, key)
    return url


# --- Picking the dish frame ----------------------------------------------------


class DishPick(BaseModel):
    image: int | None = Field(
        description="Number of the image that best shows the finished dish, or null if none clearly shows it"
    )


PICK_SYSTEM = """You choose a thumbnail for a recipe card. The images are frames from the end of a
cooking video. Pick the one that best shows the finished dish: the food fills much of the frame,
it's in focus, and it isn't covered by a person, hands, or big text. A plated or served dish beats
food still in the pan. Answer null if none of them clearly shows food."""


def pick_dish(jpegs: list[bytes], title: str = "") -> bytes | None:
    if not jpegs:
        return None
    try:
        pick = claude.ask(
            system=PICK_SYSTEM,
            prompt=f"The recipe is: {title}" if title else "Which image shows the finished dish?",
            output=DishPick,
            effort="low",
            max_tokens=1000,
            images=jpegs,
        )
    except claude.ClaudeError as e:
        log.warning("Dish frame pick failed: %s", e)
        return None
    if pick.image is None or not 1 <= pick.image <= len(jpegs):
        return None
    return jpegs[pick.image - 1]


# --- Storing ----------------------------------------------------------------------


def store_cover(key: str, cover_url: str) -> str | None:
    """Fallback: download the platform cover and store it."""
    try:
        r = httpx2.get(cover_url, timeout=httpx2.Timeout(15.0), follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"})
        r.raise_for_status()
        content_type = r.headers.get("content-type", "").split(";")[0].strip().lower()
        if content_type not in _EXT or not r.content or len(r.content) > MAX_BYTES:
            log.warning("Cover for %s skipped: %s, %d bytes", key, content_type or "no type", len(r.content))
            return None
        return _save(key, r.content, content_type, "cover")
    except (httpx2.HTTPError, supabase.SupabaseError) as e:
        log.warning("Cover for %s failed: %s", key, e)
        return None


def store_picture(key: str, jpegs: list[bytes], cover_url: str | None, title: str = "") -> str | None:
    """The dish frame if one is clear, else the cover."""
    dish = pick_dish(jpegs, title)
    if dish is not None:
        try:
            return _save(key, dish, "image/jpeg", "frame")
        except supabase.SupabaseError as e:
            log.warning("Frame for %s failed: %s", key, e)
    return store_cover(key, cover_url) if cover_url else None


def store_picture_in_background(key: str, jpegs: list[bytes], cover_url: str | None, title: str = "") -> None:
    """After a new video is processed: don't make the user wait for the picture."""
    if not supabase.configured() or not (jpegs or cover_url):
        return
    threading.Thread(target=store_picture, args=(key, jpegs, cover_url, title), name="store-picture", daemon=True).start()


# --- Backfill ----------------------------------------------------------------------


def needs_picture(thumbnail_url: str | None) -> bool:
    """No picture, one from before frames (<key>.jpg), or a cover from an older
    frame attempt. A recipe whose frames didn't show the dish keeps its
    -cover-v<FRAME_ATTEMPT> picture and isn't retried."""
    if not thumbnail_url:
        return True
    name = thumbnail_url.rsplit("/", 1)[-1]
    return not (re.search(r"-frame\.\w+$", name) or re.search(rf"-cover-v{FRAME_ATTEMPT}\.\w+$", name))


def _frames_for(url: str) -> list[bytes]:
    from app.pipeline.extract import _heavy_work  # one big download at a time; lazy to avoid a cycle

    with _heavy_work, tempfile.TemporaryDirectory(prefix="bb-frames-") as tmp:
        return frames.late_frames(video.download(url, Path(tmp)))


def backfill() -> int:
    """Pictures for shared recipes that need one. Returns how many were stored."""
    try:
        rows = supabase.request("GET", "recipes", params={"select": "key,title,source_url,thumbnail_url"}) or []
    except supabase.SupabaseError as e:
        log.warning("Picture backfill skipped: %s", e)
        return 0
    done = 0
    for row in rows:
        if not needs_picture(row.get("thumbnail_url")):
            continue
        try:
            jpegs = _frames_for(row["source_url"])
        except video.VideoError as e:
            log.warning("Picture for %s: couldn't download the video: %s", row["key"], e)
            jpegs = []
        # Without a dish frame: re-save the cover we already have under its -cover
        # name (so it isn't retried every restart), or fetch the cover if there's none.
        cover = row.get("thumbnail_url")
        if not cover:
            try:
                cover = video.fetch_metadata(row["source_url"]).thumbnail
            except video.VideoError:
                pass
        if store_picture(row["key"], jpegs, cover, row.get("title", "")):
            done += 1
    return done
