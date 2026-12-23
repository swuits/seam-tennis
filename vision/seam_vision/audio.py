"""
Ball-strike detection from audio — a faithful port of src/domain/detection/hits.ts so the
vision worker and the app agree on what a "hit" is.
"""
from __future__ import annotations

import shutil
import subprocess

import numpy as np

SAMPLE_RATE = 16000


def load_audio(path: str, sample_rate: int = SAMPLE_RATE) -> np.ndarray:
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg is None:
        return np.zeros(0, dtype=np.float32)
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(sample_rate), "-f", "f32le", "pipe:1"],
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        return np.zeros(0, dtype=np.float32)
    return np.frombuffer(proc.stdout, dtype=np.float32).copy()


def envelope(samples: np.ndarray, sample_rate: int, hop_sec: float = 0.01) -> tuple[np.ndarray, float]:
    hop = max(1, round(sample_rate * hop_sec))
    if samples.size < 2:
        return np.zeros(0, dtype=np.float32), hop / sample_rate
    diff = np.abs(np.diff(samples, prepend=samples[0]))
    frames = diff.size // hop
    env = diff[: frames * hop].reshape(frames, hop).max(axis=1)
    return env.astype(np.float32), hop / sample_rate


def detect_hits(env: np.ndarray, hop_sec: float, k: float = 6, min_ratio: float = 4, min_gap_sec: float = 0.25, floor: float = 0.01, background_sec: float = 2) -> list[float]:
    if env.size == 0:
        return []
    block = max(1, round(1 / hop_sec))
    meds, mads = [], []
    for s in range(0, env.size, block):
        b = env[s : s + block]
        m = float(np.median(b))
        meds.append(m)
        mads.append(float(np.median(np.abs(b - m))))
    radius = max(1, round(background_sec))
    min_gap = max(1, round(min_gap_sec / hop_sec))
    hits: list[float] = []
    last_frame, last_val = -10**9, 0.0
    for f in range(env.size):
        v = float(env[f])
        b = f // block
        lo, hi = max(0, b - radius), b + radius + 1
        med = float(np.median(meds[lo:hi]))
        mad = float(np.median(mads[lo:hi]))
        thr = max(floor, med + k * mad, med * min_ratio)
        if v < thr:
            continue
        if not ((f == 0 or v >= env[f - 1]) and (f == env.size - 1 or v >= env[f + 1])):
            continue
        if f - last_frame < min_gap:
            if v > last_val:
                hits[-1] = f * hop_sec
                last_frame, last_val = f, v
            continue
        hits.append(f * hop_sec)
        last_frame, last_val = f, v
    return hits


def audio_hits(path: str) -> list[float]:
    env, hop = envelope(load_audio(path), SAMPLE_RATE)
    return detect_hits(env, hop)
