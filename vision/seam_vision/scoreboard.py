"""
Read a broadcast's on-screen scoreboard ("score bug") through a whole match.

TV coverage shows the score in a box with one row per player: seed, name, the games of each
set, the points of the current game, and an icon next to whoever is serving. Reading that box
once a second gives the app a near-perfect record of who won every point, which it decodes
against the rules of tennis (src/domain/scoreboard.ts).

  1. locate()  find the box: two left-aligned rows of capitalised names, stacked, in the same
               place on many frames (key frames only, so this is quick).
  2. read()    once a second, crop the box and pull out each row's glyphs (digits, "AD") and
               the serve icon. Apple Vision reads the box too; whenever its reading of a token
               lines up one-to-one with our glyphs, those glyphs become labelled examples.
  3. classify  every glyph is then named by its nearest labelled examples (k-NN). The
               broadcast uses one font, so this is far steadier than reading each frame cold,
               which drops lone digits.

Output (all times in seconds of this video):
  {"names": [top, bottom], "box": [x0, y0, x1, y1] (0..1),
   "samples": [[t, [top tokens], [bottom tokens], serving], ...]}
`serving` is 0 (top), 1 (bottom) or None. Tokens are strings such as "6", "15", "AD", with "?"
for a glyph that could not be named. Frames without the box are left out.
"""
from __future__ import annotations

import re
import shutil
import subprocess
from collections import Counter
from dataclasses import dataclass, field
from typing import Callable, Iterator, Optional

import cv2
import numpy as np

from . import ocr

WORK_W, WORK_H = 1280, 720
UPSCALE = 3
GLYPH = 16  # glyphs are normalised to GLYPH x GLYPH
NAME_RE = re.compile(r"[A-Z][A-Z'\-\.]{2,}")
TOKEN_CHARS = re.compile(r"[0-9]|AD|A|D")

Progress = Callable[[float], None]


# ── frame sampling ───────────────────────────────────────────────────────────


def _ffmpeg() -> str:
    path = shutil.which("ffmpeg")
    if path is None:
        raise RuntimeError("ffmpeg is required to read the scoreboard")
    return path


