import math

import numpy as np
import pytest

from seam_vision.geometry import (
    HALF_LENGTH,
    HALF_SINGLES,
    SERVICE_FROM_NET,
    apply_h,
    metres_to_ref,
    rally_call,
    ref_to_metres,
    ref_to_metres_matrix,
    serve_call,
)
from seam_vision.pipeline import _fill_gaps, _frame_windows, _is_racket_hit, _speed_kmh, merge


def test_reference_court_maps_to_itf_metres():
    # Corners of the singles court and the net land where the ITF says they should.
    assert ref_to_metres(423, 561) == pytest.approx((-HALF_SINGLES, -HALF_LENGTH), abs=0.02)
    assert ref_to_metres(1242, 2935) == pytest.approx((HALF_SINGLES, HALF_LENGTH), abs=0.02)
    assert ref_to_metres(832.5, 1748)[1] == pytest.approx(0, abs=1e-9)
    assert ref_to_metres(832, 1110)[1] == pytest.approx(-SERVICE_FROM_NET, abs=0.02)
    x, y = metres_to_ref(1.5, -3.0)
    assert ref_to_metres(x, y) == pytest.approx((1.5, -3.0))
    assert apply_h(ref_to_metres_matrix(), 423, 561) == pytest.approx((-HALF_SINGLES, -HALF_LENGTH), abs=0.02)


def test_rally_calls_with_line_and_ball_radius():
    assert rally_call(0, 5).call == "in"
    assert rally_call(0, -12.5).call == "out"
    assert rally_call(HALF_SINGLES + 0.5, 0).call == "out"
    on_line = rally_call(HALF_SINGLES + 0.02, 3)  # ball overlapping the line is in, but close
    assert on_line.call == "close" and on_line.margin_m > 0
    assert rally_call(HALF_SINGLES + 0.5, 0, doubles=True).call == "in"


@pytest.mark.parametrize(
    "server_near,deuce,x,y,expected",
    [
        (True, True, -2.0, -3.0, "in"),  # near server, deuce court -> far box on the left (-x)
        (True, True, 2.0, -3.0, "out"),  # wrong box
        (True, False, 2.0, -3.0, "in"),  # ad court -> far box on the right
        (False, True, 2.0, 3.0, "in"),  # far server, deuce -> near box on +x (mirrored)
        (False, False, -2.0, 3.0, "in"),
        (True, True, -2.0, -7.5, "out"),  # long
        (True, True, -2.0, 2.0, "out"),  # did not clear the net side
    ],
)
def test_serve_boxes(server_near, deuce, x, y, expected):
    assert serve_call(x, y, server_near, deuce).call == expected


def test_fill_gaps_interpolates_short_dropouts_only():
    track = [(0.0, 0.0), (None, None), (None, None), (3.0, 3.0)] + [(None, None)] * 7 + [(10.0, 10.0)]
    out = _fill_gaps(track, max_gap=5)
    assert out[1] == pytest.approx((1.0, 1.0)) and out[2] == pytest.approx((2.0, 2.0))
    assert out[5] == (None, None)  # 7-frame gap left alone


def test_frame_windows_pad_merge_and_clip():
    assert _frame_windows(None, 30, 300) == [(0, 300)]
    assert _frame_windows([(2, 4), (4.5, 6), (9, 20)], 30, 300) == [(30, 210), (240, 300)]
    assert _frame_windows([(5, 5)], 30, 300) == []


def _player(t, near_box):
    return {"t": t, "near": (2.0, 11.5), "far": None, "nearBox": near_box, "farBox": None}


def test_racket_hit_vs_real_bounce():
    box = [0.60, 0.62, 0.65, 0.81]  # player silhouette (normalised)
    hip = {"t": 6.07, "img": [0.68, 0.70], "court": [3.4, 8.9]}  # beside the player at hip height
    feet = {"t": 6.07, "img": [0.68, 0.805], "court": [3.4, 11.0]}  # level with the feet
    far_away = {"t": 6.07, "img": [0.30, 0.70], "court": [-2.0, 8.0]}
    players = [_player(6.0, box)]
    assert _is_racket_hit(hip, players)
    assert not _is_racket_hit(feet, players)
    assert not _is_racket_hit(far_away, players)
    assert not _is_racket_hit(hip, [_player(7.0, box)])  # too far apart in time


def test_speed_uses_hitter_position_and_rejects_nonsense():
    bounce = {"t": 2.0, "court": [0.0, -6.0]}
    players = [{"t": 1.2, "near": (0.0, 12.0), "far": None}]
    s = _speed_kmh(bounce, [1.2], players)
    assert s["distanceM"] == pytest.approx(18.0) and s["kmh"] == pytest.approx(18 / 0.8 * 3.6, abs=0.1)
    assert _speed_kmh(bounce, [1.95], players) is None  # 18 m in 0.05 s: impossible
    assert _speed_kmh(bounce, [], players) is None


