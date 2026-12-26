# Seam Vision

Ball tracking, court detection, bounce detection and line calls for Seam recordings.
It runs on your Mac (Apple-silicon GPU) as a small worker that picks up analysis jobs queued
from the app.

> **Personal use only.** The ball, court and bounce models come from
> [yastrebksv/TennisProject](https://github.com/yastrebksv/TennisProject) (no license) and
> player detection uses Ultralytics YOLO (AGPL-3.0). `setup.sh` downloads them into
> git-ignored folders. Never commit them or ship them in a public build. See
> `docs/CV-RESEARCH.md` for the permissively licensed swap-ins (WASB, TrackNetV4,
> tennis-court-detector).

## Setup

```bash
cd vision
./setup.sh            # Python 3.12 env, upstream code, model weights, tests
```

## Try it on a video

```bash
.venv/bin/python -m seam_vision analyze match.mp4 --out result.json --render overlay.mp4
```

## Run the worker

As a background service that starts at login, keeps the Mac awake only while it is analysing, and restarts itself if it crashes:

```bash
./service.sh install     # turn on (now + every login)
./service.sh status      # is it running?
./service.sh stop        # stop until next login
./service.sh start       # start again
./service.sh restart     # after updating the code
./service.sh logs        # follow the log (Ctrl+C to quit)
./service.sh uninstall   # stop and remove auto-start
```

Or in the foreground for debugging: `.venv/bin/python -m seam_vision worker` (Ctrl+C to stop).

The worker reads `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from `../.env.server.local`. In the app, matches with video are analysed and scored automatically when they end (or tap **Analyse this match**). The **You** tab shows whether the worker is online. Jobs interrupted by a stop or a restart are re-queued automatically.

## How it works

| Stage | Model / method | Notes |
|---|---|---|
| Court | 14-keypoint CNN + homography | Sampled every 10 s (the camera is fixed); maps pixels to court metres |
| Ball | TrackNet (3-frame heatmap) | fp16 on the Apple GPU, ~19 fps; only rally windows are analysed |
| Bounces | CatBoost on the trajectory | Racket hits are filtered out by the hitter's silhouette (ball above the knees, within reach) |
| Players | YOLO11n, 5 fps | Feet are mapped to the court; used to filter hits and work out shot origins |
| Hits | Audio strike detector | Exact port of the app's `hits.ts` |
| Line calls | ITF geometry | Rally: singles court. Serve: the correct box from the score (in the app). "Close" means within 12 cm |
| Speed | Hitter's feet to bounce ÷ time | Average over the flight; implausible pairings are discarded |

| Scoreboard (TV) | Apple Vision text recognition + a glyph reader trained on the broadcast's own font | Finds the score box by its two stacked rows of player names, reads it once a second. Decoded against the rules of tennis in the app (`src/domain/scoreboard.ts`) |
| Serve speeds (TV) | The stadium's radar display ("99 MPH") | One new reading per serve, so it counts faults; replays of old speeds are filtered out |
| Commentary (TV) | Whisper (`mlx-whisper`, on-device, Apple Silicon) | Only "ace" / "double fault" calls are used, and only to confirm a point that already fits |

The three TV readers run only when a video has a scoreboard; phone recordings skip them. See
[docs/AUTOSCORE-ACCURACY.md](../docs/AUTOSCORE-ACCURACY.md) for what they achieve on a real final.

Measured on a 1080p broadcast clip: ball found in 93.9% of frames, court keypoints within a few
pixels, 4/4 real bounces kept and 1 false bounce (a racket hit) removed.

## Tests

```bash
.venv/bin/python -m pytest -q
```
