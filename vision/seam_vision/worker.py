"""
Seam Vision worker: processes analysis jobs queued from the app.

  app ── insert vision_jobs(segments, windows) ──► Supabase ◄── this worker (secret key)
                                                     │
            result JSON ◄── storage {uid}/{match}/vision.json ◄── upload

Run on any machine with the models (your Mac is plenty):  python -m seam_vision worker
Reads SUPABASE_URL and SUPABASE_SECRET_KEY from the environment or ../.env.server.local.
"""
from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import tempfile
import time
import traceback
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv

from .pipeline import analyze, merge

POLL_SEC = 8
ROOT = Path(__file__).resolve().parents[2]
_stop = False


def _client():
    from supabase import create_client

    load_dotenv(ROOT / ".env.server.local")
    load_dotenv(ROOT / ".env.local")
    url = os.environ.get("SUPABASE_URL") or os.environ.get("EXPO_PUBLIC_SUPABASE_URL")
    key = os.environ.get("SUPABASE_SECRET_KEY")
    if not url or not key:
        raise SystemExit("Set SUPABASE_URL and SUPABASE_SECRET_KEY (see .env.example).")
    return create_client(url, key)


WORKER_ID = "seam-vision"
HEARTBEAT_EVERY_SEC = 5.0
_last_beat = 0.0


def heartbeat(sb, status: str = "idle", force: bool = False) -> None:
    """Tell the app this worker is alive. Throttled; never raises (a missed beat is harmless)."""
    global _last_beat
    now = time.time()
    if not force and now - _last_beat < HEARTBEAT_EVERY_SEC:
        return
    _last_beat = now
    try:
        queued = sb.table("vision_jobs").select("id", count="exact").eq("status", "queued").execute().count or 0
        from .engine import pick_device

        sb.table("vision_workers").upsert(
            {"id": WORKER_ID, "last_seen": "now()", "status": status, "queued": queued, "device": pick_device()}
        ).execute()
    except Exception as e:  # noqa: BLE001 — offline blips must not kill the worker
        print(f"heartbeat failed: {e}", flush=True)


NETWORK_RETRY_MAX_SEC = 600  # keep retrying essential calls for up to 10 minutes


def retry(fn, what: str, max_total_sec: float = NETWORK_RETRY_MAX_SEC):
    """
    Run `fn` until it succeeds, backing off 2 s, 4 s … 60 s. Wi-Fi blips and DNS hiccups are
    normal on a laptop; they must never crash the worker or waste a finished analysis.
    Gives up (re-raises) after `max_total_sec` or when the worker is asked to stop.
    """
    delay, waited = 2.0, 0.0
    while True:
        try:
            return fn()
        except Exception as e:  # noqa: BLE001 — network errors come in many types
            if _stop or waited >= max_total_sec:
                raise
            print(f"{what} failed ({type(e).__name__}: {str(e)[:80]}); retrying in {delay:.0f}s", flush=True)
            _nap(delay)
            waited += delay
            delay = min(60.0, delay * 2)


def _update(sb, job_id: str, **fields: Any) -> None:
    """Best-effort progress update: a failed one is skipped, never fatal."""
    try:
        sb.table("vision_jobs").update({**fields, "updated_at": "now()"}).eq("id", job_id).execute()
    except Exception as e:  # noqa: BLE001
        print(f"progress update skipped ({type(e).__name__})", flush=True)
    heartbeat(sb, "busy")


def _update_essential(sb, job_id: str, **fields: Any) -> None:
    """Status changes that must land (done / error): retried until the network is back."""
    retry(lambda: sb.table("vision_jobs").update({**fields, "updated_at": "now()"}).eq("id", job_id).execute(), "status update")


def _claim(sb) -> Optional[dict]:
    res = sb.table("vision_jobs").select("*").eq("status", "queued").order("created_at").limit(1).execute()
    if not res.data:
        return None
    job = res.data[0]
    # Only claim it if nobody else did in the meantime.
    claimed = sb.table("vision_jobs").update({"status": "running", "message": "Starting", "updated_at": "now()"}).eq("id", job["id"]).eq("status", "queued").execute()
    return job if claimed.data else None


def _windows_for(segment: dict, windows: Optional[list], duration: Optional[float]) -> Optional[list[tuple[float, float]]]:
    """Match-clock windows → this segment's local seconds."""
    if not windows:
        return None
    off = float(segment.get("offset", 0))
    end = off + (duration or 1e9)
    local = [(max(0.0, w[0] - off), min(end, w[1]) - off) for w in windows if w[1] > off and w[0] < end]
    return local or []


