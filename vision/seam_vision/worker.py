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


CACHE = ROOT / "vision" / ".cache" / "jobs"
UPLOAD_WAIT_SEC = 6 * 3600  # how long to wait for an app that's still uploading a long video
UPLOAD_POLL_SEC = 5.0


def _fetch_chunk(sb, path: str, wait_sec: float, on_wait=None) -> bytes:
    """
    Download one chunk, waiting while it hasn't been uploaded yet. Long imports are analysed
    while the phone is still uploading, so "not there yet" is normal, not an error.
    """
    waited = 0.0
    while True:
        try:
            return sb.storage.from_("videos").download(path)
        except Exception as e:  # noqa: BLE001 — not found yet, or a network blip: both just mean wait
            if _stop or waited >= wait_sec:
                raise TimeoutError("The upload stopped before the end. Open Seam on your phone to finish it, then analyse again.") from e
            if on_wait:
                on_wait()
            _nap(UPLOAD_POLL_SEC)
            waited += UPLOAD_POLL_SEC


def download_segment(sb, chunks: list[str], local: Path, ephemeral: bool = False, cache: Optional[Path] = None, on_chunk=None, wait_sec: float = NETWORK_RETRY_MAX_SEC) -> None:
    """
    Fetch one video into `local`. Long imported videos arrive in byte chunks (each under the
    50 MB storage limit) that are concatenated back into the original file, in order.

    `ephemeral` chunks are deleted from storage as soon as they're safely on this disk, so a
    two-hour match never needs more than a few chunks of cloud storage. Received chunks are kept
    in `cache` until the job ends, so a restarted worker picks up where it left off.
    """
    cache = cache or local.parent
    cache.mkdir(parents=True, exist_ok=True)
    for k, c in enumerate(chunks):
        part = cache / f"{local.name}.part-{k:03d}"
        if not part.exists():
            data = _fetch_chunk(sb, c, wait_sec, on_wait=(lambda k=k: on_chunk(k, waiting=True)) if on_chunk else None)
            tmp = part.with_suffix(".tmp")
            tmp.write_bytes(data)
            tmp.replace(part)  # atomic: a crash never leaves half a chunk that looks complete
            if ephemeral:
                try:
                    sb.storage.from_("videos").remove([c])
                except Exception as e:  # noqa: BLE001 — leftover chunks are only wasted space
                    print(f"could not delete {c} ({type(e).__name__})", flush=True)
        if on_chunk:
            on_chunk(k, waiting=False)
    with open(local, "wb") as out:
        for k in range(len(chunks)):
            out.write((cache / f"{local.name}.part-{k:03d}").read_bytes())


def process(sb, job: dict) -> None:
    job_id, user_id, match_id = job["id"], job["user_id"], job["match_id"]
    segments = sorted(job["segments"], key=lambda s: s.get("offset", 0))
    parts = []
    with tempfile.TemporaryDirectory(prefix="seam-vision-") as tmp:
        for n, seg in enumerate(segments):
            path = seg.get("path", "")
            chunks = seg.get("parts") or [path]
            for p in [path, *chunks]:
                if not _valid_path(p, user_id):
                    raise ValueError(f"segment outside the owner's folder: {p}")
            local = Path(tmp) / Path(path).name
            _update(sb, job_id, message=f"Downloading part {n + 1} of {len(segments)}", progress=round(n / len(segments) * 0.95, 3))

            def on_chunk(k: int, waiting: bool, n=n, total=len(chunks)) -> None:
                if total > 1:
                    what = "Waiting for the upload" if waiting else "Receiving video"
                    _update(sb, job_id, message=f"{what} ({k + 1 if not waiting else k} of {total} pieces)")

            download_segment(
                sb,
                chunks,
                local,
                ephemeral=bool(seg.get("ephemeral")),
                cache=CACHE / job_id,
                on_chunk=on_chunk,
                wait_sec=UPLOAD_WAIT_SEC if seg.get("parts") else NETWORK_RETRY_MAX_SEC,
            )
            windows = _windows_for(seg, job.get("windows"), seg.get("duration"))
            if windows == []:
                continue  # no rallies in this segment

            def progress(p: float, msg: str, n=n) -> None:
                overall = (n + p) / len(segments) * 0.95
                _update(sb, job_id, progress=round(min(0.95, overall), 3), message=f"{msg} (part {n + 1}/{len(segments)})")

            parts.append(analyze(str(local), offset=float(seg.get("offset", 0)), windows=windows, progress=progress))
            local.unlink(missing_ok=True)

    shutil.rmtree(CACHE / job_id, ignore_errors=True)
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
            if _stop:
                # Shutting down mid-job is not a failure: the job is re-queued at the next start
                # and resumes from the chunks already received.
                print("stopped mid-job; it will resume at the next start", flush=True)
                break
            traceback.print_exc()
            shutil.rmtree(CACHE / job["id"], ignore_errors=True)
            try:
                _update_essential(sb, job["id"], status="error", message=str(e)[:480])
            except Exception:  # noqa: BLE001 — still offline: it is re-queued at next start
                print("could not report the error; the job will be retried after a restart", flush=True)
        heartbeat(sb, "idle", force=True)
    return 0
