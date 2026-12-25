"""
Full analysis of one video segment:

  court (sampled every 10 s) ─┐
  ball track (TrackNet) ──────┼─► bounces (CatBoost) ─► court metres ─► line calls
  players (YOLO, ~5 fps) ─────┤                                         shot speeds
  audio hits ─────────────────┘

Positions in the output are normalised to the frame (0..1) so the app can overlay them on
video of any size; court positions are metres from the centre of the net.
"""
from __future__ import annotations

import math
import sys
import time
from typing import Callable, Iterator, Optional

import cv2
import numpy as np

from . import engine
from .audio import audio_hits
from .geometry import HALF_LENGTH, apply_h, ref_to_metres_matrix, rally_call

PLAYERS_FPS = 5.0
MAX_SHOT_SEC = 2.5
VERSION = 2  # 2: broadcast scoreboard + serve-speed readings

Progress = Callable[[float, str], None]


def _norm_matrix() -> np.ndarray:
    """Normalised (0..1) frame coords → 1280x720 working px."""
    return np.diag([engine.WORK_W, engine.WORK_H, 1.0])


VIEW_EVERY_SEC = 1.0  # how often to check whether the main court camera is on
VIEW_TOLERANCE_PX = 40.0  # court corners within this of a known camera position (1280x720 px)
MIN_VIEW_SEC = 2.0  # shorter glimpses of the court are cuts, not play
MIN_VIEW_SHARE = 0.15  # a camera position must cover this share of court sightings to count

_CORNERS_M = np.array([[-5.485, -11.885], [5.485, -11.885], [5.485, 11.885], [-5.485, 11.885]])


def court_corners_px(img_to_m: np.ndarray) -> np.ndarray:
    """The four doubles-court corners in working pixels for a pixel→metres homography."""
    m_to_img = np.linalg.inv(img_to_m)
    pts = np.c_[_CORNERS_M, np.ones(4)] @ m_to_img.T
    return pts[:, :2] / pts[:, 2:3]


def _sample_courts(path: str, info: dict, finder: engine.CourtFinder, every_sec: float = VIEW_EVERY_SEC, on_progress: Optional[Callable[[float], None]] = None) -> list[dict]:
    """Court detections every `every_sec` (frames read in order: far cheaper than seeking)."""
    fps = info["fps"] or 30.0
    step = max(1, int(round(every_sec * fps)))
    total = max(1, info["frames"])
    cap = cv2.VideoCapture(path)
    samples = []
    try:
        f = 0
        while True:
            if f % step == 0:
                ok, frame = cap.read()
                if not ok:
                    break
                frame = cv2.resize(frame, (engine.WORK_W, engine.WORK_H))
                h_img_ref, kps = finder.detect(frame)
                if h_img_ref is not None:
                    samples.append({"t": f / fps, "img_to_m": ref_to_metres_matrix() @ h_img_ref, "kps": kps})
                if on_progress and f % (step * 30) == 0:
                    on_progress(min(1.0, f / total))
            elif not cap.grab():
                break
            f += 1
    finally:
        cap.release()
    return samples


def main_view_samples(samples: list[dict], tolerance: float = VIEW_TOLERANCE_PX, min_share: float = MIN_VIEW_SHARE) -> list[dict]:
    """
    Court sightings from the main camera position(s). A TV broadcast cuts to close-ups, crowd
    and replays from other angles; the court detector sometimes "finds" a court in those, but
    its corners land somewhere else. Sightings are grouped by where the court corners are, and
    every position seen often enough is kept (a phone bumped once mid-match gives two).
    """
    if not samples:
        return []
    corners = np.array([court_corners_px(s["img_to_m"]) for s in samples])  # N, 4, 2
    finite = np.isfinite(corners).all(axis=(1, 2)) & (np.abs(corners) < 1e5).all(axis=(1, 2))
    remaining = np.flatnonzero(finite)
    kept: list[int] = []
    while remaining.size:
        sub = corners[remaining]
        cand = remaining if remaining.size <= 400 else remaining[np.linspace(0, remaining.size - 1, 400).astype(int)]
        dists = np.abs(corners[cand][:, None] - sub[None]).max(axis=(2, 3))  # candidates × remaining
        counts = (dists <= tolerance).sum(axis=1)
        best = int(np.argmax(counts))
        if counts[best] < max(2, min_share * finite.sum()):
            break
        members = remaining[dists[best] <= tolerance]
        kept.extend(members.tolist())
        remaining = np.setdiff1d(remaining, members)
    return [samples[i] for i in sorted(kept)]


