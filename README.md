<p align="center">
  <img src="assets/og-image.png" alt="Seam — Record. Score. Replay every point." width="640" />
</p>

# Seam

**Record your tennis matches and practice, keep score hands-free, and replay every point without the dead time.**
One codebase for **iPhone, Android and the web**, built with Expo (React Native). Accounts, sync and coach sharing run on Supabase. The web app and API are hosted on Vercel.

---

## What it does

| | Feature | Notes |
|---|---|---|
| 🎥 | **Recording in segments** | Video is saved as you play, in 1-minute segments, and the web app also writes every second to disk. The score is saved after every point. If the app closes mid-match, the finished segments and the score are still there. Recovering the unfinished last segment is in progress. |
| 🔊 | **Automatic point detection** | Listens for ball strikes. When the court goes quiet after a rally, Seam asks **"Who won?"**. First-serve faults are folded into the next point. Live in the browser; on phones it runs on the recorded video. |
| 🗣️ | **Voice scoring** | "My point", "their point, unforced error", "fault", "let", "undo". Works on iOS, Android and Chrome/Edge/Safari. |
| 🔔 | **Sounds you can read** | A soft rising note when you win a point, a falling one when you don't, and longer ones for games, sets and the match, so you know the score moved without looking. |
| 🎾 | **Complete tennis scoring** | Deuce/advantage or no-ad, tiebreaks, 10-point match tiebreak, short sets, best of 1/3/5, advantage final set, correct serve rotation and change of ends. |
| 🤖 | **Auto-scoring** | After a match, Seam Vision decides who won each point (ace, double fault, out, net, winner) with a confidence per point. Use its score, or get a second opinion on yours. |
| 📼 | **Import a recording** | Pick a match you filmed (Photos or Files), say who served first, and Seam scores every point from the footage. Long videos go to your Mac in 45 MB pieces that are deleted from the cloud as they arrive, so even a 2-hour match fits the free storage tier. |
| ✏️ | **Edit any point** | The score is never stored, only replayed from the point list, so fixing a wrong call or inserting a forgotten point is always safe. (A top complaint about SwingVision.) |
| 📊 | **Stats** | 1st serve %, points won on 1st/2nd serve, return points, break points won/saved, aces, double faults, winners, forced/unforced errors, longest streak, rally length, time in play. |
| 📈 | **Momentum chart** | Running point difference with set markers, plus a text summary for screen readers. |
| ⏭️ | **Skip dead time** | Replays only the points. Filter to *my winners*, *break/set points*, *long rallies* or *points I lost*. |
| 🔍 | **Line-call review** | Frame-by-frame stepping, 0.25×–2× playback and 2×/3× zoom. |
| ⚡ | **Shot speed** | Mark the contact frame and the bounce frame; Seam estimates the speed off the racket with a ±1 frame range. |
| 📝 | **Coach links** | Share a private link. Your coach watches with the live score overlay and pins notes to exact moments, with no account needed. |
| 🤝 | **Head to head** | Record, sets and your serve/return/break numbers against every opponent. |
| 🏋️ | **Practice mode** | 12 drill templates with targets, big Make/Miss buttons, "in"/"out" by voice, streaks, rolling percentages, optional video. |
| 🎯 | **Weekly goals & streaks** | Minutes on court, matches per week and first-serve target. |
| 🔒 | **Live score on the Lock Screen** | While you score, the match sits on the Lock Screen and in the Dynamic Island (iOS Live Activity via Expo Widgets). |
| 🌬️ | **Court conditions** | Logs temperature and wind when a match starts (Open-Meteo, no key), with a coach's read: "Windy. Shorter toss, more margin." |
| 📈 | **Seam rating** | A personal Elo weighted by games won, like UTR. Opponents get rated too, with an expected split before you play them. |
| 🧊 | **Clutch stats** | Pressure points, deuce points, tiebreak points, set and match points converted or saved, bounce-back rate and a clutch index. |
| 🏷️ | **Stamps** | Bagels, breadsticks, golden sets, love holds, comebacks, saved match points, the surfaces, and a Career Slam. |
| 🎾 | **"New balls, please"** | Called at the right games (after 7, then every 9), never at the start of a tiebreak. |
| ☁️ | **Local-first + sync** | Works fully offline with no account. Sign in to back up video and sync across devices. |