def frames(path: str, fps: Optional[float] = None, keyframes: bool = False, crop: Optional[tuple[int, int, int, int]] = None, start: float = 0.0, end: Optional[float] = None) -> Iterator[tuple[float, np.ndarray]]:
    """Frames scaled to 1280x720 (then optionally cropped to x, y, w, h), with their times.

    `keyframes` decodes key frames only (fast, used to find the box); otherwise `fps` frames a
    second are produced. Times come from ffmpeg's showinfo so they are exact either way.
    """
    vf = [f"scale={WORK_W}:{WORK_H}"]
    if fps and not keyframes:
        vf.insert(0, f"fps={fps}")
    w, h = WORK_W, WORK_H
    if crop:
        x, y, w, h = crop
        vf.append(f"crop={w}:{h}:{x}:{y}")
    vf.append("showinfo")
    cmd = [_ffmpeg(), "-hide_banner", "-loglevel", "info", "-nostats"]
    if keyframes:
        cmd += ["-skip_frame", "nokey"]
    if start:
        cmd += ["-ss", str(start)]
    if end is not None:
        cmd += ["-to", str(end)]
    cmd += ["-copyts", "-i", path, "-an", "-vf", ",".join(vf), "-vsync", "0", "-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:1"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    size = w * h * 3
    times: list[float] = []

    def read_times() -> None:
        assert proc.stderr is not None
        for line in iter(proc.stderr.readline, b""):
            m = re.search(rb"pts_time:([0-9.]+)", line)
            if m:
                times.append(float(m.group(1)))

    import threading

    reader = threading.Thread(target=read_times, daemon=True)
    reader.start()
    assert proc.stdout is not None
    n = 0
    try:
        while True:
            buf = proc.stdout.read(size)
            if len(buf) < size:
                break
            # showinfo prints a frame's line before the frame is written; wait briefly if not.
            for _ in range(200):
                if len(times) > n:
                    break
                threading.Event().wait(0.005)
            t = times[n] if len(times) > n else (n / fps if fps else float(n))
            n += 1
            yield t, np.frombuffer(buf, dtype=np.uint8).reshape(h, w, 3)
    finally:
        proc.stdout.close()
        proc.kill()
        proc.wait()


# ── locating the box ─────────────────────────────────────────────────────────


@dataclass
class Layout:
    """Where the score box is, in 1280x720 working pixels."""

    x0: int
    y0: int
    x1: int
    y1: int
    split: int  # y (within the crop) dividing the top row from the bottom row
    names: tuple[str, str]
    name_right: tuple[int, int] = (0, 0)  # x (within the crop) where each row's name text ends

    @property
    def crop(self) -> tuple[int, int, int, int]:
        return self.x0, self.y0, self.x1 - self.x0, self.y1 - self.y0


def player_name(text: str) -> Optional[str]:
    """'1 SABALENKA' → 'SABALENKA', '8 ANISIMOVA USA' → 'ANISIMOVA' (the longest capitalised word)."""
    words = NAME_RE.findall(text.upper())
    words = [w for w in words if len(w) >= 4]
    return max(words, key=len) if words else None


NAME_WORD = re.compile(r"^(\d{1,2}|[A-Z][A-Za-z'\-\.]*)$")


def looks_like_name(text: str) -> bool:
    """A scoreboard row's name text: 'SABALENKA', '8 ANISIMOVA USA', 'Firstname Lastname' (TV
    graphics and apps such as SwingVision). Up to four words, each a seed number or capitalised."""
    words = text.split()
    return 1 <= len(words) <= 4 and all(NAME_WORD.match(w) for w in words) and player_name(text) is not None


def _row_pairs(texts: list[ocr.Text]) -> list[tuple[ocr.Text, ocr.Text, str, str]]:
    named = [(t, player_name(t.text)) for t in texts]
    named = [(t, n) for t, n in named if n and looks_like_name(t.text)]
    out = []
    for a, na in named:
        for b, nb in named:
            if a is b or na == nb:
                continue
            dy = b.cy - a.cy
            if abs(a.x - b.x) < 0.012 and 0.6 * a.h < dy < 2.6 * a.h and 0.6 < a.h / max(b.h, 1e-6) < 1.6:
                out.append((a, b, na, nb))
    return out


def _bug_right_edge(frame: np.ndarray, x0: int, ys: list[int]) -> int:
    """Rightmost x along the rows' centre lines that is still part of the (dark blue or white) box."""
    best = x0
    for y in ys:
        line = frame[y, x0:].astype(int)
        b, g, r = line[:, 0], line[:, 1], line[:, 2]
        boxy = ((b > r + 10) & (b > g) & (b < 200)) | ((r > 190) & (g > 190) & (b > 190))
        gap = 0
        right = 0
        for i, v in enumerate(boxy):
            if v:
                right = i
                gap = 0
            else:
                gap += 1
                if gap > 30:
                    break
        best = max(best, x0 + right)
    return best


def locate(path: str, max_frames: int = 400) -> Optional[Layout]:
    """Find the score box from key frames. None if the video has no recognisable scoreboard."""
    if not ocr.available():
        return None
    votes: Counter = Counter()
    seen: dict[tuple, list] = {}
    for i, (_t, frame) in enumerate(frames(path, keyframes=True)):
        if i >= max_frames:
            break
        texts = ocr.recognize(frame)
        for a, b, na, nb in _row_pairs(texts):
            key = (round(a.x * 100), round(a.cy * 100), round(b.cy * 100), na, nb)
            votes[key] += 1
            seen.setdefault(key, []).append((frame.copy() if len(seen.get(key, [])) < 12 else None, a, b))
        if votes and votes.most_common(1)[0][1] >= 25:
            break
    if not votes:
        return None
    key, count = votes.most_common(1)[0]
    if count < 3:
        return None
    entries = seen[key]
    tops = [e[1] for e in entries]
    bots = [e[2] for e in entries]
    y_top = min(t.y for t in tops)
    y_bot = max(t.y + t.h for t in bots)
    pad = (y_bot - y_top) * 0.18
    x0 = max(0, int((min(t.x for t in tops + bots) - 0.012) * WORK_W))
    y0 = max(0, int((y_top - pad) * WORK_H))
    y1 = min(WORK_H, int((y_bot + pad) * WORK_H))
    ys = [int(np.mean([t.cy for t in tops]) * WORK_H), int(np.mean([t.cy for t in bots]) * WORK_H)]
    right = max(_bug_right_edge(f, x0, ys) for f, _, _ in entries if f is not None)
    # Boxes that aren't navy or white (an app's translucent grey, say) defeat the colour test:
    # also extend to the furthest score text read on the two rows.
    band = (y_top - pad / WORK_H * 0, y_bot)
    for f, _, _ in entries:
        if f is None:
            continue
        for tx in ocr.recognize(f):
            if band[0] - 0.01 <= tx.cy <= band[1] + 0.01 and tx.x * WORK_W > x0 and ocr_chars(tx.text) and not player_name(tx.text):
                right = max(right, int((tx.x + tx.w) * WORK_W) + 4)
    width = right - x0
    x1 = min(WORK_W, int(right + 0.25 * width))  # room for a points box that comes and goes
    split = int((np.mean([t.y + t.h for t in tops]) + np.mean([t.y for t in bots])) / 2 * WORK_H) - y0
    name_right = (
        int(np.percentile([(t.x + t.w) for t in tops], 90) * WORK_W) - x0,
        int(np.percentile([(t.x + t.w) for t in bots], 90) * WORK_W) - x0,
    )
    return Layout(x0, y0, x1, y1, split, (key[3], key[4]), name_right)


# ── glyphs ───────────────────────────────────────────────────────────────────


@dataclass
class Glyph:
    x: float  # left, in crop pixels (working scale)
    w: float
    h: float
    vec: np.ndarray  # GLYPH*GLYPH float32, unit length
    boxed: bool  # dark ink inside a white points box
    label: Optional[str] = None


@dataclass
class Row:
    glyphs: list[Glyph] = field(default_factory=list)
    icon: bool = False


def _white_boxes(row: np.ndarray) -> list[tuple[int, int, int, int]]:
    """White rectangles (the points box) in a row image: (x0, y0, x1, y1)."""
    h, w = row.shape[:2]
    white = (row.min(axis=2) > 175).astype(np.uint8)
    n, _lab, stats, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(white, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)))
    boxes = []
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if bh >= 0.45 * h and bw >= 0.5 * bh and area >= 0.45 * bw * bh:
            boxes.append((x, y, x + bw, y + bh))
    return boxes


