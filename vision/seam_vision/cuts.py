"""
Find hard cuts in a video: places where the picture jumps from one moment to another.

Apps such as SwingVision export matches with the dead time removed, so the video jumps from the
end of one point (or a fault) straight to the next serve. A recording straight off a phone has
no cuts. The app uses the cuts as point boundaries when there are many of them (an edited export),
because sound-based rally detection relies on the quiet between points, and an export has none.

A cut is a frame whose difference from the previous one is far above the local norm. Players
moving or the camera shaking change a few pixels; a cut changes the whole scene at once.
"""
from __future__ import annotations

import shutil
import subprocess
from typing import Optional

import numpy as np

W, H = 240, 96  # tiny grey frames are plenty to see a jump
PIXEL_DELTA = 25  # grey levels a pixel must change by to count
SPIKE_SHARE = 0.004  # a cut changes at least this share of pixels above the local median
SPIKE_RATIO = 4.0  # ...and at least this many times the local median


def frame_diffs(path: str) -> tuple[np.ndarray, float]:
    """Changed-pixel counts between consecutive frames, and the frame rate."""
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg is None:
        return np.zeros(0), 0.0
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", path],
        capture_output=True,
        text=True,
        check=False,
    )
    try:
        num, den = probe.stdout.strip().split("/")
        fps = float(num) / float(den)
    except ValueError:
        fps = 30.0
    proc = subprocess.Popen(
        [ffmpeg, "-loglevel", "error", "-i", path, "-an", "-vf", f"scale={W}:{H},format=gray", "-f", "rawvideo", "-"],
        stdout=subprocess.PIPE,
    )
    assert proc.stdout is not None
    prev: Optional[np.ndarray] = None
    out: list[int] = []
    try:
        while True:
            buf = proc.stdout.read(W * H)
            if len(buf) < W * H:
                break
            x = np.frombuffer(buf, np.uint8).reshape(H, W).astype(np.int16)
            out.append(0 if prev is None else int((np.abs(x - prev) > PIXEL_DELTA).sum()))
            prev = x
    finally:
        proc.stdout.close()
        proc.wait()
    return np.array(out), fps


def find_cuts(diffs: np.ndarray, fps: float, half_window: int = 8, min_gap_sec: float = 0.4) -> list[float]:
    """Times (s) of frames that change far more than their neighbours."""
    if diffs.size == 0 or fps <= 0:
        return []
    jump = SPIKE_SHARE * W * H
    cuts: list[float] = []
    for i in range(1, diffs.size):
        lo, hi = max(0, i - half_window), min(diffs.size, i + half_window + 1)
        local = np.median(diffs[lo:hi])
        if diffs[i] > local + jump and diffs[i] > SPIKE_RATIO * max(local, 1.0) and diffs[i] == diffs[max(0, i - 10) : i + 11].max():
            t = i / fps
            if not cuts or t - cuts[-1] >= min_gap_sec:
                cuts.append(round(t, 3))
    return cuts


def detect_cuts(path: str) -> list[float]:
    diffs, fps = frame_diffs(path)
    return find_cuts(diffs, fps)