def view_spans(samples: list[dict], duration: float, every_sec: float = VIEW_EVERY_SEC, min_sec: float = MIN_VIEW_SEC) -> list[tuple[float, float]]:
    """Time spans (seconds) during which the main court camera is on."""
    spans: list[list[float]] = []
    for s in samples:
        t = s["t"]
        if spans and t - spans[-1][1] <= every_sec * 1.5:
            spans[-1][1] = t
        else:
            spans.append([t, t])
    pad = every_sec / 2
    out = [(max(0.0, a - pad), min(duration, b + pad)) for a, b in spans]
    return [(round(a, 2), round(b, 2)) for a, b in out if b - a >= min_sec]


def _intersect(a: list[tuple[float, float]], b: list[tuple[float, float]]) -> list[tuple[float, float]]:
    out = []
    for x0, x1 in a:
        for y0, y1 in b:
            lo, hi = max(x0, y0), min(x1, y1)
            if hi > lo:
                out.append((lo, hi))
    return out


def _court_at(samples: list[dict], t: float) -> Optional[dict]:
    if not samples:
        return None
    before = [s for s in samples if s["t"] <= t]
    return before[-1] if before else samples[0]


def _fill_gaps(track: list[tuple[Optional[float], Optional[float]]], max_gap: int = 5) -> list[tuple[Optional[float], Optional[float]]]:
    """Linear interpolation over short dropouts (ball hidden by a player or net)."""
    out = list(track)
    i = 0
    n = len(out)
    while i < n:
        if out[i][0] is not None:
            i += 1
            continue
        j = i
        while j < n and out[j][0] is None:
            j += 1
        if 0 < i and j < n and (j - i) <= max_gap:
            (x0, y0), (x1, y1) = out[i - 1], out[j]
            for k in range(i, j):
                a = (k - i + 1) / (j - i + 1)
                out[k] = (x0 + (x1 - x0) * a, y0 + (y1 - y0) * a)  # type: ignore[operator]
        i = j
    return out


MIN_KMH, MAX_KMH = 30.0, 260.0


# A swing reaches roughly 0.8 body-widths sideways; a hit happens above knee height.
REACH_PAD = 0.8
KNEE_FRACTION = 0.8


def _is_racket_hit(bounce: dict, players: list[dict]) -> bool:
    """
    The bounce model sometimes fires on a racket hit (the trajectory also turns sharply there).
    Tell them apart by where the ball sits relative to the nearest player's silhouette: a real
    bounce is on the ground (level with the feet); a hit is within racket reach AND above the
    knees. Court-plane distance is misleading here because a ball in the air projects far from
    where it really is.
    """
    bx, by = bounce["img"]
    for p in players:
        if abs(p["t"] - bounce["t"]) > 0.25:
            continue
        for key in ("nearBox", "farBox"):
            box = p.get(key)
            if not box:
                continue
            x1, y1, x2, y2 = box
            reach = (x2 - x1) * REACH_PAD
            if not (x1 - reach <= bx <= x2 + reach):
                continue
            height_frac = (by - y1) / max(1e-6, (y2 - y1))  # 0 = head, 1 = feet
            if -0.1 <= height_frac <= KNEE_FRACTION:
                return True
    return False


BOUNCE_SOUND_SEC = 0.12  # an audio strike this close to a seen bounce is the bounce, not a hit


def attribute_shots(hits: list[float], bounces: list[dict], ball: list[list[float]], img_to_m: Optional[np.ndarray], players: list[dict]) -> list[dict]:
    """
    Turn audio strikes into racket shots with a hitter side ("near" = camera end, "far").
    - Strikes coinciding with a detected bounce are bounce sounds and are dropped.
    - The hitter is decided by which half the ball is over at contact (ball position mapped
      through the homography; a ball in the air still lands on the correct side of the net).
    - Fallback: the closest player silhouette to the ball. Unknown when neither is available.
    """
    bounce_ts = [b["t"] for b in bounces]
    ball_ts = [b[0] for b in ball]
    shots = []
    for h in hits:
        if any(abs(h - bt) <= BOUNCE_SOUND_SEC for bt in bounce_ts):
            continue
        side, src = None, None
        k = min(range(len(ball_ts)), key=lambda i: abs(ball_ts[i] - h), default=None)
        if k is not None and abs(ball_ts[k] - h) <= 0.1:
            nx, ny = ball[k][1], ball[k][2]
            if img_to_m is not None:
                _, cy = apply_h(img_to_m @ _norm_matrix(), nx, ny)
                side, src = ("near" if cy > 0 else "far"), "ball"
            if side is None:
                near = min(players, key=lambda p: abs(p["t"] - h), default=None)
                if near:
                    dists = {}
                    for key in ("near", "far"):
                        box = near.get(f"{key}Box")
                        if box:
                            cx, cyb = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
                            dists[key] = math.hypot(nx - cx, ny - cyb)
                    if dists:
                        side, src = min(dists, key=dists.get), "player"
        shots.append({"t": round(h, 3), "side": side, "source": src})
    return shots


