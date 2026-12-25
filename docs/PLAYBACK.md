# Reviewing a match

How the review screen plays, scrubs and draws over a recording, and how fast it is.

| File | What it does |
|---|---|
| `src/domain/playback.ts` | Moments to jump to, snapping, which frame to load ahead, "latest seek wins" (pure) |
| `src/domain/overlay.ts` | Bounce calls, ball trail, when court lines may show (pure) |
| `src/domain/highlights.ts` | Which points are highlights, why, and which fit in a given time (pure) |
| `src/features/review/segmentDeck.ts` | Two players acting as one continuous video. No React; tested with fake players |
| `src/features/review/useSegmentPlayer.ts` | Connects the deck to expo-video |
| `src/features/review/Scrubber.tsx`, `Timeline.tsx` | The match strip and the rally close-up |
| `src/features/review/ReviewOverlay.tsx`, `useVision.ts` | Draws the analysis, frame by frame |

## Highlights

A point is a highlight when it is a match, set or break point, an ace, a winner, or a rally of 9 or
more shots. The weights that rank them are judgement calls, not something measured. An automatic guess
marked "Check this" doesn't count as a winner or an ace. Rallies are cut to their last 25 seconds.
Choosing "Highlights" on the review screen plays them back to back. `pickHighlights` keeps the best that
fit a length, in playing order; exports use it.

## Exports

"Make a video" on the review screen (`src/features/export/`) makes a 1080x1920 clip of up to 60 s for
TikTok and Reels, or 1920x1080 of up to 10 minutes for YouTube, on the device; nothing is uploaded.
`src/domain/exportPlan.ts` decides the cuts, framing and captions. The renderers only carry it out:

- Browser: `renderer.web.ts` (mediabunny). Checked on real files by `e2e/export.spec.ts`.
- iPhone: `modules/seam-export` (AVFoundation). `node modules/seam-export/checks/run.mjs` runs its core on
  a Mac. The whole module compiles in the app (`build-18`), but **nothing has run on an iPhone yet.**
- Android: `modules/seam-export/android` (Media3, the same version as expo-video). The renderer compiles
  against the real libraries; **the wrapper has not been compiled and none of it has ever run.** Its bars
  are plain black.

The card is hidden in builds that don't contain a renderer.

## What a coach sees

A share link (`src/app/share/[token].tsx`, `src/features/share/sharedVideo.ts`) uses the same player.
The ball trail, bounces and court lines come from the analysis file the server signs along with the
video; if it is missing or broken, the video plays without them. `/share/<token>?t=83.5` opens at that
moment. Notes are labelled with the point and score they belong to (`momentLabel`).

A recording with a part over the 50 MB upload limit, such as an imported match, can't be backed up as it
is. For those the match screen offers "Make coach video" (`src/features/share/coachCopy.ts`): the points
only, at 720p and 2 Mbit/s, about 16 MB per minute of play, made on the device with the export renderer
and uploaded as `coach-<n>.mp4`. `match.coachCopy` holds each file's place on the match clock and is set
only once every file is up. The share endpoint plays it when the full video isn't backed up. It counts
towards the storage budget, and stops if Seam is closed.

"Hold to turn off link" on the match screen calls Data's `revokeShareLink`. Video addresses a viewer has
already loaded keep working until they expire, at most an hour later.

## Why two players

A recording is many one-minute parts. With one player, going to another part means loading a video.
The deck keeps a second, hidden player paused on the frame most likely to be wanted next
(`predictNext`): the next point, or the start of the next part when playback is within 4 s of it.
Going there swaps the two. If the guess is wrong, the current picture stays up until the new one is ready.

Rules that are easy to break:

- **Don't re-render `<VideoView>` on the web.** expo-video 58 writes `src` again on every render, which
  restarts a video whose source has changed. `StageVideo` is memoised for this reason.
- **Give up a hidden player's old frame before loading into it**, or a jump can bring it on screen just
  as its video is replaced.
- **On the web, `replaceAsync` returns before the video has loaded and starts it playing.** The deck
  pauses it, and `frameReady.web.ts` asks the `<video>` element when its frame is ready.

## Measurements

`scripts/bench-review.mjs` drives the real web build in Chromium and times from pressing "Next point"
until the right frame is on screen. Measured December 2026 on an Apple-silicon Mac, 36 jumps, four
60 s 960×540 parts, 1 s of watching between jumps. "Streaming" adds 120 ms per request and caps the
connection at 20 Mbit/s, like a coach opening a share link.

| Median (worst) | Before | Now |
|---|---|---|
| Streaming, same part | 228 ms (454) | 11 ms (17) |
| Streaming, another part | 510 ms (578) | 13 ms (15) |
| On device, same part | 43 ms (116) | 11 ms (17) |
| On device, another part | 79 ms (188) | 12 ms (13) |
| Jumps to another part that then restarted from its beginning | 6 of 6 | 0 of 6 |

What these numbers don't cover:

- **Only Chromium on a Mac was measured**, not an iPhone or Safari. The app on iPhone uses AVPlayer, so
  its times will differ.
- They are for jumps the deck predicted. A jump somewhere else in another part still has to load it
  (about half a second when streaming).
- Playing on from one part into the next still pauses the picture for about 150–185 ms.

To repeat it (clips are never committed):

```bash
for i in 0 1 2 3; do ffmpeg -f lavfi -i "testsrc2=s=960x540:r=30:d=60" -f lavfi -i "sine=f=$((300+i*100)):d=60" \
  -vf "hue=h=$((i*80))" -c:v libvpx -deadline realtime -cpu-used 8 -b:v 2M -g 60 -c:a libopus /tmp/clips/part$i.webm; done
npm run build:web
node scripts/bench-review.mjs /tmp/clips            # on device
node scripts/bench-review.mjs /tmp/clips --remote   # streaming
```
