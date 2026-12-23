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
import time
from typing import Callable, Iterator, Optional

import cv2
import numpy as np

from . import engine
from .audio import audio_hits
from .geometry import HALF_LENGTH, apply_h, ref_to_metres_matrix, rally_call

COURT_EVERY_SEC = 10.0
PLAYERS_FPS = 5.0
MAX_SHOT_SEC = 2.5
VERSION = 1

Progress = Callable[[float, str], None]


def _norm_matrix() -> np.ndarray:
    """Normalised (0..1) frame coords → 1280x720 working px."""
    return np.diag([engine.WORK_W, engine.WORK_H, 1.0])


def _sample_courts(path: str, info: dict, finder: engine.CourtFinder) -> list[dict]:
    fps = info["fps"] or 30.0
    step = max(1, int(COURT_EVERY_SEC * fps))
    cap = cv2.VideoCapture(path)
    samples = []
    try:
        for f in range(0, max(1, info["frames"]), step):
            cap.set(cv2.CAP_PROP_POS_FRAMES, f)
            ok, frame = cap.read()
            if not ok:
                break
            frame = cv2.resize(frame, (engine.WORK_W, engine.WORK_H))
            h_img_ref, kps = finder.detect(frame)
            if h_img_ref is None:
                continue
            samples.append({"t": f / fps, "img_to_m": ref_to_metres_matrix() @ h_img_ref, "kps": kps})
    finally:
        cap.release()
    return samples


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


def analyze(
    path: str,
    offset: float = 0.0,
    with_players: bool = True,
    progress: Optional[Progress] = None,
    windows: Optional[list[tuple[float, float]]] = None,
) -> dict:
    """
    `windows`: optional (start, end) seconds within this video to analyse — usually the rallies
    Seam already knows about. Skipping dead time between points cuts processing ~3x.
    """
    started = time.time()
    say = progress or (lambda p, m: None)
    info = engine.video_info(path)
    fps = info["fps"] or 30.0
    device = engine.pick_device()

    say(0.02, "Finding the court")
    courts = _sample_courts(path, info, engine.CourtFinder(device))

    say(0.1, "Tracking the ball")
    tracker = engine.BallTracker(device)
    player_model = None
    if with_players:
        from .players import PlayerTracker

        player_model = PlayerTracker(device)
    players: list[dict] = []
    every = max(1, int(round(fps / PLAYERS_FPS)))
    total = max(1, info["frames"])

    spans = _frame_windows(windows, fps, total)
    work = max(1, sum(b - a for a, b in spans))

    def frames_with_side_jobs(start: int, end: int) -> Iterator[tuple[int, np.ndarray]]:
        for i, frame in engine.read_frames(path, start, end):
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
    bounce_frames = engine.Bounces().detect(track)
    filled = _fill_gaps(track)

    say(0.92, "Listening for hits")
    hits = [round(h + offset, 3) for h in audio_hits(path)]

    bounces = []
    for f in bounce_frames:
        x, y = track[f]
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
    bounces = [b for b in bounces if not _is_racket_hit(b, players)]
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
        "source": {"fps": fps, "frames": info["frames"], "width": info["width"], "height": info["height"], "offset": offset},
        "court": None
        if first is None
        else {
            "normToCourt": (first["img_to_m"] @ norm).tolist(),
            "courtToNorm": np.linalg.inv(first["img_to_m"] @ norm).tolist(),
            "keypoints": [[round(x / engine.WORK_W, 4), round(y / engine.WORK_H, 4)] for x, y in first["kps"].tolist()],
            "samples": len(courts),
        },
        "ball": ball_out,
        "bounces": bounces,
        "hits": hits,
        "shots": shots,
        "players": players,
        "stats": {
            "ballVisiblePct": round(100 * sum(track[i][0] is not None for a, b in spans for i in range(a, min(b, len(track)))) / work, 1),
            "framesAnalysed": work,
            "processingSec": round(time.time() - started, 1),
            "device": device,
        },
    }
    say(1.0, "Done")
    return result


def merge(parts: list[dict]) -> dict:
    """Merge per-segment results (each already offset onto the match clock)."""
    if not parts:
        return {"version": VERSION, "court": None, "ball": [], "bounces": [], "hits": [], "shots": [], "players": [], "stats": {}}
    court = next((p["court"] for p in parts if p.get("court")), None)
    return {
        "version": VERSION,
        "court": court,
        "ball": [b for p in parts for b in p["ball"]],
        "bounces": [b for p in parts for b in p["bounces"]],
        "hits": [h for p in parts for h in p["hits"]],
        "shots": [x for p in parts for x in p.get("shots", [])],
        "players": [x for p in parts for x in p["players"]],
        "segments": [p["source"] for p in parts],
        "stats": {
            "processingSec": round(sum(p["stats"].get("processingSec", 0) for p in parts), 1),
            "ballVisiblePct": round(sum(p["stats"].get("ballVisiblePct", 0) for p in parts) / len(parts), 1),
        },
    }
