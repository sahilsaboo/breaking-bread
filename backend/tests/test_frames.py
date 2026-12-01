import av
import numpy as np

from app.adapters.frames import late_frames


def make_clip(path, seconds=4, fps=25):
    with av.open(str(path), "w") as c:
        s = c.add_stream("mpeg4", rate=fps)
        s.width, s.height, s.pix_fmt = 320, 240, "yuv420p"
        for i in range(seconds * fps):
            img = np.full((240, 320, 3), i % 255, dtype=np.uint8)
            for pkt in s.encode(av.VideoFrame.from_ndarray(img, format="rgb24")):
                c.mux(pkt)
        for pkt in s.encode():
            c.mux(pkt)


def test_late_frames_are_jpegs(tmp_path):
    clip = tmp_path / "clip.mp4"
    make_clip(clip)
    frames = late_frames(clip)
    assert len(frames) == 4
    assert all(f.startswith(b"\xff\xd8") for f in frames)


def test_unreadable_files_give_no_frames(tmp_path):
    junk = tmp_path / "junk.mp4"
    junk.write_bytes(b"not a video")
    assert late_frames(junk) == []
    assert late_frames(tmp_path / "missing.mp4") == []