def _valid_path(path: str, user_id: str) -> bool:
    parts = path.split("/")
    return len(parts) == 3 and parts[0] == user_id and parts[2].startswith("seg-") and ".." not in path


def process(sb, job: dict) -> None:
    job_id, user_id, match_id = job["id"], job["user_id"], job["match_id"]
    segments = sorted(job["segments"], key=lambda s: s.get("offset", 0))
    parts = []
    with tempfile.TemporaryDirectory(prefix="seam-vision-") as tmp:
        for n, seg in enumerate(segments):
            path = seg.get("path", "")
            if not _valid_path(path, user_id):
                raise ValueError(f"segment outside the owner's folder: {path}")
            local = Path(tmp) / Path(path).name
            _update(sb, job_id, message=f"Downloading part {n + 1} of {len(segments)}", progress=round(n / len(segments) * 0.95, 3))
            local.write_bytes(retry(lambda path=path: sb.storage.from_("videos").download(path), "video download"))
            windows = _windows_for(seg, job.get("windows"), seg.get("duration"))
            if windows == []:
                continue  # no rallies in this segment

            def progress(p: float, msg: str, n=n) -> None:
                overall = (n + p) / len(segments) * 0.95
                _update(sb, job_id, progress=round(min(0.95, overall), 3), message=f"{msg} (part {n + 1}/{len(segments)})")

            parts.append(analyze(str(local), offset=float(seg.get("offset", 0)), windows=windows, progress=progress))
            local.unlink(missing_ok=True)

    result = merge(parts)
    result["matchId"] = match_id
    out_path = f"{user_id}/{match_id}/vision.json"
    payload = json.dumps(result).encode()
    retry(lambda: sb.storage.from_("videos").upload(out_path, payload, {"content-type": "application/json", "upsert": "true"}), "result upload")
    _update_essential(sb, job_id, status="done", progress=1, message=f"{len(result['bounces'])} bounces analysed", result_path=out_path)


def requeue_orphans(sb) -> int:
    """Jobs left 'running' by a worker that was stopped or crashed go back to the queue."""
    res = sb.table("vision_jobs").update({"status": "queued", "progress": 0, "message": "Restarting after an interruption", "updated_at": "now()"}).eq("status", "running").execute()
    return len(res.data or [])


class KeepAwake:
    """Stop macOS idle-sleeping while a job runs (no-op elsewhere); sleep resumes after."""

    def __enter__(self):
        exe = shutil.which("caffeinate")
        self.proc = subprocess.Popen([exe, "-i"]) if exe else None
        return self

    def __exit__(self, *exc):
        if self.proc:
            self.proc.terminate()
        return False


def _nap(seconds: float) -> None:
    """Sleep in short steps so a stop request is honoured within half a second."""
    end = time.time() + seconds
    while not _stop and time.time() < end:
        time.sleep(0.5)


def _request_stop(*_args) -> None:
    globals()["_stop"] = True


def run(once: bool = False) -> int:
    sb = _client()
    # Ctrl+C in a terminal, or `launchctl` stopping the service: finish cleanly.
    signal.signal(signal.SIGINT, _request_stop)
    signal.signal(signal.SIGTERM, _request_stop)
    n = retry(lambda: requeue_orphans(sb), "startup check", max_total_sec=float("inf"))
    if n:
        print(f"re-queued {n} interrupted job(s)", flush=True)
    print("Seam Vision worker ready — waiting for jobs (Ctrl+C to stop)", flush=True)
    heartbeat(sb, "idle", force=True)
    while not _stop:
        try:
            job = _claim(sb)
        except Exception as e:  # noqa: BLE001 — offline: wait and look again, never crash
            print(f"can't reach Supabase ({type(e).__name__}); checking again shortly", flush=True)
            _nap(POLL_SEC * 2)
            continue
        if job is None:
            heartbeat(sb, "idle")
            if once:
                return 0
            _nap(POLL_SEC)
            continue
        heartbeat(sb, "busy", force=True)
        print(f"job {job['id']} for match {job['match_id']}", flush=True)
        try:
            with KeepAwake():
                process(sb, job)
            print("  done", flush=True)
        except Exception as e:  # report every failure back to the app, keep serving other jobs
            traceback.print_exc()
            try:
                _update_essential(sb, job["id"], status="error", message=str(e)[:480])
            except Exception:  # noqa: BLE001 — still offline: it is re-queued at next start
                print("could not report the error; the job will be retried after a restart", flush=True)
        heartbeat(sb, "idle", force=True)
    return 0
