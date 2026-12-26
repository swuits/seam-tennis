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
  (128 of 135 points timed). This was used only to *grade* the ball-tracking scorer, which never
  saw it. Since v0.9 Seam reads the scoreboard itself, from the video, as any user's import would.
  Its points then line up one-to-one with the chart, and each is compared in order.
- **What Seam was told:** only what a user types when importing: best of 3, and who served
  first. No rally times, no score, no hints.

Two grades are reported:

1. **What you'd see:** Seam's own score, point by point. One misread point shifts who is
   serving and which end each player is at, so errors can spread.
2. **The vision itself:** the same detected rallies, but Seam is given the true server and ends,
   isolating how well it reads a rally from the video.

## Results

**Short version: on TV broadcasts Seam now reads the match off the screen. It gets every point
and the exact score, and nearly every serve.** Phone recordings have no scoreboard, so they
still rely on ball tracking (older table below).

### Full match, 135 points, read from the broadcast (v0.9 worker, December 2026)

| | Actual | Seam |
|---|---|---|
| Final score | 6-3 7-6(3) | **6-3 7-6(3)** |
| Points found | 135 | **135** |
| Winner of each point | — | **135 of 135 (100%)** |
| Games won, and who won each game | 13–9 | **13–9, every game right** |
| Points won | 76–59 | **76–59** |
| Break points won | 5/6 – 4/7 | **5/6 – 4/7** |
| Return points won | 34/66 – 27/69 | **34/66 – 27/69** |
| First serve, second serve or double fault, per point | — | **121 of 127 read (95%)**; 8 never on screen, left blank |
| 1st serves in | 45/69 – 38/66 (65%–58%) | 40/63 – 35/64 (63%–55%) |
| 1st serve points won | 27/45 – 22/38 | 24/40 – 18/35 |
| 2nd serve points won | 15/24 – 10/28 | 13/23 – 12/29 |
| Double faults | 2–7 | 2–6 (8 of 9 found, none invented) |
| Aces | 1–4 | **0–0: not solved yet** |

Seam was told only the format and who served first. Nothing it used came from the chart.

**How:**
1. **The scoreboard.** The worker finds the score box (two stacked rows of player names) and reads
   it once a second. Text recognition drops lone digits, so the digits come from a small reader
   trained on the broadcast's own font, using frames where Apple's text recognition got a token
   right as examples.
2. **Decoding.** The readings are decoded against the rules of tennis: the most likely sequence of
   real scores that explains all of them. Dropped digits, stray glyphs, and other graphics covering
   the box (a seeded-player panel once added two phantom points) don't move it. The final point is
   never shown, because the box disappears at match point, so it is inferred when the video runs
   on without the box while one player holds match point.
3. **Serve speeds.** The stadium's radar display changes once per serve, faults included. Each
   reading is placed in the point its serve belongs to. After a double fault the broadcast cuts to
   replays, so the second serve's speed shows up only after the score has changed. Replays also put
   old speeds back on the board, and those are filtered out. A lone reading far below the player's
   usual second-serve speed means the fault went unseen.
4. **Double faults.** A second serve the server lost, with no reply heard and either an immediate
   camera cut or a score change within 3 seconds. A rally, even a one-shot return winner, stays on
   the main camera for longer.

**What's still wrong.**
- **Aces.** An ace (the receiver never touches the ball) and a return the receiver barely touches
  look and sound almost the same on TV footage. Four ways of telling them apart were tried and
  measured on this match, and none is good enough to ship. So Seam reports no aces rather than
  wrong ones:
  - **Racket sounds after the serve.** Returns are rarely audible under crowd and commentary noise;
    the real aces fell in the middle of the returned serves.
  - **The commentary,** transcribed on-device with Whisper. The commentators never said "ace" in
    this match.
  - **The ball's path at 480p.** The ball is found in only about a third of frames.
  - **The ball's path at 720p60,** around every candidate serve, testing "served in, never comes
    back over the net". Only 1 of the 5 aces passed, and more than 20 returned serves wrongly
    passed too, because the tracker loses the ball or jumps to other objects. That is a limit of
    the ball-tracking model on broadcast footage, not just resolution.
- **Serves.** 6 points have the wrong serve type, mostly a misread or a missed speed reading. On 8
  more, the speed display was never on screen, so Seam leaves the serve blank instead of guessing.

What would solve aces: a ball detector trained on broadcast tennis that keeps the ball through the
return (TrackNet loses it), or a broadcaster's own data feed.

### Ball tracking only (no scoreboard: what a phone recording gets)

#### Full match, 135 points, ball tracking (v0.7/v0.8 worker)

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

### Phone recordings (a SwingVision export of a real club match, December 2026)

