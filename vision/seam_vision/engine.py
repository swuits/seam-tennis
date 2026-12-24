"""
Model wrappers around the upstream TennisProject networks (TrackNet ball tracker,
14-keypoint court detector, CatBoost bounce model).

PERSONAL USE ONLY: the upstream code and weights (yastrebksv/TennisProject, TrackNet,
TennisCourtDetector) have no license. They are fetched by setup.sh into third_party/ and
weights/ (both git-ignored) and must not be redistributed or shipped in a public build.
"""
from __future__ import annotations

import sys
from pathlib import Path
from typing import Iterator, Optional

import cv2
import numpy as np
import torch

ROOT = Path(__file__).resolve().parent.parent
UPSTREAM = ROOT / "third_party" / "TennisProject"
WEIGHTS = ROOT / "weights"

# Upstream targets numpy 1.x; restore the alias it uses before importing it.
if not hasattr(np, "Inf"):
    np.Inf = np.inf  # type: ignore[attr-defined]
sys.path.insert(0, str(UPSTREAM))

from bounce_detector import BounceDetector  # noqa: E402
from court_detection_net import CourtDetectorNet  # noqa: E402
from tracknet import BallTrackerNet  # noqa: E402

MODEL_W, MODEL_H = 640, 360
# Upstream post-processing assumes 1280x720 frames.
WORK_W, WORK_H = 1280, 720


def pick_device() -> str:
    if torch.backends.mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    return "cpu"


# The ball and bounce models were trained on ~25-30 fps broadcast video. Faster footage (an
# iPhone at 60 fps) is analysed at every `stride`-th frame, which also halves the work.
MAX_ANALYSIS_FPS = 32.0


def frame_stride(fps: float) -> int:
    """How many source frames make one analysed frame (1 at 30 fps, 2 at 60, 4 at 120)."""
    return max(1, int(round(fps / 30.0))) if fps > MAX_ANALYSIS_FPS else 1


def read_frames(path: str, start: int = 0, end: Optional[int] = None, stride: int = 1) -> Iterator[tuple[int, np.ndarray]]:
    """
    Stream analysed frames [start, end) resized to the 1280x720 working resolution (never holds
    the whole video). Indexes count analysed frames: with stride 2, index i is source frame 2i.
    """
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise FileNotFoundError(f"cannot open video: {path}")
    if start:
        cap.set(cv2.CAP_PROP_POS_FRAMES, start * stride)
    idx = start
    try:
        while end is None or idx < end:
            ok, frame = cap.read()
            if not ok:
                break
            for _ in range(stride - 1):  # skip the in-between frames without decoding them fully
                cap.grab()
            if frame.shape[1] != WORK_W or frame.shape[0] != WORK_H:
                frame = cv2.resize(frame, (WORK_W, WORK_H), interpolation=cv2.INTER_AREA)
            yield idx, frame
            idx += 1
    finally:
        cap.release()


def video_info(path: str) -> dict:
    cap = cv2.VideoCapture(path)
    info = {
        "fps": float(cap.get(cv2.CAP_PROP_FPS) or 30.0),
        "frames": int(cap.get(cv2.CAP_PROP_FRAME_COUNT)),
        "width": int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
        "height": int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
    }
    cap.release()
    return info


class BallTracker:
    """TrackNet over a sliding window of three frames, batched on the GPU."""

    def __init__(self, device: str, batch: int = 4):
        self.device = device
        self.batch = batch
        # The output is 256 classes per pixel (~1 GB per batch of 4 in fp32), so half precision
        # is ~2.2x faster on Apple GPUs while agreeing with fp32 on ~97% of frames (within 4 px).
        self.half = device in ("mps", "cuda")
        self.model = BallTrackerNet(input_channels=9, out_channels=256)
        self.model.load_state_dict(torch.load(WEIGHTS / "tracknet_ball.pt", map_location="cpu"))
        self.model = self.model.to(device).eval()
        if self.half:
            self.model = self.model.half()

    @staticmethod
    def _prep(frame: np.ndarray) -> np.ndarray:
        return cv2.resize(frame, (MODEL_W, MODEL_H)).astype(np.float32) / 255.0

    @staticmethod
    def _postprocess(fmap: np.ndarray, prev: tuple[Optional[float], Optional[float]], max_dist: float = 80.0):
        heat = (fmap.reshape(MODEL_H, MODEL_W) * 255).astype(np.uint8)
        _, heat = cv2.threshold(heat, 127, 255, cv2.THRESH_BINARY)
        circles = cv2.HoughCircles(heat, cv2.HOUGH_GRADIENT, dp=1, minDist=1, param1=50, param2=2, minRadius=2, maxRadius=7)
        if circles is None:
            return None, None
        scale = WORK_W / MODEL_W
        if prev[0] is not None:
            for c in circles[0]:
                x, y = float(c[0] * scale), float(c[1] * scale)
                if np.hypot(x - prev[0], y - prev[1]) < max_dist:
                    return x, y
            return None, None
        return float(circles[0][0][0] * scale), float(circles[0][0][1] * scale)

    @torch.inference_mode()
    def track(self, frames: Iterator[tuple[int, np.ndarray]], on_progress=None) -> list[tuple[Optional[float], Optional[float]]]:
        """Returns one (x, y) per frame in 1280x720 working pixels (None when not visible)."""
        out: list[tuple[Optional[float], Optional[float]]] = []
        window: list[np.ndarray] = []
        pending: list[np.ndarray] = []
        prev: tuple[Optional[float], Optional[float]] = (None, None)

        def flush() -> None:
            nonlocal prev
            if not pending:
                return
            inp = torch.from_numpy(np.stack(pending)).to(self.device)
            if self.half:
                inp = inp.half()
            pred = self.model(inp).argmax(dim=1).cpu().numpy()
            for fmap in pred:
                prev = self._postprocess(fmap.astype(np.float32), prev)
                out.append(prev)
            pending.clear()

        for i, frame in frames:
            window.append(self._prep(frame))
            if len(window) > 3:
                window.pop(0)
            if len(window) < 3:
                out.append((None, None))
                continue
            stacked = np.concatenate((window[2], window[1], window[0]), axis=2)  # current, prev, pre-prev
            pending.append(np.rollaxis(stacked, 2, 0))
            if len(pending) >= self.batch:
                flush()
                if on_progress:
                    on_progress(i)
        flush()
        return out


class CourtFinder:
    """14-keypoint court detector; returns the image→reference-court homography."""

    def __init__(self, device: str):
        self.net = CourtDetectorNet(str(WEIGHTS / "court_keypoints.pt"), device)

    def detect(self, frame: np.ndarray) -> tuple[Optional[np.ndarray], Optional[np.ndarray]]:
        """(image→reference homography, 14 keypoints in working px) for one 1280x720 frame."""
        with torch.inference_mode():
            mats, kps = self.net.infer_model([frame])
        if mats[0] is None:
            return None, None
        return np.asarray(mats[0], dtype=np.float64), np.asarray(kps[0], dtype=np.float64).reshape(-1, 2)


class Bounces:
    def __init__(self):
        self.model = BounceDetector(str(WEIGHTS / "bounce_catboost.cbm"))

    def detect(self, track: list[tuple[Optional[float], Optional[float]]]) -> list[int]:
        xs = [p[0] for p in track]
        ys = [p[1] for p in track]
        if sum(x is not None for x in xs) < 10:
            return []
        return sorted(self.model.predict(list(xs), list(ys)))
