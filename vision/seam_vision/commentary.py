"""
Transcribe a broadcast's commentary on-device (Whisper on Apple Silicon via MLX).

Some things are nearly impossible to see on TV footage but are said out loud: "ace", "double
fault". The app uses these calls only to confirm what the scoreboard and serve readings already
make possible (an ace must be a point the server won, a double fault one they lost on a second
serve), so a stray word in the commentary can't invent a stat.

Output: [{"t": start seconds, "text": "..."}] per spoken segment, or None when Whisper isn't
installed (Intel Macs, Linux) or the video has no audio.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from typing import Optional

DEFAULT_MODEL = os.environ.get("SEAM_WHISPER_MODEL", "mlx-community/whisper-base.en-mlx")
# Nudges the recogniser towards tennis words it would otherwise mishear ("ace" → "eight").
PROMPT = "Tennis commentary. Ace. Double fault. Second serve. Fault. Let. Deuce. Advantage. Break point. Game, set and match."


def available() -> bool:
    try:
        import mlx_whisper  # noqa: F401
    except Exception:  # noqa: BLE001
        return False
    return shutil.which("ffmpeg") is not None


def _wav(path: str, out: str) -> bool:
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", path, "-vn", "-ac", "1", "-ar", "16000", out],
        capture_output=True,
        check=False,
    )
    return proc.returncode == 0 and os.path.exists(out) and os.path.getsize(out) > 1000


def transcribe(path: str, offset: float = 0.0, model: str = DEFAULT_MODEL) -> Optional[list[dict]]:
    if not available():
        return None
    import mlx_whisper

    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "audio.wav")
        if not _wav(path, wav):
            return None
        try:
            result = mlx_whisper.transcribe(wav, path_or_hf_repo=model, initial_prompt=PROMPT, condition_on_previous_text=False, verbose=None)
        except Exception as exc:  # noqa: BLE001
            print(f"commentary transcription failed: {exc}", file=sys.stderr)
            return None
    return segments_out(result.get("segments", []), offset)


def segments_out(segments: list[dict], offset: float = 0.0) -> list[dict]:
    """Keep start time and text; drop empty segments and Whisper's repeated-text loops."""
    out: list[dict] = []
    for s in segments:
        text = str(s.get("text", "")).strip()
        if not text:
            continue
        if out and text == out[-1]["text"]:
            continue
        out.append({"t": round(float(s.get("start", 0.0)) + offset, 2), "text": text})
    return out
