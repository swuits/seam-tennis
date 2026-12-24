# How accurate is auto-scoring?

Measured, not guessed. This page records what Seam's auto-scorer gets right and wrong on a real,
complete match, and how to repeat the test.

## The test

- **Video:** the 2025 US Open women's final, Sabalenka d. Anisimova 6–3 7–6(3), the official
  full-match upload on the US Open YouTube channel (82 min, downloaded at 480p, 30 fps).
- **Ground truth:** every point of the match as hand-charted by the
  [Match Charting Project](https://github.com/JeffSackmann/tennis_MatchChartingProject)
  (135 points: winner, serve in or out, aces, double faults).
- **Point times:** the chart has no timestamps, so the broadcast scoreboard was read once a second
  with macOS text recognition, and each charted score was matched to the moment it appeared
  (128 of 135 points timed). This is only used to *grade* Seam; the scorer never sees it.
- **What Seam was told:** only what a user types when importing: best of 3, and who served
  first. No rally times, no score, no hints.

Two grades are reported:

1. **What you'd see:** Seam's own score, point by point. One misread point shifts who is
   serving and which end each player is at, so errors can spread.
2. **The vision itself:** the same detected rallies, but Seam is given the true server and ends,
   isolating how well it reads a rally from the video.

## Results

**Short version: on TV broadcast footage, auto-scoring is not reliable yet.** It finds almost every
point, but it picks the right winner only a little more often than a coin would. Treat an
imported broadcast as a draft to check, not a final score.

### Full match, 135 points (December 2026)

| | Actual | Seam (v0.7 worker) | Seam (v0.8 worker) |
|---|---|---|---|
| Final score | 6-3 7-6(3) | 7-5 6-4 | 3-6 6-2 6-3 |
| Real points found (of 123 timed) | — | 83 | **117** |
| Winner right, as you'd see it | — | 33 of 83 (40%) | **70 of 117 (60%)** |
| Winner right, given the true server and ends | — | 37 of 83 (45%) | 60 of 117 (51%) |
| Things scored that weren't points | — | 39 | 56 |
| Aces (P1–P2) | 1–4 | 1–0 | 0–3 |
| Double faults | 2–7 | 2–1 | 12–12 |
| 1st serve in | 65%–58% | 96%–98% | 77%–79% |

"Winner right" uses the scoreboard timings, so each real point is compared with what Seam scored
at that moment. An order-only alignment reports much higher numbers (82% and 91%), but it can
pair points up wherever the winners happen to agree, so it flatters the scorer and isn't used
here.

### Why broadcast footage is hard

- **The camera cuts away.** About 56% of the broadcast is replays, close-ups and crowd shots.
  Seam now finds the main court view and ignores the rest. Replays that use the main view still
  get through, and they make most of the "weren't points" rows.
- **The ball is small.** At 480p the ball is found in about 32% of frames, so many bounces are
  never seen. When Seam sees no bounce it falls back to "last hitter wins" (the `noBounce`
  method), which was right only 16 of 39 times.
- **The audio is busy.** Commentary and crowd noise hide racket sounds, so serves and hits are
  guessed from the ball path alone. That's why double faults are badly over-counted.

### What changed in v0.8 because of this test

Every change was tried on all 135 points first and kept only if it helped:

| Change | Correct winners | Kept? |
|---|---|---|
| v0.7 worker | 40% | — |
| Find bounces on the gap-filled ball path (holes of 1–5 frames bridged) | **60%** | yes |
| …plus drop bounces next to a player's racket | 39% | no, filter removed |
| …plus only count hits where the ball changes direction | 38% | no |
| …plus hits from the ball's path instead of sound | 45% | no |
| Rule based only on the ball's path | 48% | no |

The two biggest jumps came from finding more of the ball, which suggests the next real gain is
better ball detection (higher resolution, a model trained on broadcast tennis), not more scoring
rules.

### What to expect from your own videos

A phone fixed behind the baseline avoids the first and third problems: the whole court is always
in view and there's no commentary. Seam is built for that, but it hasn't been measured against a
hand-charted match yet, so it doesn't have a number on this page. Points Seam is unsure of are
marked **Check this**, and one tap gives a point to the other player.

## Repeat it

```bash
# 1. analyse the video exactly as the worker would
cd vision && .venv/bin/python -m seam_vision analyze match.mp4 --out vision.json
# 2. grade it against the chart (optionally with scoreboard timings)
npx tsx scripts/eval-autoscore.ts vision.json charting-w-points-2020s.csv <match_id> \
  --times truth-times.json --near-start me
```

`--points N` grades a recording that covers only the first N points.
