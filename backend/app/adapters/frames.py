"""Still frames from a downloaded video, as JPEG bytes, with PyAV.

PyAV is already installed for transcription, so no ffmpeg binary or Pillow is
needed on the free host. Used for recipe card pictures (app/thumbnails.py):
the finished dish is usually shown near the end of a cooking video.
"""

import logging
from fractions import Fraction
from pathlib import Path

import av

log = logging.getLogger(__name__)

# Where in the video to look, as a share of its length. The very end is often
# an end card or the creator talking, so stop a little short.
LATE_POSITIONS = (0.70, 0.80, 0.90, 0.97)
WIDTH = 480


def _jpeg(frame: av.VideoFrame) -> bytes:
    height = max(2, round(frame.height * WIDTH / frame.width / 2) * 2)  # mjpeg wants even sizes
    small = frame.reformat(width=WIDTH, height=height, format="yuvj420p")
    codec = av.CodecContext.create("mjpeg", "w")
    codec.width, codec.height = small.width, small.height
    codec.pix_fmt = "yuvj420p"
    codec.time_base = Fraction(1, 25)
    codec.bit_rate = 2_000_000
    packets = codec.encode(small) + codec.encode(None)
    return b"".join(bytes(p) for p in packets)


def late_frames(path: Path, positions: tuple[float, ...] = LATE_POSITIONS) -> list[bytes]:
    """One JPEG per position (fewer if the file has no video track or can't be read)."""
    out: list[bytes] = []
    try:
        with av.open(str(path)) as container:
            if not container.streams.video:
                log.info("No video track in %s, so no frames", path.name)
                return []  # audio-only download (e.g. some Instagram reels)
            stream = container.streams.video[0]
            duration = (
                float(stream.duration * stream.time_base)
                if stream.duration
                else (container.duration or 0) / av.time_base
            )
            if duration <= 0:
                return []
            for share in positions:
                target = duration * share
                container.seek(int(target / stream.time_base), stream=stream, backward=True)
                for frame in container.decode(stream):
                    if frame.time is not None and frame.time >= target - 0.05:
                        out.append(_jpeg(frame))
                        break
    except (av.error.FFmpegError, OSError, ValueError) as e:
        log.warning("Couldn't read frames from %s: %s", path.name, e)
    return out
