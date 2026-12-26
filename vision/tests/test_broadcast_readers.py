"""Scoreboard and serve-speed readers: the parts that don't need a video or Apple Vision."""
from __future__ import annotations

import cv2
import numpy as np
import pytest

from seam_vision import scoreboard as sb
from seam_vision import speedboard as sp


def test_player_name_strips_seed_and_country() -> None:
    assert sb.player_name("1 SABALENKA") == "SABALENKA"
    assert sb.player_name("8 ANISIMOVA USA") == "ANISIMOVA"
    assert sb.player_name("15 30") is None


def test_looks_like_name_accepts_tv_and_app_scoreboards() -> None:
    assert sb.looks_like_name("1 SABALENKA")
    assert sb.looks_like_name("8 ANISIMOVA USA")
    assert sb.looks_like_name("Jane Player")
    assert not sb.looks_like_name("6 3 40")
    assert not sb.looks_like_name("Topspin Forehand 41 MPH and more words")


def test_ocr_chars_keeps_only_score_characters() -> None:
    assert sb.ocr_chars("→30") == ["3", "0"]
    assert sb.ocr_chars("AD") == ["A", "D"]
    assert sb.ocr_chars("4O") == ["4", "0"]  # letter O read for zero


def _glyph(x: float, w: float = 8, h: float = 14, boxed: bool = False) -> sb.Glyph:
    return sb.Glyph(x, w, h, np.ones(sb.GLYPH * sb.GLYPH, np.float32) / sb.GLYPH, boxed)


def test_group_tokens_joins_close_glyphs_and_splits_columns() -> None:
    # "6", gap, "3", gap, then "1" "5" close together inside the white points box.
    gl = [_glyph(0), _glyph(20), _glyph(40, boxed=True), _glyph(49, boxed=True)]
    assert sb.group_tokens(gl, ["6", "3", "1", "5"]) == ["6", "3", "15"]


def _render(text: str, scale: float = 1.4, thick: int = 3) -> np.ndarray:
    img = np.zeros((40, 40 * len(text)), np.uint8)
    cv2.putText(img, text, (4, 32), cv2.FONT_HERSHEY_SIMPLEX, scale, 255, thick)
    ys, xs = np.nonzero(img)
    return img[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1] > 0


def test_glyph_model_learns_a_font_from_labelled_examples() -> None:
    examples = []
    for d in "0123456789":
        m = _render(d)
        for thick in (2, 3, 4):
            m = _render(d, thick=thick)
            examples.append(sb.Glyph(0, m.shape[1], m.shape[0], sb._normalise(m.astype(np.float32)), False, d))
    model = sb.GlyphModel(k=3).fit(examples)
    queries = [sb.Glyph(0, 1, 1, sb._normalise(_render(d, thick=3).astype(np.float32)), False) for d in "7305"]
    assert model.predict(queries) == ["7", "3", "0", "5"]


def test_font_prior_fills_characters_never_labelled() -> None:
    prior = sb.font_glyphs("0123456789")
    if not prior:
        pytest.skip("no system font available")
    model = sb.GlyphModel().fit([], prior=prior)
    assert model.classes >= set("0123456789")


def _row_image(digits: str, boxed: str = "") -> np.ndarray:
    """A navy score row with white digits, and optionally a white points box with dark digits."""
    h = 96
    img = np.full((h, 900, 3), (90, 30, 20), np.uint8)  # BGR navy
    cv2.putText(img, "SABALENKA", (10, 70), cv2.FONT_HERSHEY_SIMPLEX, 2.0, (255, 255, 255), 5)
    x = 560
    for d in digits:
        cv2.putText(img, d, (x, 72), cv2.FONT_HERSHEY_SIMPLEX, 2.0, (255, 255, 255), 5)
        x += 70
    if boxed:
        cv2.rectangle(img, (x, 12), (x + 110, 84), (255, 255, 255), -1)
        cv2.putText(img, boxed, (x + 10, 72), cv2.FONT_HERSHEY_SIMPLEX, 2.0, (20, 20, 20), 5)
    return img


def test_row_glyphs_finds_games_and_boxed_points() -> None:
    row = sb.row_glyphs(_row_image("63", boxed="15"), x_from=480 // sb.UPSCALE)
    assert len(row.glyphs) == 4
    assert [g.boxed for g in row.glyphs] == [False, False, True, True]
    assert row.icon is False


def test_changes_counts_each_new_speed_once_and_merges_misreads() -> None:
    readings = [(0.0, 100), (0.25, 100), (0.5, 100), (5.0, None), (12.0, 101), (12.25, 104), (12.5, 104), (12.75, 104), (30.0, 88), (30.25, 88)]
    events = sp.changes(readings)
    # 101 is a one-off misread of 104 (never confirmed); 88 is a new serve.
    assert [(t, v) for t, v, _ in events] == [(0.0, 100), (12.25, 104), (30.0, 88)]
    # The 104 was first seen at 12.25, after the 100 was last on screen at 0.5.
    assert events[1][2] == 0.5


def test_changes_does_not_count_the_camera_coming_back() -> None:
    readings = [(0.0, 110), (0.25, 110), (1.0, None), (20.0, None), (25.0, 110), (25.25, 110)]
    assert [(t, v) for t, v, _ in sp.changes(readings)] == [(0.0, 110)]


def test_board_glyphs_reads_the_tallest_run_on_the_dark_panel() -> None:
    img = np.full((200, 400, 3), (140, 60, 30), np.uint8)  # blue wall
    cv2.rectangle(img, (60, 50), (340, 170), (10, 10, 10), -1)  # black panel
    cv2.putText(img, "99", (90, 140), cv2.FONT_HERSHEY_SIMPLEX, 2.6, (255, 255, 255), 7)
    cv2.putText(img, "MPH", (240, 140), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (255, 255, 255), 2)
    glyphs = sp.board_glyphs(img)
    assert len(glyphs) == 2


def test_commentary_segments_keep_time_and_text_and_drop_repeats() -> None:
    from seam_vision.commentary import segments_out

    segs = [
        {"start": 1.0, "text": " Ace! "},
        {"start": 2.0, "text": "Ace!"},  # Whisper repeating itself
        {"start": 3.5, "text": "  "},
        {"start": 4.0, "text": "Double fault."},
    ]
    assert segments_out(segs, offset=100) == [{"t": 101.0, "text": "Ace!"}, {"t": 104.0, "text": "Double fault."}]


def test_label_from_ocr_uses_the_score_after_a_name() -> None:
    gl = [_glyph(200), _glyph(230), _glyph(260), _glyph(290)]
    text = sb.ocr.Text("Jane Player • 6 1 0 3", 1.0, 0.05, 0.6, 0.9, 0.3)
    sb.label_from_ocr(gl, [text], 0.5, 1.0, 400)
    assert [g.label for g in gl] == ["6", "1", "0", "3"]


def test_find_cuts_spots_scene_jumps_not_movement() -> None:
    from seam_vision.cuts import H, W, find_cuts

    rng = np.random.default_rng(0)
    diffs = rng.integers(20, 60, size=300).astype(float)  # players moving: small changes
    diffs[100] = 0.3 * W * H  # a cut
    diffs[220] = 0.25 * W * H  # another
    diffs[150] = 140  # a small bump (camera shake), not a cut
    assert find_cuts(diffs, 30.0) == [round(100 / 30, 3), round(220 / 30, 3)]