def _speed_kmh(bounce: dict, hits: list[float], players: list[dict]) -> Optional[dict]:
    """Average speed from the hitter's feet to the bounce, using the audio hit time."""
    t_b = bounce["t"]
    prior = [h for h in hits if 0.15 < t_b - h <= MAX_SHOT_SEC]
    if not prior:
        return None
    t_h = prior[-1]
    hitter_side = "far" if bounce["court"][1] > 0 else "near"  # ball landed on the other half
    sample = min(players, key=lambda p: abs(p["t"] - t_h), default=None)
    pos = sample.get(hitter_side) if sample and abs(sample["t"] - t_h) < 0.6 else None
    if pos is None:
        pos = (bounce["court"][0], -math.copysign(HALF_LENGTH, bounce["court"][1]))  # assume baseline
    dist = math.hypot(bounce["court"][0] - pos[0], bounce["court"][1] - pos[1])
    kmh = dist / (t_b - t_h) * 3.6
    if not MIN_KMH <= kmh <= MAX_KMH:
        return None  # implausible: wrong hit paired with this bounce
    return {"kmh": round(kmh, 1), "hitT": round(t_h, 3), "distanceM": round(dist, 2)}


def _frame_windows(windows: Optional[list[tuple[float, float]]], fps: float, total: int) -> list[tuple[int, int]]:
    """Seconds → merged frame ranges, padded by 1 s (whole video when no windows are given)."""
    if not windows:
        return [(0, total)]
    spans = sorted((max(0, int((a - 1) * fps)), min(total, int((b + 1) * fps))) for a, b in windows if b > a)
    merged: list[tuple[int, int]] = []
    for a, b in spans:
        if merged and a <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], b))
        else:
            merged.append((a, b))
    return [m for m in merged if m[1] > m[0]]


def _shift(xs: list, offset: float) -> list:
    return [[round(x[0] + offset, 2), *x[1:]] for x in xs]


def read_broadcast(path: str, offset: float = 0.0, duration: float = 0.0, say: Optional[Progress] = None) -> dict:
    """The TV scoreboard and serve-speed display, when the video has them (a broadcast does; a
    phone recording doesn't, and both come back None). Never fails the analysis: text recognition
    needs macOS, and any error just means no readings."""
    from . import commentary, scoreboard, speedboard

    out: dict = {"scoreboard": None, "speedboard": None, "commentary": None}
    note = say or (lambda p, m: None)
    try:
        sb = scoreboard.read_scoreboard(path, on_progress=lambda p: note(p, "Reading the scoreboard"), duration=duration)
    except Exception as exc:  # noqa: BLE001
        print(f"scoreboard reading failed: {exc}", file=sys.stderr)
        sb = None
    if sb is not None:
        sb["samples"] = _shift(sb["samples"], offset)
        out["scoreboard"] = sb
        try:
            box = tuple(sb["box"])
            sp = speedboard.read_speedboard(path, exclude=box, on_progress=lambda p: note(p, "Reading serve speeds"), duration=duration)  # type: ignore[arg-type]
        except Exception as exc:  # noqa: BLE001
            print(f"serve-speed reading failed: {exc}", file=sys.stderr)
            sp = None
        if sp is not None:
            sp["events"] = [[round(t + offset, 2), v, round(p + offset, 2)] for t, v, p in sp["events"]]
            out["speedboard"] = sp
        note(0.9, "Listening to the commentary")
        out["commentary"] = commentary.transcribe(path, offset)
    return out


