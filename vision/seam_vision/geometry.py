"""
Court geometry in real metres.

Coordinate system (top-down, origin at the centre of the net):
  x: across the court, -5.485 (left doubles sideline) .. +5.485
  y: along the court, -11.885 (far baseline) .. +11.885 (near baseline)

The upstream court model (TennisProject's CourtReference) works in a ~100 px/m
reference image; `ref_to_metres` converts its coordinates into this system.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Optional

import numpy as np

# ITF dimensions (metres).
HALF_LENGTH = 23.77 / 2  # baseline to net
HALF_DOUBLES = 10.97 / 2
HALF_SINGLES = 8.23 / 2
SERVICE_FROM_NET = 6.40

# TennisProject CourtReference geometry (pixels in its reference image).
_REF_LEFT, _REF_RIGHT = 286.0, 1379.0  # doubles sidelines
_REF_TOP, _REF_BOTTOM = 561.0, 2935.0  # baselines
_REF_CX = (_REF_LEFT + _REF_RIGHT) / 2
_REF_NET = 1748.0
_PX_PER_M_X = (_REF_RIGHT - _REF_LEFT) / 10.97
_PX_PER_M_Y = (_REF_BOTTOM - _REF_TOP) / 23.77


def ref_to_metres(px: float, py: float) -> tuple[float, float]:
    return (px - _REF_CX) / _PX_PER_M_X, (py - _REF_NET) / _PX_PER_M_Y


def metres_to_ref(x: float, y: float) -> tuple[float, float]:
    return x * _PX_PER_M_X + _REF_CX, y * _PX_PER_M_Y + _REF_NET


def ref_to_metres_matrix() -> np.ndarray:
    """3x3 affine matrix taking reference-image px to metres."""
    return np.array(
        [[1 / _PX_PER_M_X, 0, -_REF_CX / _PX_PER_M_X], [0, 1 / _PX_PER_M_Y, -_REF_NET / _PX_PER_M_Y], [0, 0, 1]],
        dtype=np.float64,
    )


def apply_h(h: np.ndarray, x: float, y: float) -> tuple[float, float]:
    v = h @ np.array([x, y, 1.0])
    return float(v[0] / v[2]), float(v[1] / v[2])


Call = Literal["in", "out", "close"]

# Lines are part of the court; the ball (radius ~3.3 cm) is in if any part touches the line.
BALL_RADIUS = 0.033
CLOSE_MARGIN = 0.12  # within 12 cm either side we flag the call as close


@dataclass(frozen=True)
class LineCall:
    call: Call
    margin_m: float  # + inside, - outside (distance from the nearest relevant line)


def _call(margin: float) -> LineCall:
    if abs(margin) <= CLOSE_MARGIN:
        return LineCall("close", margin)
    return LineCall("in" if margin > 0 else "out", margin)


def rally_call(x: float, y: float, doubles: bool = False) -> LineCall:
    """Rally ball: inside the singles (or doubles) court on either half."""
    half_w = HALF_DOUBLES if doubles else HALF_SINGLES
    margin = min(half_w - abs(x), HALF_LENGTH - abs(y)) + BALL_RADIUS
    return _call(margin)


def serve_call(x: float, y: float, server_near: bool, deuce: bool) -> LineCall:
    """
    Serve must land in the diagonally opposite service box.
    `server_near`: the server stands at the near baseline (y > 0), so the box is at y < 0.
    `deuce`: deuce court (server's right-hand side).
    """
    # Receiving half: far half (y<0) if server is near.
    sign_y = -1.0 if server_near else 1.0
    depth = sign_y * y  # distance past the net into the receiving half (should be 0..6.40)
    # Deuce serve from the near side goes to the far side's ... server's right = +x when facing the far end.
    # Facing the far end from the near baseline, the server's right is +x; the ball goes cross-court to -x.
    box_sign_x = (-1.0 if deuce else 1.0) * (1.0 if server_near else -1.0)
    lateral = box_sign_x * x  # should be 0..HALF_SINGLES
    margin = min(depth, SERVICE_FROM_NET - depth, lateral, HALF_SINGLES - lateral) + BALL_RADIUS
    return _call(margin)


def side_of(y: float) -> Literal["near", "far"]:
    return "near" if y > 0 else "far"


def nearest(values: list[float], t: float, max_gap: float) -> Optional[int]:
    best, best_d = None, max_gap
    for i, v in enumerate(values):
        d = abs(v - t)
        if d <= best_d:
            best, best_d = i, d
    return best
