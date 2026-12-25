# Capture: recording a match on a phone

How Seam films a match, why it works this way, and what has and hasn't been measured. How a
recording survives crashes is in [ARCHITECTURE.md](ARCHITECTURE.md#recording-that-survives-capture).

## Status

| Part | iPhone | Android | Web |
|---|---|---|---|
| Recording that survives errors, calls and crashes | built, **not yet run on a phone** | built, not yet run on a phone | tested in a real browser |
| 60 / 120 / 240 fps | built, not yet run on a phone | no (30 fps) | up to 60 fps, if the browser allows |
| Exposure for tennis | built, not yet run on a phone | no (automatic) | no (automatic) |
| Whole-court check | built, not yet run on a phone | level and steady only | tested in a real browser |
| Heat | built, not yet run on a phone | no | no |
| Battery and storage care | built, not yet run on a phone | built, not yet run on a phone | storage; battery where the browser says |
| Live "Who won it?" prompt | no: the camera owns the microphone | no | tested in a real browser |

The iOS module compiles only on a Mac with Xcode (the GitHub workflow). On the development Mac it
has only been checked for syntax.

## Why expo-camera plus a small module

`expo-camera` has no frame-rate or exposure setting. `react-native-vision-camera` 5 has both, but
its open bug [#4209](https://github.com/margelo/react-native-vision-camera/issues/4209) aborts the
app when the camera screen closes, reported on RN 0.88 and iOS 26-27. That is worse than 30 fps.

An `AVCaptureDevice` is shared by the whole app, so `modules/seam-capture` sets the format, frame
rate and exposure on the camera `expo-camera` already has open; Apple documents that the session
then adopts the device's format. If the module is missing or the camera refuses, recording carries
on at the default 30 fps. After two failed parts in a row, the recorder also falls back to it.

Rules that keep this working:
- `CameraView`'s `videoQuality` must never change while mounted: that would reset the format.
- Lens and format change only between parts.

## Quality

| Choice | Size | Bitrate | Part length | Per hour |
|---|---|---|---|---|
| 30 fps | 1280×720 | 2.5 Mbit/s | 60 s | 1.1 GB |
| 60 fps (default) | 1280×720 | 4.5 Mbit/s | 60 s | 2.0 GB |
| 60 fps HD | 1920×1080 | 6 Mbit/s | 60 s | 2.7 GB |
| 120 fps | 1920×1080 | 10 Mbit/s | 36 s | 4.5 GB |
| 240 fps | 1280×720 | 12 Mbit/s | 30 s | 5.4 GB |

Parts are sized to stay under the 50 MB upload limit, and the camera also closes a part at 48 MB.
Before each part the plan is made again: a "serious" heat warning caps it at 60 fps, "critical"
at 30; below 15% battery (not charging), in Low Power Mode, or with under 3 GB free it records at 30.
With under 300 MB free, video stops so the score can still be saved.

## Exposure

Every 2 s, from the camera's own light meter (`src/domain/capture/exposure.ts`):
- **Daylight:** 1/1000 s or faster, 0.4 stops darker than automatic so lines and ball don't burn out.
- **Lamps:** 1/120 s, the fastest shutter that doesn't flicker on 60 Hz mains, with ISO making up
  the light. Slows to one frame's length rather than film in the dark.

Changes are at most 0.7 stops per step. These rules are tested against a simulated camera only.
On 50 Hz mains (Europe, much of Asia) the right shutter is 1/100 s: the code supports it, but
nothing selects it yet.

## Whole-court check

`src/domain/capture/court.ts` finds painted lines in a 640-pixel grey picture and fits the known
court layout to them, rejecting fits no phone behind a baseline could produce. It gives one
instruction at a time and stops looking once the framing is right twice in a row.

Measured on 2026-12-24:

| Test | Result |
|---|---|
| 200 drawn courts (random phone position, 1x and 0.5x lens, tilt, light, noise, shadows, clutter) | court found in 182 (91%) |
| ...of those, advice matches the true corners | 176 (97%) |
| ...wrongly says "whole court in view" | 0 |
| 46 unrelated photos (Wikimedia Commons: buildings, parks, close-ups, other courts) | 0 false courts |
| 8 frames of one broadcast clip, against the Mac's trained court model | corners within 6 px at 1280 px wide, **with the lens limits relaxed**. As shipped it finds no court there, by design: a 25° telephoto from high in a stadium is not a phone on a fence |
| Time per picture | median 80 ms on an M5 Mac; not measured on a phone. Runs in 8 ms slices |

The first 60 drawn courts were also used while tuning; the other 140 were not. **Not measured:**
real phone footage from a fence. Clay with faint lines, wet courts and several courts side by side
are likely to be harder than the drawings.

In 102 of the 200 positions the court could not fit the picture at all. Close to the baseline the
0.5x lens is needed, which is why the button is on the camera picture.

## Point prompt

- Questions queue, oldest first (up to 4): a second rally no longer replaces an unanswered question.
- Each answer shows the score it leads to.
- A double tap scores one point.
- Unanswered for 12 s: one reminder. A late question says how long ago the rally ended.
- Voice: "not a point" dismisses it; a let discards the rally.

## Black screen

"Black screen while recording" on New match (off by default) covers the match in pure black and sets
the brightness to zero 15 s after the last touch. The **Black screen** button on the camera picture
does it at once, whatever the option. On OLED phones black pixels are off. How much battery and heat
it saves has **not been measured**.

- Filming goes on underneath. The tap that wakes the screen does nothing else.
- It is only ever black while video is really being captured. It lights up for a question, a
  warning, an error, a knocked phone, the end of the match, or a camera that stops.
- Locking the phone (side button) is different: iOS stops the camera. The black screen says so.
- Without the option, a hot or low phone still dims after 40 s.

Rules: `src/domain/capture/screenRest.ts`.

## Measured on the web recorder

- Gap between two parts: 60 ms (one measurement, desktop Chrome with a test camera).
- Tab killed 5 s into a part: the video is back in the match when the app reopens, and plays. 20 of 20
  simulated crashes recovered on 2026-12-25, after fixing one that didn't: a tab dying while it finished
  a part could leave pieces that recovery put in place of the good video. Saving is now all-or-nothing.

## Still to do

1. Run it on an iPhone: every row marked "not yet run on a phone", the real gap between parts, and
   battery and heat over a two-hour match.
2. Measure the court check on real fence footage.
3. Live point detection on phones. It needs the microphone while the camera records.