### Accessibility

Accessibility was part of the design from the start:

- Every control has a screen-reader role, label and state (VoiceOver, TalkBack and browser readers). The scoreboard reads as one sentence, not a grid of numbers.
- **Large-button mode** gives 64pt targets and 1.5× scoring buttons. Normal targets are at least 48pt.
- **High-contrast theme** (AAA, black/yellow/cyan) is readable in direct sun. Light and dark themes meet AA.
- You and your opponent are distinguished by **label and position**, never by colour alone.
- **Hands-free play**: voice commands, distinct sounds and haptic feedback for points, games and sets. VoiceOver and TalkBack still hear the full score.
- Respects the system text size, with an option to reduce motion.
- Automated axe (WCAG 2 A/AA) checks run in the E2E suite.

---

## Design

"Centre Court Editorial": a white page, near-black ink, and one optic-yellow accent used the way
a ball is used on a court.

- **One typeface, the system's own.** SF Pro on Apple devices, the platform's sans elsewhere.
  Weight and size set the hierarchy, and titles are two-tone, with the last words in grey
  ("Every point, kept."). There are no text fonts to download.
- **An opening worth watching.** The logo hops, spins as a real 3D ball, bounces on a line and flies
  into the header, in about a second and without ever blocking a tap. A four-step welcome then
  shows where to put the phone and lets you win a match point.
- **Calm motion.** Springs you can interrupt, native push and pop with swipe-back from anywhere on
  the screen, and quick cross-fades between tabs. Reduce Motion is respected throughout.
- **Controls with weight.** Pill buttons sink when touched, ending a match takes a hold, and the
  floating tab bar shrinks as you scroll.
- **True to tennis.** The scoreboard flips its tiles like the hand-turned green boards at
  grass-court tournaments, and each match card is a ticket whose barcode is the match itself: one bar per
  point, tall for the ones you won.

Light, dark and high-contrast themes share the same tokens. See [docs/DESIGN.md](docs/DESIGN.md)
for the full system, its references and before/after screenshots.

| Home | Live | Match | Passport |
|---|---|---|---|
| ![](docs/screens/after/01-home.png) | ![](docs/screens/after/06-live.png) | ![](docs/screens/after/07-match-summary.png) | ![](docs/screens/after/04-you-2.png) |

## Quick start

```bash
npm install
cp .env.example .env.local          # add your Supabase URL + publishable key (optional)
npm run web                         # browser
npm run ios   # or: npm run android # needs a development build (see below)
```

Without Supabase variables, Seam runs fully offline and hides the account features.

### Phones

Seam uses native modules (camera, speech recognition), so it runs in a **development build** rather than Expo Go:

```bash
npx eas-cli@latest build --profile development --platform ios     # or android
npx expo start --dev-client
```

Store builds use `eas build --profile production` and `eas submit`.

### Tests

```bash
npm test               # unit + API tests (Jest)
npm run test:coverage  # with coverage report (80% threshold)
npm run typecheck
npm run build:web && npm run e2e   # Playwright: mobile + desktop, fake camera/mic, axe audits
                       # each checkout gets its own port; set E2E_PORT to choose one
```

---

## How point detection works

```
mic ──► high-pass 1 kHz ──► 10 ms peak envelope ──► adaptive threshold (median + k·MAD)
                                                         │
                                         ball strikes ◄──┘
                                                         │
         group strikes < 4 s apart ──► rally ──► quiet for 4 s ──► "Point over — who won?"
         lone strike + rally within 12 s ──► first-serve fault, merged into the point
```

- **Web:** runs live during recording from the same microphone stream (`src/lib/video/liveAudio.web.ts`).
- **Phones:** the camera owns the microphone while recording. After the match, *Find points in video* sends the backed-up segments to `/api/detect-points`. The server pulls out the audio with ffmpeg and runs the **same** detector code.
- **Tap scoring** is aligned too: each tapped point snaps to the nearest detected rally that ended just before the tap.