def test_merge_combines_segments():
    part = {"court": {"x": 1}, "ball": [[0, 0.1, 0.2]], "bounces": [{"t": 1}], "hits": [0.5], "players": [], "source": {"offset": 0}, "stats": {"processingSec": 2, "ballVisiblePct": 90}}
    m = merge([part, {**part, "court": None, "source": {"offset": 120}}])
    assert m["court"] == {"x": 1} and len(m["bounces"]) == 2 and m["stats"]["processingSec"] == 4
    assert merge([])["bounces"] == []


def test_worker_windows_and_path_validation():
    from seam_vision.worker import _valid_path, _windows_for

    seg = {"offset": 120, "path": "u/m/seg-1.mp4"}
    assert _windows_for(seg, None, 120) is None
    assert _windows_for(seg, [[100, 130], [150, 160], [300, 310]], 120) == [(0.0, 10.0), (30.0, 40.0)]
    assert _windows_for(seg, [[10, 20]], 120) == []
    assert _valid_path("u1/m1/seg-0.mp4", "u1")
    assert not _valid_path("u2/m1/seg-0.mp4", "u1")
    assert not _valid_path("u1/../x/seg-0.mp4", "u1")
    assert not _valid_path("u1/m1/vision.json", "u1")


def test_attribute_shots_drops_bounce_sounds_and_assigns_sides():
    from seam_vision.pipeline import attribute_shots

    # Identity-ish homography on normalised coords: court y = (ny - 0.5) * 24 (near half at the bottom).
    img_to_m_work = np.array([[1 / 1280 * 10, 0, -5], [0, 1 / 720 * 24, -12], [0, 0, 1]])
    bounces = [{"t": 2.0}]
    ball = [[1.0, 0.5, 0.8], [2.0, 0.5, 0.3], [3.0, 0.5, 0.2]]
    shots = attribute_shots([1.0, 2.05, 3.0, 9.0], bounces, ball, img_to_m_work, [])
    assert [s["t"] for s in shots] == [1.0, 3.0, 9.0]  # 2.05 is the bounce sound
    assert shots[0]["side"] == "near" and shots[1]["side"] == "far"
    assert shots[2]["side"] is None  # no ball nearby, no players


def test_attribute_shots_falls_back_to_nearest_player():
    from seam_vision.pipeline import attribute_shots

    players = [{"t": 1.0, "nearBox": [0.4, 0.7, 0.5, 0.95], "farBox": [0.45, 0.1, 0.5, 0.25]}]
    shots = attribute_shots([1.0], [], [[1.0, 0.47, 0.18]], None, players)
    assert shots[0] == {"t": 1.0, "side": "far", "source": "player"}


def test_keep_awake_and_requeue(monkeypatch):
    from seam_vision import worker

    started, stopped = [], []

    class FakeProc:
        def __init__(self, args):
            started.append(args)

        def terminate(self):
            stopped.append(True)

    monkeypatch.setattr(worker.shutil, "which", lambda name: "/usr/bin/caffeinate")
    monkeypatch.setattr(worker.subprocess, "Popen", FakeProc)
    with worker.KeepAwake():
        pass
    assert started == [["/usr/bin/caffeinate", "-i"]] and stopped == [True]

    class Q:
        def __init__(self):
            self.calls = []

        def table(self, name):
            self.calls.append(("table", name))
            return self

        def update(self, fields):
            self.calls.append(("update", fields["status"]))
            return self

        def eq(self, col, val):
            self.calls.append(("eq", col, val))
            return self

        def execute(self):
            return type("R", (), {"data": [{"id": "a"}, {"id": "b"}]})()

    q = Q()
    assert worker.requeue_orphans(q) == 2
    assert ("update", "queued") in q.calls and ("eq", "status", "running") in q.calls


def test_retry_survives_network_blips(monkeypatch):
    from seam_vision import worker

    monkeypatch.setattr(worker, "_nap", lambda s: None)
    calls = {"n": 0}

    def flaky():
        calls["n"] += 1
        if calls["n"] < 3:
            raise ConnectionError("nodename nor servname provided")
        return "ok"

    assert worker.retry(flaky, "test") == "ok" and calls["n"] == 3

    def always_down():
        raise ConnectionError("down")

    with pytest.raises(ConnectionError):
        worker.retry(always_down, "test", max_total_sec=5)


def test_progress_update_failure_is_not_fatal(monkeypatch):
    from seam_vision import worker

    monkeypatch.setattr(worker, "heartbeat", lambda *a, **k: None)

    class Down:
        def table(self, *_):
            raise ConnectionError("offline")

    worker._update(Down(), "job", progress=0.5)  # must not raise


def test_frame_stride_keeps_30fps_and_halves_60fps():
    from seam_vision.engine import frame_stride

    assert frame_stride(25.0) == 1
    assert frame_stride(29.97) == 1
    assert frame_stride(59.94) == 2
    assert frame_stride(120.0) == 4