def analyze(
    path: str,
    offset: float = 0.0,
    with_players: bool = True,
    progress: Optional[Progress] = None,
    windows: Optional[list[tuple[float, float]]] = None,
    read_overlays: bool = True,
) -> dict:
    """
    `windows`: optional (start, end) seconds within this video to analyse — usually the rallies
    Seam already knows about. Skipping dead time between points cuts processing ~3x.
    """
    started = time.time()
    say = progress or (lambda p, m: None)
    info = engine.video_info(path)
    source_fps = info["fps"] or 30.0
    stride = engine.frame_stride(source_fps)
    fps = source_fps / stride  # analysed frames per second
    device = engine.pick_device()

    say(0.02, "Finding the court")
    duration = info["frames"] / source_fps if info["frames"] else 0.0
    sightings = _sample_courts(path, info, engine.CourtFinder(device), on_progress=lambda p: say(0.02 + 0.08 * p, "Finding the court"))
    courts = main_view_samples(sightings)
    views = view_spans(courts, duration)
    # Only analyse while the main court camera is on (all of a phone recording; the live points
    # of a broadcast, not its close-ups and crowd shots). Rally windows narrow it further.
    if views:
        windows = (_intersect(views, windows) or views) if windows else views

    say(0.1, "Tracking the ball")
    tracker = engine.BallTracker(device)
    player_model = None
    if with_players:
        from .players import PlayerTracker

        player_model = PlayerTracker(device)
    players: list[dict] = []
    every = max(1, int(round(fps / PLAYERS_FPS)))
    total = max(1, info["frames"] // stride)

    spans = _frame_windows(windows, fps, total)
    work = max(1, sum(b - a for a, b in spans))

    def frames_with_side_jobs(start: int, end: int) -> Iterator[tuple[int, np.ndarray]]:
        for i, frame in engine.read_frames(path, start, end, stride):
            if player_model is not None and i % every == 0:
                t = i / fps
                court = _court_at(courts, t)
                pos = player_model.detect(frame, court["img_to_m"] if court else None)
                players.append({"t": round(t + offset, 3), **pos})
            yield i, frame

    # One track array covering every frame; frames outside the windows stay None.
    track: list[tuple[Optional[float], Optional[float]]] = [(None, None)] * total
    done = 0
    for a, b in spans:
        seg = tracker.track(frames_with_side_jobs(a, b), on_progress=lambda i, a=a, d=done: say(0.1 + 0.75 * (d + i - a) / work, "Tracking the ball"))
        track[a : a + len(seg)] = seg
        done += b - a

    say(0.87, "Finding bounces")
    # Bounces are found on the gap-filled path: the bounce model reads short runs of consecutive
    # positions, and broadcast ball tracks have many one- or two-frame holes. On the 2025 US Open
    # final (135 charted points) this found 117 of 123 timed points instead of 83, and lifted the
    # share of correct winners from 40% to 60%.
    filled = _fill_gaps(track)
    bounce_frames = engine.Bounces().detect(filled)

    say(0.92, "Listening for hits")
    in_view = (lambda t: any(a - 0.5 <= t <= b + 0.5 for a, b in views)) if views else (lambda t: True)
    hits = [round(h + offset, 3) for h in audio_hits(path) if in_view(h)]

    # Edited exports (dead time removed) jump between points: the jumps are point boundaries.
    from .cuts import detect_cuts

    cuts = [round(c + offset, 3) for c in detect_cuts(path)]

    say(0.93, "Reading the scoreboard")
    broadcast = read_broadcast(path, offset, duration, lambda p, m: say(0.93 + 0.04 * p, m)) if read_overlays else {"scoreboard": None, "speedboard": None, "commentary": None}

    bounces = []
    for f in bounce_frames:
        x, y = filled[f]
        if x is None:
            continue
        t = f / fps
        court = _court_at(courts, t)
        if court is None:
            continue
        cx, cy = apply_h(court["img_to_m"], x, y)
        call = rally_call(cx, cy)
        bounces.append(
            {
                "t": round(t + offset, 3),
                "frame": f,
                "img": [round(x / engine.WORK_W, 4), round(y / engine.WORK_H, 4)],
                "court": [round(cx, 3), round(cy, 3)],
                "rallyCall": call.call,
                "marginM": round(call.margin_m, 3),
            }
        )
    # No "near a racket" filter here: on the same match it removed real bounces and cut correct
    # winners from 60% to 39%. `_is_racket_hit` stays available for experiments.
    for b in bounces:
        b["speed"] = _speed_kmh(b, hits, players)

    norm = _norm_matrix()
    first = courts[0] if courts else None
    ball_out = [
        [round(i / fps + offset, 3), round(x / engine.WORK_W, 4), round(y / engine.WORK_H, 4)]
        for i, (x, y) in enumerate(filled)
        if x is not None
    ]
    shots = attribute_shots(hits, bounces, ball_out, first["img_to_m"] if first else None, players)
    result = {
        "version": VERSION,
        "source": {"fps": source_fps, "analysedFps": fps, "frames": info["frames"], "width": info["width"], "height": info["height"], "offset": offset},
        "court": None
        if first is None
        else {
            "normToCourt": (first["img_to_m"] @ norm).tolist(),
            "courtToNorm": np.linalg.inv(first["img_to_m"] @ norm).tolist(),
            "keypoints": [[round(x / engine.WORK_W, 4), round(y / engine.WORK_H, 4)] for x, y in first["kps"].tolist()],
            "samples": len(courts),
            "sightings": len(sightings),
        },
        "ball": ball_out,
        # Only the frames where the ball was actually seen ("ball" also has short gaps filled by
        # straight lines, which is right for drawing but wrong for fitting real flights).
        "ballRaw": [
            [round(i / fps + offset, 3), round(x / engine.WORK_W, 4), round(y / engine.WORK_H, 4)]
            for i, (x, y) in enumerate(track)
            if x is not None
        ],
        "bounces": bounces,
        "hits": hits,
        "shots": shots,
        "players": players,
        # When the main court camera was on, on the match clock (point boundaries can't cross a cut).
        "views": [[round(a + offset, 2), round(b + offset, 2)] for a, b in views],
        # TV graphics read from the picture (None for phone recordings): see scoreboard.py, speedboard.py.
        "scoreboard": broadcast["scoreboard"],
        "speedboard": broadcast["speedboard"],
        "commentary": broadcast["commentary"],
        "cuts": cuts,
        "duration": round(duration + offset, 2),
        "stats": {
            "ballVisiblePct": round(100 * sum(track[i][0] is not None for a, b in spans for i in range(a, min(b, len(track)))) / work, 1),
            "framesAnalysed": work,
            "processingSec": round(time.time() - started, 1),
            "device": device,
        },
    }
    say(1.0, "Done")
    return result


def _merge_scoreboards(boards: list[Optional[dict]]) -> Optional[dict]:
    found = [b for b in boards if b]
    if not found:
        return None
    return {**found[0], "samples": [x for b in found for x in b["samples"]]}


def _merge_speedboards(boards: list[Optional[dict]]) -> Optional[dict]:
    found = [b for b in boards if b]
    if not found:
        return None
    merged = {k: v for k, v in found[0].items() if k != "raw"}
    return {**merged, "events": [e for b in found for e in b["events"]]}


def merge(parts: list[dict]) -> dict:
    """Merge per-segment results (each already offset onto the match clock)."""
    if not parts:
        return {"version": VERSION, "court": None, "ball": [], "bounces": [], "hits": [], "shots": [], "players": [], "views": [], "stats": {}}
    court = next((p["court"] for p in parts if p.get("court")), None)
    return {
        "version": VERSION,
        "court": court,
        "ball": [b for p in parts for b in p["ball"]],
        "bounces": [b for p in parts for b in p["bounces"]],
        "hits": [h for p in parts for h in p["hits"]],
        "shots": [x for p in parts for x in p.get("shots", [])],
        "players": [x for p in parts for x in p["players"]],
        "views": [v for p in parts for v in p.get("views", [])],
        "segments": [p["source"] for p in parts],
        "scoreboard": _merge_scoreboards([p.get("scoreboard") for p in parts]),
        "speedboard": _merge_speedboards([p.get("speedboard") for p in parts]),
        "commentary": [c for p in parts for c in (p.get("commentary") or [])] or None,
        "cuts": [c for p in parts for c in p.get("cuts", [])],
        "duration": max((p.get("duration", 0.0) for p in parts), default=0.0),
        "stats": {
            "processingSec": round(sum(p["stats"].get("processingSec", 0) for p in parts), 1),
            "ballVisiblePct": round(sum(p["stats"].get("ballVisiblePct", 0) for p in parts) / len(parts), 1),
        },
    }