The detector is plain TypeScript with no ML model. It is deterministic and covered by tests on synthetic court audio (`src/domain/__tests__/detection.test.ts`). Ball tracking and line calls from video are a separate step, done by Seam Vision (below).

---

## Seam Vision: ball tracking & line calls

A Python worker (`vision/`) runs on your Mac and analyses uploaded matches:
- **TrackNet** ball tracking
- **14-keypoint court detection** with a pixel-to-metre homography
- **Bounce detection**
- **Player tracking**
- **Audio hits**

The app turns the results into line calls (serves are checked against the correct service box), shot and serve speeds, a court placement map, and a live overlay in Review (court lines, ball trail, call chips).

```bash
cd vision && ./setup.sh                    # once
.venv/bin/python -m seam_vision worker     # matches with video are then analysed automatically
```

### Auto-scoring: who won each point

After analysis, **Score from video** decides every point:
- **No score yet:** Seam proposes the full score with a preview, applied with one tap.
- **You already scored it:** Seam gives a second opinion and offers one-tap fixes where it disagrees.

| Seen in the video | Verdict |
|---|---|
| Serve in, not returned | Ace, server wins |
| Two serves outside the box (the receiver never plays it, and the second serve comes after a pause) | Double fault, receiver wins |
| Last ball lands outside the opponent's court | Hitter loses |
| Last ball lands on the hitter's own half | Into the net, hitter loses |
| Last ball lands in, not returned (or bounces twice) | Hitter wins |
| Last landing not seen | Best guess (last hitter wins), flagged for a check |

You and your opponent are told apart from the first server (set at match start) and the first serve's landing half. Seam then follows change of ends through the match. Each point gets a confidence score, and anything under 60% is marked **Check this**. The core rule is adapted from [philippdubach/tennis-vision](https://github.com/philippdubach/tennis-vision) (MIT).

> **How accurate is it?** Measured on a full TV broadcast of the 2025 US Open women's final
> (135 hand-charted points), Seam found 117 of the 123 points that could be timed, but picked the
> right winner on only 60% of them. Broadcast cutaways, a small ball at 480p and commentary all
> hurt. A fixed phone behind the baseline should do better, but that hasn't been measured yet.
> Full results and how to repeat the test: [docs/AUTOSCORE-ACCURACY.md](docs/AUTOSCORE-ACCURACY.md).

The upstream models are **personal use only** and are never committed. See [vision/README.md](vision/README.md) and [docs/CV-RESEARCH.md](docs/CV-RESEARCH.md).

## Project layout

```
src/
  app/                 Expo Router screens (tabs, match, practice, review, share, auth, settings)
  domain/              Pure, tested logic: scoring, stats, speech, voice parsing, detection, video, practice
  features/            Screen-level hooks and composites (live match, review player, sync)
  components/          UI: scoreboard, scoring pad, charts, recorder (native + web), primitives
  lib/                 Platform services: Supabase, auth, sync, video storage, feedback, voice
  store/               Zustand store, persisted locally
  theme/               Design tokens (light / dark / high contrast)
vision/                Seam Vision worker (Python): ball/court/bounce models, line calls, job queue
api/                   Vercel functions (point detection, shared video) + tested core
supabase/migrations/   Schema, RLS policies, share RPCs, storage bucket
e2e/                   Playwright tests
docs/                  Research, architecture, roadmap
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for data flow, security model and sync design, and [docs/RESEARCH.md](docs/RESEARCH.md) for the competitor review behind the feature set.

## Environment variables

| Name | Where | Purpose |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | app + Vercel | Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_KEY` | app + Vercel | Supabase **publishable** key (safe in the client; RLS protects the data) |
| `EXPO_PUBLIC_WEB_URL` | app | Public web URL used by phones for share links and the detection API |
| `SUPABASE_SECRET_KEY` | Vercel only | Used by `/api/share-video` to sign video URLs for share links. Never shipped to clients. |

## License

MIT
