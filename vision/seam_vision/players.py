"""
Player tracking with Ultralytics YOLO (AGPL-3.0 — fine for personal use; must not ship in a
closed public build). Sampled at a few frames per second; each player's feet are mapped onto
the court so we know where every shot was hit from.
"""
from __future__ import annotations

from typing import Optional

import numpy as np

from .geometry import HALF_DOUBLES, HALF_LENGTH, apply_h


class PlayerTracker:
    def __init__(self, device: str, model: str = "yolo11n.pt"):
        from ultralytics import YOLO  # imported lazily: heavy

        self.model = YOLO(model)
        self.device = device

    def detect(self, frame: np.ndarray, img_to_m: Optional[np.ndarray]) -> dict:
        """Court positions (metres) and normalised image boxes of the near and far player."""
        if img_to_m is None:
            return {"near": None, "far": None, "nearBox": None, "farBox": None}
        fh, fw = frame.shape[:2]
        res = self.model.predict(frame, classes=[0], conf=0.35, device=self.device, verbose=False)[0]
        candidates: list[tuple[float, float, float, list[float]]] = []
        for box in res.boxes.xyxy.cpu().numpy():
            x1, y1, x2, y2 = box
            fx, fy = apply_h(img_to_m, float((x1 + x2) / 2), float(y2))  # feet = bottom centre
            # Keep people on or just around the court (ball kids and spectators are filtered out).
            if abs(fx) <= HALF_DOUBLES + 3 and abs(fy) <= HALF_LENGTH + 6:
                box_n = [round(float(x1) / fw, 4), round(float(y1) / fh, 4), round(float(x2) / fw, 4), round(float(y2) / fh, 4)]
                candidates.append((fx, fy, float((x2 - x1) * (y2 - y1)), box_n))
        near = [c for c in candidates if c[1] > 0]
        far = [c for c in candidates if c[1] <= 0]
        def pick(cs):
            if not cs:
                return None, None
            best = max(cs, key=lambda c: c[2])  # the biggest person on that half is the player
            return (round(best[0], 2), round(best[1], 2)), best[3]

        near_pos, near_box = pick(near)
        far_pos, far_box = pick(far)
        return {"near": near_pos, "far": far_pos, "nearBox": near_box, "farBox": far_box}