class _FakeStorage:
    """Stands in for supabase.storage: a dict of path → bytes, recording deletions."""

    def __init__(self, files):
        self.files = dict(files)
        self.removed = []
        self.downloads = 0

    def from_(self, _name):
        return self

    def download(self, path):
        self.downloads += 1
        if path not in self.files:
            raise FileNotFoundError(path)
        return self.files[path]

    def remove(self, paths):
        self.removed += paths
        for p in paths:
            self.files.pop(p, None)


def _client(files):
    class Client:
        storage = _FakeStorage(files)

    return Client()


CHUNKS = ["u/m/seg-0.mp4.part-000", "u/m/seg-0.mp4.part-001"]


def test_download_segment_concatenates_chunks_in_order(tmp_path):
    from seam_vision.worker import download_segment

    sb = _client({CHUNKS[0]: b"abc", CHUNKS[1]: b"def"})
    out = tmp_path / "seg-0.mp4"
    download_segment(sb, CHUNKS, out, cache=tmp_path / "cache")
    assert out.read_bytes() == b"abcdef"
    assert sb.storage.removed == []  # backed-up recordings stay in the cloud


def test_ephemeral_chunks_are_deleted_once_safe_and_a_restart_resumes(tmp_path):
    from seam_vision.worker import download_segment

    sb = _client({CHUNKS[0]: b"abc", CHUNKS[1]: b"def"})
    out = tmp_path / "seg-0.mp4"
    download_segment(sb, CHUNKS, out, ephemeral=True, cache=tmp_path / "cache")
    assert sb.storage.removed == CHUNKS and sb.storage.files == {}
    # Restarted worker: the cloud copies are gone, but the received pieces are on disk.
    out.unlink()
    download_segment(sb, CHUNKS, out, ephemeral=True, cache=tmp_path / "cache")
    assert out.read_bytes() == b"abcdef"


def test_waits_for_a_chunk_that_is_still_uploading(tmp_path, monkeypatch):
    from seam_vision import worker

    sb = _client({CHUNKS[0]: b"abc"})
    naps = []

    def nap(sec):
        naps.append(sec)
        sb.storage.files[CHUNKS[1]] = b"def"  # the phone finishes uploading while we wait

    monkeypatch.setattr(worker, "_nap", nap)
    waits = []
    out = tmp_path / "seg-0.mp4"
    worker.download_segment(sb, CHUNKS, out, cache=tmp_path / "c", on_chunk=lambda k, waiting: waits.append((k, waiting)), wait_sec=60)
    assert out.read_bytes() == b"abcdef" and naps and (1, True) in waits


def test_gives_up_on_an_upload_that_never_finishes(tmp_path, monkeypatch):
    from seam_vision import worker

    monkeypatch.setattr(worker, "_nap", lambda sec: None)
    with pytest.raises(TimeoutError):
        worker.download_segment(_client({}), CHUNKS, tmp_path / "x.mp4", cache=tmp_path / "c", wait_sec=10)


def test_chunk_paths_must_stay_in_the_owners_folder():
    from seam_vision.worker import _valid_path

    assert _valid_path("u1/m1/seg-0.mp4.part-003", "u1")
    assert not _valid_path("u2/m1/seg-0.mp4.part-003", "u1")
    assert not _valid_path("u1/m1/../x/seg-0", "u1")


def _cam(dx: float = 0.0, scale: float = 20.0) -> np.ndarray:
    """A pixel→metres homography for a camera whose court sits at offset dx (pixels)."""
    m_to_img = np.array([[scale, 0, 640 + dx], [0, scale, 360], [0, 0, 1.0]])
    return np.linalg.inv(m_to_img)


def test_court_corners_round_trip():
    from seam_vision.pipeline import court_corners_px

    c = court_corners_px(_cam())
    assert np.allclose(c[0], [640 - 5.485 * 20, 360 - 11.885 * 20])


def test_main_view_keeps_the_usual_camera_and_drops_cutaways():
    from seam_vision.pipeline import main_view_samples

    main = [{"t": float(t), "img_to_m": _cam(dx=np.random.uniform(-5, 5))} for t in range(40)]
    cutaways = [{"t": 100.0 + t, "img_to_m": _cam(dx=300 + 40 * t, scale=8)} for t in range(5)]
    kept = main_view_samples(main + cutaways)
    assert [s["t"] for s in kept] == [s["t"] for s in main]


def test_a_phone_bumped_mid_match_keeps_both_positions():
    from seam_vision.pipeline import main_view_samples

    before = [{"t": float(t), "img_to_m": _cam(0)} for t in range(30)]
    after = [{"t": 30.0 + t, "img_to_m": _cam(120)} for t in range(30)]
    assert len(main_view_samples(before + after)) == 60


def test_view_spans_merge_close_sightings_and_drop_glimpses():
    from seam_vision.pipeline import view_spans

    samples = [{"t": t} for t in [0, 1, 2, 3, 10, 20, 21, 22, 23, 24]]
    assert view_spans(samples, duration=30.0) == [(0.0, 3.5), (19.5, 24.5)]