def _normalise(mask: np.ndarray) -> np.ndarray:
    h, w = mask.shape
    side = max(h, w)
    sq = np.zeros((side, side), np.float32)
    sq[(side - h) // 2 : (side - h) // 2 + h, (side - w) // 2 : (side - w) // 2 + w] = mask
    v = cv2.resize(sq, (GLYPH, GLYPH), interpolation=cv2.INTER_AREA).ravel()
    n = np.linalg.norm(v)
    return v / n if n else v


def _on_navy(rgb: np.ndarray, x: int, y: int, w: int, h: int) -> bool:
    """True when the pixels either side of a glyph are the score box's dark background."""
    pad = max(3, h // 5)
    y0, y1 = max(0, y - pad), min(rgb.shape[0], y + h + pad)
    x0, x1 = max(0, x - pad), min(rgb.shape[1], x + w + pad)
    ring = np.concatenate([rgb[y0:y1, x0 : x0 + 2].reshape(-1, 3), rgb[y0:y1, x1 - 2 : x1].reshape(-1, 3)])
    b, g, r = (float(np.median(ring[:, c])) for c in range(3))
    # Dark navy (TV) or dark neutral grey (apps); not the court or a crowd behind the graphic.
    return max(b, g, r) < 150 and b >= r - 15


def row_glyphs(row: np.ndarray, x_from: int) -> Row:
    """Glyphs right of `x_from` in one row of the box (row is upscaled by UPSCALE)."""
    h, w = row.shape[:2]
    out = Row()
    rgb = row.astype(np.int16)
    b, g, r = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    bright = ((r + g) // 2 > 150) & (np.abs(r - g) < 90)  # white or yellow ink on the navy box
    ink = bright.copy()
    boxed_mask = np.zeros((h, w), bool)
    for x0, y0, x1, y1 in _white_boxes(row):
        m = max(2, (y1 - y0) // 12)
        ink[y0:y1, x0:x1] = False
        inner = rgb[y0 + m : y1 - m, x0 + m : x1 - m]
        dark = inner.max(axis=2) < 140
        ink[y0 + m : y1 - m, x0 + m : x1 - m] = dark
        boxed_mask[y0:y1, x0:x1] = True
    ink[:, : x_from * UPSCALE] = False
    n, lab, stats, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if bh < 0.3 * h or bh > 0.95 * h or bw < 0.2 * bh or area < 0.08 * bw * bh:
            continue
        comp = lab[y : y + bh, x : x + bw] == i
        colour = row[y : y + bh, x : x + bw][comp].mean(axis=0)  # BGR
        is_yellow = colour[2] > 150 and colour[1] > 110 and colour[0] < colour[1] - 40
        if bw > 1.5 * bh and is_yellow:
            out.icon = True
            continue
        if bw > 1.3 * bh:
            continue
        boxed = bool(boxed_mask[y + bh // 2, x + bw // 2])
        if not boxed and not _on_navy(rgb, x, y, bw, bh):
            continue  # something behind the graphic (court lines, a player), not the score
        out.glyphs.append(Glyph(x / UPSCALE, bw / UPSCALE, bh / UPSCALE, _normalise(comp.astype(np.float32)), boxed))
    out.glyphs.sort(key=lambda gl: gl.x)
    return out


def group_tokens(glyphs: list[Glyph], labels: list[str]) -> list[str]:
    """Join glyph labels into tokens: neighbours closer than ~half a glyph height are one token."""
    tokens: list[str] = []
    prev: Optional[Glyph] = None
    for gl, lab in zip(glyphs, labels):
        if prev is not None and gl.boxed == prev.boxed and gl.x - (prev.x + prev.w) < 0.45 * max(gl.h, prev.h):
            tokens[-1] += lab
        else:
            tokens.append(lab)
        prev = gl
    return tokens


def ocr_chars(text: str) -> list[str]:
    """The score characters in a Vision reading: '→30' → ['3', '0'], 'AD' → ['A', 'D']."""
    return list("".join(TOKEN_CHARS.findall(text.upper().replace("O", "0"))))


def label_from_ocr(glyphs: list[Glyph], texts: list[ocr.Text], ry0: float, ry1: float, crop_w: float) -> None:
    """Give glyphs labels where a Vision token covers exactly as many glyphs as it has characters.

    Texts are kept when their centre lies in the row's band [ry0, ry1] (normalised crop y);
    glyph x is in crop pixels, so text boxes are scaled by the crop width `crop_w`.
    """
    for t in texts:
        if not (ry0 <= t.cy <= ry1):
            continue
        if player_name(t.text):
            # The name and the score read as one line ("Jane Player • 6 1 0 3"): the score is
            # what follows the last word of the name; it labels the row's glyphs if the count fits.
            tail = re.split(r"[A-Za-z][A-Za-z'\-\.]+", t.text)[-1]
            chars = ocr_chars(tail)
            if chars and len(chars) == len(glyphs):
                for gl, c in zip(glyphs, chars):
                    gl.label = c
            continue
        chars = ocr_chars(t.text)
        if not chars:
            continue
        x0, x1 = t.x * crop_w, (t.x + t.w) * crop_w
        inside = [gl for gl in glyphs if gl.x + gl.w / 2 >= x0 - 1 and gl.x + gl.w / 2 <= x1 + 1]
        if inside and len(inside) == len(chars):
            for gl, c in zip(inside, chars):
                gl.label = c


FONT_CANDIDATES = (
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    "/System/Library/Fonts/Helvetica.ttc",
    "/System/Library/Fonts/SFNS.ttf",
    "/Library/Fonts/Arial Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
)


def font_glyphs(chars: str = "0123456789AD") -> list[Glyph]:
    """Glyphs rendered from a bold system font: a fallback for characters the broadcast never
    labelled itself (a digit that never appeared in a token Vision read cleanly)."""
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError:  # pragma: no cover
        return []
    out: list[Glyph] = []
    for path in FONT_CANDIDATES:
        try:
            font = ImageFont.truetype(path, 72)
        except OSError:
            continue
        for ch in chars:
            for stroke in (0, 2):
                img = Image.new("L", (120, 120), 0)
                ImageDraw.Draw(img).text((20, 10), ch, fill=255, font=font, stroke_width=stroke, stroke_fill=255)
                a = np.array(img) > 127
                ys, xs = np.nonzero(a)
                if len(xs) == 0:
                    continue
                m = a[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].astype(np.float32)
                out.append(Glyph(0, m.shape[1], m.shape[0], _normalise(m), False, ch))
    return out


class GlyphModel:
    """k-nearest-neighbour glyph classifier built from the labelled examples."""

    def __init__(self, k: int = 5, max_per_class: int = 400, reject: float = 0.55) -> None:
        self.k = k
        self.max_per_class = max_per_class
        self.reject = reject
        self.vecs = np.zeros((0, GLYPH * GLYPH), np.float32)
        self.labels: list[str] = []

    def fit(self, glyphs: list[Glyph], prior: Optional[list[Glyph]] = None, min_real: int = 8) -> "GlyphModel":
        """Learn from labelled glyphs. `prior` glyphs (e.g. `font_glyphs()`) are used only for
        characters with fewer than `min_real` real examples."""
        by: dict[str, list[np.ndarray]] = {}
        for gl in glyphs:
            if gl.label is None:
                continue
            key = f"{gl.label}{'#' if gl.boxed else ''}"
            bucket = by.setdefault(key, [])
            if len(bucket) < self.max_per_class:
                bucket.append(gl.vec)
        if prior:
            real = Counter(k.rstrip("#") for k, vs in by.items() for _ in vs)
            for gl in prior:
                if gl.label and real[gl.label] < min_real:
                    by.setdefault(f"{gl.label}*", []).append(gl.vec)
        vecs, labels = [], []
        for key, vs in by.items():
            # Drop examples that disagree with their own class (a misread token), keep the core.
            arr = np.stack(vs)
            centre = arr.mean(axis=0)
            sims = arr @ (centre / (np.linalg.norm(centre) or 1))
            keep = arr[sims >= np.percentile(sims, 10)] if len(arr) >= 10 else arr
            vecs.append(keep)
            labels += [key.rstrip("#*")] * len(keep)
        if vecs:
            self.vecs = np.concatenate(vecs)
            self.labels = labels
        return self

    @property
    def classes(self) -> set[str]:
        return set(self.labels)

    def predict(self, glyphs: list[Glyph]) -> list[str]:
        if not glyphs:
            return []
        if not self.labels:
            return [gl.label or "?" for gl in glyphs]
        q = np.stack([gl.vec for gl in glyphs])
        sims = q @ self.vecs.T
        labels = np.array(self.labels)
        classes = sorted(set(self.labels))
        masks = [labels == c for c in classes]
        out = []
        for i in range(len(glyphs)):
            if sims[i].max() < 1 - self.reject:
                out.append("?")
                continue
            # Class-balanced: each character is scored by its own few closest examples, so a
            # rare digit (a 9 seen ten times) isn't outvoted by a common one (500 zeros).
            best, best_score = "?", -1.0
            for c, m in zip(classes, masks):
                top = np.sort(sims[i][m])[-min(3, int(m.sum())) :]
                score = float(top.mean())
                if score > best_score:
                    best, best_score = c, score
            out.append(best)
        return out


# ── reading the whole match ──────────────────────────────────────────────────


def _has_names(texts: list[ocr.Text], names: tuple[str, str]) -> bool:
    joined = " ".join(t.text.upper() for t in texts)
    return all(n[:5] in joined for n in names)


def read(path: str, layout: Layout, fps: float = 1.0, on_progress: Optional[Progress] = None, duration: float = 0.0) -> dict:
    x, y, w, h = layout.crop
    collected: list[tuple[float, Row, Row]] = []
    for t, crop in frames(path, fps=fps, crop=(x, y, w, h)):
        big = cv2.resize(crop, None, fx=UPSCALE, fy=UPSCALE, interpolation=cv2.INTER_CUBIC)
        texts = ocr.recognize(big)
        if not _has_names(texts, layout.names):
            continue
        split = layout.split * UPSCALE
        rows = []
        for idx, (ya, yb) in enumerate(((0, split), (split, big.shape[0]))):
            row = row_glyphs(big[ya:yb], layout.name_right[idx] + 4)
            label_from_ocr(row.glyphs, texts, ya / big.shape[0], yb / big.shape[0], w)
            rows.append(row)
        collected.append((t, rows[0], rows[1]))
        if on_progress and duration:
            on_progress(min(1.0, t / duration))
    model = GlyphModel().fit([gl for _, a, b in collected for gl in a.glyphs + b.glyphs])
    samples = []
    for t, top, bot in collected:
        tt = group_tokens(top.glyphs, model.predict(top.glyphs))
        bt = group_tokens(bot.glyphs, model.predict(bot.glyphs))
        serving = 0 if top.icon and not bot.icon else 1 if bot.icon and not top.icon else None
        samples.append([round(t, 2), tt, bt, serving])
    return {
        "names": list(layout.names),
        "box": [layout.x0 / WORK_W, layout.y0 / WORK_H, layout.x1 / WORK_W, layout.y1 / WORK_H],
        "glyphClasses": sorted(model.classes),
        "samples": samples,
    }


def read_scoreboard(path: str, fps: float = 1.0, on_progress: Optional[Progress] = None, duration: float = 0.0) -> Optional[dict]:
    """Locate and read the score box. None when there is none (or no text recognition)."""
    layout = locate(path)
    if layout is None:
        return None
    return read(path, layout, fps=fps, on_progress=on_progress, duration=duration)