The case Seam is built for: a phone behind the baseline. The test video is an export from
SwingVision, which draws its own scoreboard on the picture. Seam's scoreboard reader decodes that
board, giving every point of the match as ground truth (2-6 6-1, then a 10-3 match tiebreak).
The graphics were then blacked out and Seam scored the clean picture from ball tracking alone.
First 8 minutes, 46 points:

| | Before | Now |
|---|---|---|
| Real points found | 4 of 46 | **35 of 46** (18 extra) |
| Winner right, of the points found | 3 of 4 | 19 of 35 (54%) |

- **Why points were missed.** An export removes the dead time between points, so finding rallies
  by the quiet between them (sound) can't work: the whole video is one long rally. The worker
  now finds the video's hard cuts (`vision/seam_vision/cuts.py`). When a video cuts at least every
  45 seconds it's an export, each stretch between cuts is a candidate point, and a stretch that
  is only a fault is joined to the next one as its second serve.
- **Why winners are still a coin flip.** The ball is tracked well from this angle (78% of
  frames), but deciding who won a rally from a flat 2D track isn't reliable. The near player is
  mostly below the frame, the bounce detector fires on tosses and balls in the air, and the
  hitter is guessed. Filtering bounces to the court didn't help (it went from 19 to 15 of 35).
  SwingVision tracks the ball in 3D and tracks both players. That, plus a fixed record of who is
  at which end, is what this needs next.

### 3D ball flights (in progress)

SwingVision's advantage is tracking the ball in 3D, so Seam now has the pieces for that:
- **Camera calibration** (`src/domain/camera.ts`) works the full camera out from the court lines
  alone. It is exact on simulated cameras, and believable on the real ones: the phone above sits
  about 6.4 m behind the baseline, 4.5 m up, with an 82° field of view; the US Open camera 29 m
  from the net, 10 m up.
- **Flight fitting** (`src/domain/flight.ts`) fits each ball flight's start and velocity (gravity
  plus air drag) to the 2D track and reads hits, bounces and net balls from the chain. On a
  simulated phone rally it finds the serve, the bounces, and where the last ball landed.

What it doesn't do yet: on the real phone video the track breaks into about 150 "flights" a
minute, against about 30 real shots. The tracker's detections jump between the ball, balls lying
on the court and the next court's ball, and near the camera the ball flies almost straight down
the line of sight. Winners didn't improve (20 of 36), so it isn't used for scoring.

**Track clean-up, measured (December 25).** Same 8 minutes, graded with a fairer test: each
rally is judged with the *true* server and ends (from the decoded overlay), so one wrong or extra
point can't flip the rest of the set. On that test the 2D scorer gets **23 of 35 (66%)**; the
19 of 35 above loses 4 more to that knock-on effect, which is its own problem (below).

| Tried | Flights/min | Rally winner (true server and ends) |
|---|---|---|
| 2D bounces and sound (what scoring uses) | | **23 of 35** |
| 3D, raw track | 149 | 23 of 36 |
| 3D, cleaned track (`src/domain/track.ts`) | 103 | 23 of 36 |
| + spin, + shots pinned to the players' positions | 107 | 19 of 36 |

- **What the clean-up found.** About 20% of the "ball" positions the worker returned were not
  sightings at all: short gaps are filled with straight lines (good for drawing the trail), and
  some of those lines bridge to a false detection. The worker now also returns `ballRaw`, the real
  sightings only. Linking sightings into tracklets and dropping still or one-off ones removes
  another fifth.
- **Why 3D still fails here.** Shots *away* from this camera fit well (a serve came out at
  27 m/s, landing just inside the far baseline). Shots *towards* it don't: from 4.5 m up behind
  the baseline, a ball coming at the lens barely changes position in the picture as it nears,
  so its distance (and so its speed) is guesswork, and the fit breaks the shot into pieces. Spin
  and player anchors made this worse, so they were taken out again. Doing better needs a second
  cue for depth: the ball's size in the picture (it grows as it nears), a higher camera, or a
  learned 3D model as SwingVision uses.
- **The knock-on problem.** Auto-scoring works out who won from which *end* won the rally, then
  turns that into "you" or "your opponent" using its own running score (serve order, change of
  ends). An extra or missed point flips that for the rest of the set. Telling the two players
  apart by how they look would remove the dependency.

## Repeat it

```bash
# 1. analyse the video exactly as the worker would
cd vision && .venv/bin/python -m seam_vision analyze match.mp4 --out vision.json
# 2. grade it against the chart (optionally with scoreboard timings)
npx tsx scripts/eval-autoscore.ts vision.json charting-w-points-2020s.csv <match_id> \
  --times truth-times.json --near-start me
```

`--points N` grades a recording that covers only the first N points.
