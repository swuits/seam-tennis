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
