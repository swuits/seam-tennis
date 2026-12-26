"""
Read the stadium's serve-speed display ("99 MPH") to count serves.

Big events put a radar readout on the back wall (and broadcasters often put one on screen).
It changes once per serve, faults included, so the number of new readings during a point is the
number of serves: one means the first serve went in, two means a second serve (or a double
fault). Seam uses this to get first-serve percentage, double faults and aces right on TV footage,
where serves are hard to see.

  locate()  OCR key frames, collect 2–3 digit numbers in the range of serve speeds, and keep the
            spot where such numbers keep appearing *and changing* (a clock or a seed would not).
  read()    crop that spot a few times a second and OCR it; a new reading = a serve.

Output: {"box": [x0, y0, x1, y1] (0..1), "unit": "mph" | "kmh", "events": [[t, speed], ...]}
where t is when the new speed first appeared (about a second after the serve was struck).
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from typing import Callable, Optional

import cv2
import numpy as np

from . import ocr
from .scoreboard import WORK_H, WORK_W, Glyph, GlyphModel, _normalise, font_glyphs, frames

UPSCALE = 4
MPH = (55, 135)  # fastest serves recorded ~ 163 mph men / 131 mph women; slow second serves ~ 60
KMH = (90, 220)
NUM_RE = re.compile(r"^(\d{2,3})")
UNIT_RE = re.compile(r"MPH|KM/?H|KMH", re.I)

Progress = Callable[[float], None]


def _numbers(texts: list[ocr.Text]) -> list[tuple[ocr.Text, int]]:
    out = []
    for t in texts:
        m = NUM_RE.match(t.text.replace(" ", ""))
        if m:
            v = int(m.group(1))
            if MPH[0] <= v <= KMH[1]:
                out.append((t, v))
    return out


def locate(path: str, max_frames: int = 600, exclude: Optional[tuple[float, float, float, float]] = None) -> Optional[dict]:
    """Find the speed display. `exclude` is a normalised box to ignore (the score bug)."""
    if not ocr.available():
        return None
    spots: dict[tuple[int, int], list[tuple[float, int, ocr.Text]]] = defaultdict(list)
    units: Counter = Counter()
    for i, (t, frame) in enumerate(frames(path, keyframes=True)):
        if i >= max_frames:
            break
        texts = ocr.recognize(frame)
        for tx in texts:
            if UNIT_RE.search(tx.text):
                units["kmh" if "K" in tx.text.upper() else "mph"] += 1
        for tx, v in _numbers(texts):
            if exclude and exclude[0] <= tx.cx <= exclude[2] and exclude[1] <= tx.cy <= exclude[3]:
                continue
            key = (round(tx.cx * 50), round(tx.cy * 50))  # 2 % grid cells
            spots[key].append((t, v, tx))
    best, score = None, 0.0
    for key, seen in spots.items():
        values = [v for _, v, _ in seen]
        distinct = len(set(values))
        changes = sum(1 for a, b in zip(values, values[1:]) if a != b)
        s = distinct + changes
        if len(seen) >= 4 and distinct >= 4 and s > score:
            best, score = key, s
    if best is None:
        return None
    texts = [tx for _, _, tx in spots[best]]
    w = max(t.w for t in texts)
    h = max(t.h for t in texts)
    cx = sorted(t.cx for t in texts)[len(texts) // 2]
    cy = sorted(t.cy for t in texts)[len(texts) // 2]
    # Generous margins: the main camera pans a little, and the board moves with it.
    box = (max(0.0, cx - 2.0 * w), max(0.0, cy - 2.2 * h), min(1.0, cx + 2.0 * w), min(1.0, cy + 2.2 * h))
    values = [v for _, v, _ in spots[best]]
    unit = units.most_common(1)[0][0] if units else ("kmh" if sorted(values)[len(values) // 2] > 135 else "mph")
    return {"box": list(box), "unit": unit}


def _ocr_value(texts: list[ocr.Text], unit: str) -> Optional[int]:
    lo, hi = MPH if unit == "mph" else KMH
    vals = [v for _, v in _numbers(texts) if lo <= v <= hi]
    if not vals:
        return None
    return max(vals, key=lambda v: (len(str(v)), v))


MIN_SERVE_GAP_SEC = 4.0  # two serves are never this close; closer "changes" are misreads


def changes(readings: list[tuple[float, Optional[int]]], confirm: int = 2, min_gap: float = MIN_SERVE_GAP_SEC) -> list[tuple[float, int, float]]:
    """New speeds from a series of readings (None = nothing readable, e.g. the camera cut away).

    Returns (first_seen, speed, previous_seen): the serve happened after `previous_seen` (the
    last time the old value was on screen) and before `first_seen`. When the camera was on the
    board the whole time those are a second or so apart; when the broadcast cut away (replays
    after a double fault, say) the gap tells the app the serve may belong to an earlier point.

    A value counts once it is read `confirm` times in a row, and it is a new serve when it
    differs from the last counted value. Gaps don't reset that, so cutting away and back to the
    same reading is not a serve (two serves at exactly the same speed are missed instead, which
    is rarer). Changes closer together than `min_gap` are one serve misread: the value read
    most often wins."""
    raw: list[tuple[float, int, float]] = []
    last: Optional[int] = None
    last_seen = readings[0][0] if readings else 0.0  # last time the counted value was on screen
    run_v: Optional[int] = None
    run_n = 0
    run_t = 0.0
    prev_seen = last_seen
    for t, v in readings:
        if v is None:
            run_v, run_n = None, 0
            continue
        if v == run_v:
            run_n += 1
        else:
            run_v, run_n, run_t = v, 1, t
            prev_seen = last_seen
        if v == last:
            last_seen = t
        if run_n == confirm and v != last:
            raw.append((round(run_t, 2), v, round(prev_seen, 2)))
            last = v
            last_seen = t
    events: list[tuple[float, int, float]] = []
    for t, v, p in raw:
        if events and t - events[-1][0] < min_gap:
            t0, _, p0 = events[-1]
            window = [x for tt, x in readings if x is not None and t0 <= tt < t0 + min_gap + 2]
            best = Counter(window).most_common(1)[0][0] if window else v
            events[-1] = (t0, best, p0)
        else:
            events.append((t, v, p))
    # Merging can leave two neighbours with the same value; that is one serve.
    out: list[tuple[float, int, float]] = []
    for e in events:
        if not out or e[1] != out[-1][1]:
            out.append(e)
    return out


def board_glyphs(big: np.ndarray) -> list[Glyph]:
    """The speed digits in an (upscaled) crop: the tallest white glyphs on the dark panel, in one
    left-to-right run. "MPH" and "SERVE SPEED" are smaller; the sponsor logo sits on the wall."""
    rgb = big.astype(np.int16)
    white = (rgb.min(axis=2) > 140).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(white, connectivity=8)
    cands = []
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        if h < 12 or w < 0.2 * h or w > 1.1 * h or area < 0.12 * w * h:
            continue
        pad = max(3, h // 4)
        y0, y1 = max(0, y - pad), min(big.shape[0], y + h + pad)
        x0, x1 = max(0, x - pad), min(big.shape[1], x + w + pad)
        ring = np.concatenate([rgb[y0:y1, x0 : x0 + 2].reshape(-1, 3), rgb[y0:y1, x1 - 2 : x1].reshape(-1, 3)])
        if float(np.median(ring.max(axis=1))) > 95:
            continue  # not on the dark panel
        cands.append((x, y, w, h, lab[y : y + h, x : x + w] == i))
    if not cands:
        return []
    hmax = max(c[3] for c in cands)
    tall = sorted((c for c in cands if c[3] >= 0.75 * hmax), key=lambda c: c[0])
    # Longest run of neighbours on one baseline.
    runs: list[list] = []
    for c in tall:
        if runs and abs((c[1] + c[3]) - (runs[-1][-1][1] + runs[-1][-1][3])) < 0.25 * hmax and c[0] - (runs[-1][-1][0] + runs[-1][-1][2]) < 0.7 * hmax:
            runs[-1].append(c)
        else:
            runs.append([c])
    run = max(runs, key=len)
    return [Glyph(x / UPSCALE, w / UPSCALE, h / UPSCALE, _normalise(m.astype(np.float32)), False) for x, y, w, h, m in run]


def _label(glyphs: list[Glyph], texts: list[ocr.Text], crop_w: float) -> None:
    for t in texts:
        m = NUM_RE.match(t.text.replace(" ", ""))
        if not m:
            continue
        digits = m.group(1)
        x0, x1 = t.x * crop_w, (t.x + t.w) * crop_w
        inside = [g for g in glyphs if x0 - 1 <= g.x + g.w / 2 <= x1 + 1]
        if len(inside) == len(digits) == len(glyphs):
            for g, c in zip(inside, digits):
                g.label = c


def read(path: str, spot: dict, fps: float = 4.0, on_progress: Optional[Progress] = None, duration: float = 0.0, start: float = 0.0, end: Optional[float] = None, keep_raw: bool = False) -> dict:
    x0, y0, x1, y1 = spot["box"]
    crop = (int(x0 * WORK_W), int(y0 * WORK_H), max(8, int((x1 - x0) * WORK_W)), max(8, int((y1 - y0) * WORK_H)))
    per_frame: list[tuple[float, list[Glyph], Optional[int]]] = []
    for t, img in frames(path, fps=fps, crop=crop, start=start, end=end):
        big = cv2.resize(img, None, fx=UPSCALE, fy=UPSCALE, interpolation=cv2.INTER_CUBIC)
        texts = ocr.recognize(big)
        glyphs = board_glyphs(big)
        if not 2 <= len(glyphs) <= 3:
            glyphs = []
        _label(glyphs, texts, crop[2])
        per_frame.append((t, glyphs, _ocr_value(texts, spot["unit"])))
        if on_progress and duration:
            on_progress(min(1.0, t / duration))
    model = GlyphModel(reject=0.35).fit([g for _, gs, _ in per_frame for g in gs], prior=font_glyphs("0123456789"))
    lo, hi = MPH if spot["unit"] == "mph" else KMH
    readings: list[tuple[float, Optional[int]]] = []
    for t, gs, read_value in per_frame:
        # Vision's own reading wins when it has one; the glyph model fills the frames it drops.
        if read_value is not None:
            readings.append((t, read_value))
            continue
        text = "".join(model.predict(gs))
        v = int(text) if gs and text.isdigit() else None
        readings.append((t, v if v is not None and lo <= v <= hi else None))
    return {
        "box": spot["box"],
        "unit": spot["unit"],
        "events": [[t, v, p] for t, v, p in changes(readings)],
        "readings": len(readings),
        "readable": sum(v is not None for _, v in readings),
        "digitClasses": sorted(model.classes),
        **({"raw": [[round(t, 2), v] for t, v in readings]} if keep_raw else {}),
    }


def read_speedboard(path: str, exclude: Optional[tuple[float, float, float, float]] = None, on_progress: Optional[Progress] = None, duration: float = 0.0) -> Optional[dict]:
    spot = locate(path, exclude=exclude)
    if spot is None:
        return None
    return read(path, spot, on_progress=on_progress, duration=duration)
