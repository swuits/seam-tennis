"""Debug overlay: draws the court, ball trail, bounces with calls, and a mini-map."""
from __future__ import annotations

import cv2
import numpy as np

from .geometry import HALF_DOUBLES, HALF_LENGTH, HALF_SINGLES, SERVICE_FROM_NET, apply_h

YELLOW = (62, 245, 225)  # BGR of #E1F53E
RED = (27, 42, 209)
WHITE = (255, 255, 255)

COURT_LINES = [
    ((-HALF_DOUBLES, -HALF_LENGTH), (HALF_DOUBLES, -HALF_LENGTH)),
    ((-HALF_DOUBLES, HALF_LENGTH), (HALF_DOUBLES, HALF_LENGTH)),
    ((-HALF_DOUBLES, -HALF_LENGTH), (-HALF_DOUBLES, HALF_LENGTH)),
    ((HALF_DOUBLES, -HALF_LENGTH), (HALF_DOUBLES, HALF_LENGTH)),
    ((-HALF_SINGLES, -HALF_LENGTH), (-HALF_SINGLES, HALF_LENGTH)),
    ((HALF_SINGLES, -HALF_LENGTH), (HALF_SINGLES, HALF_LENGTH)),
    ((-HALF_SINGLES, -SERVICE_FROM_NET), (HALF_SINGLES, -SERVICE_FROM_NET)),
    ((-HALF_SINGLES, SERVICE_FROM_NET), (HALF_SINGLES, SERVICE_FROM_NET)),
    ((0, -SERVICE_FROM_NET), (0, SERVICE_FROM_NET)),
    ((-HALF_DOUBLES - 0.9, 0), (HALF_DOUBLES + 0.9, 0)),
]


def render(path: str, result: dict, out_path: str) -> None:
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    writer = cv2.VideoWriter(out_path, cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))
    to_px = lambda nx, ny: (int(nx * w), int(ny * h))
    c2n = np.array(result["court"]["courtToNorm"]) if result.get("court") else None
    ball = {round(b[0] * fps): (b[1], b[2]) for b in result["ball"]}
    bounces = result["bounces"]
    f = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        t = f / fps
        if c2n is not None:
            for a, b in COURT_LINES:
                pa, pb = to_px(*apply_h(c2n, *a)), to_px(*apply_h(c2n, *b))
                cv2.line(frame, pa, pb, WHITE, 1, cv2.LINE_AA)
        for k in range(8, -1, -1):
            p = ball.get(f - k)
            if p:
                cv2.circle(frame, to_px(*p), max(2, 7 - k // 2), YELLOW, -1, cv2.LINE_AA)
        for bnc in bounces:
            if 0 <= t - bnc["t"] < 1.2:
                color = YELLOW if bnc["rallyCall"] == "in" else RED if bnc["rallyCall"] == "out" else WHITE
                c = to_px(*bnc["img"])
                cv2.circle(frame, c, 16, color, 3, cv2.LINE_AA)
                label = f"{bnc['rallyCall'].upper()} {abs(bnc['marginM']) * 100:.0f}cm"
                if bnc.get("speed"):
                    label += f"  {bnc['speed']['kmh']:.0f} km/h"
                cv2.putText(frame, label, (c[0] + 20, c[1] - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2, cv2.LINE_AA)
        writer.write(frame)
        f += 1
    cap.release()
    writer.release()
