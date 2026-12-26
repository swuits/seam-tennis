"""
On-device text recognition with Apple's Vision framework (macOS), used to read broadcast
scoreboards and serve-speed displays.

`recognize(img)` takes a BGR (OpenCV) image and returns the text it finds with boxes in
top-left-origin normalised coordinates. On machines without Vision it raises
`OcrUnavailable`, and callers skip scoreboard reading.
"""
from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np


class OcrUnavailable(RuntimeError):
    pass


@dataclass(frozen=True)
class Text:
    text: str
    conf: float
    x: float  # left, 0..1
    y: float  # top, 0..1
    w: float
    h: float

    @property
    def cx(self) -> float:
        return self.x + self.w / 2

    @property
    def cy(self) -> float:
        return self.y + self.h / 2


try:  # pragma: no cover - import guard depends on the platform
    import Quartz  # type: ignore
    import Vision  # type: ignore
    from Foundation import NSData  # type: ignore

    _AVAILABLE = True
except Exception:  # noqa: BLE001
    _AVAILABLE = False


def available() -> bool:
    return _AVAILABLE


def _cgimage(img: np.ndarray):
    ok, png = cv2.imencode(".png", img)
    if not ok:
        raise ValueError("could not encode image")
    data = NSData.dataWithBytes_length_(png.tobytes(), len(png))
    src = Quartz.CGImageSourceCreateWithData(data, None)
    return Quartz.CGImageSourceCreateImageAtIndex(src, 0, None)


def recognize(img: np.ndarray, accurate: bool = True, min_height: float = 0.0) -> list[Text]:
    """All text in a BGR image. Boxes are normalised with the origin at the top left."""
    if not _AVAILABLE:
        raise OcrUnavailable("Apple Vision is not available on this machine")
    req = Vision.VNRecognizeTextRequest.alloc().init()
    req.setRecognitionLevel_(0 if accurate else 1)  # 0 = accurate, 1 = fast
    req.setUsesLanguageCorrection_(False)
    if min_height:
        req.setMinimumTextHeight_(min_height)
    handler = Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(_cgimage(img), None)
    ok, _err = handler.performRequests_error_([req], None)
    if not ok:
        return []
    out: list[Text] = []
    for obs in req.results() or []:
        cands = obs.topCandidates_(1)
        if not cands:
            continue
        c = cands[0]
        bb = obs.boundingBox()
        x, y, w, h = bb.origin.x, bb.origin.y, bb.size.width, bb.size.height
        out.append(Text(str(c.string()), float(c.confidence()), float(x), float(1.0 - y - h), float(w), float(h)))
    return out
