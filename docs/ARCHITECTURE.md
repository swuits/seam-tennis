# Seam architecture

## Principles

1. **Local-first.** Everything works on court with no signal and no account. The cloud is for backup, sync and sharing.
2. **Event-sourced scoring.** A match is an ordered list of points. The score, stats, momentum and spoken calls are all *derived* by replaying it (`src/domain/scoring.ts`). Editing history is therefore always consistent.
3. **Pure domain core.** `src/domain/**` has no React and no platform APIs. It is unit tested and shared by the app and the server (`api/_lib/core.ts` imports the same detector).
4. **Never lose a recording.** Video is written incrementally (parts of up to 1 minute on phones, 1-second web chunks in IndexedDB) and recovered after crashes (see *Recording that survives* below).

## Data flow

```
 ScoringPad / Voice / PointPrompt
            │  addPoint(winner, details, timing)
            ▼
   Zustand store (persisted: AsyncStorage / localStorage)
            │  replay()                          ▲ applyRemote (last-write-wins)
            ▼                                    │
 Scoreboard · Stats · Momentum · Speech     lib/sync ⇄ Supabase (matches, practice_sessions,
                                                        opponents, match_comments)
 Recorder ──► segments (file system / IndexedDB) ──► optional backup ──► Storage bucket "videos"
```

### Timing model

Every match has a recording clock: `clockStartMs` is persisted on the match, so the clock survives an app restart. Points store `startT`/`endT` in seconds on that clock. Segments store their `offset` on the same clock. `locate()` maps any match time to a (segment, local time) pair, so playback across segments is seamless (`features/review/useSegmentPlayer.ts`).

Point times come from one of three sources, best first:
1. the live detector (web), marked `autoDetected`
2. post-match detection on the recorded audio (phones via `/api/detect-points`, web in-browser)
3. a tap estimate: end = tap − 1 s, start = end − 12 s (bounded by the previous point)

## Security model

- **Row Level Security** on every table: a row is readable and writable only by `user_id = auth.uid()`.
- **Storage:** the private `videos` bucket only accepts paths under `{auth.uid()}/…`. It is limited to 50 MB per object and video MIME types.
- **Share links:** 128-bit random tokens. Anonymous viewers can only call two `SECURITY DEFINER` functions:
  - `get_shared_match(token)` returns the match JSON (minus the token) and its comments.
  - `add_shared_comment(token, t, author, body)` is length-checked and rate-limited to 20 per match per minute.
- **`/api/detect-points`** verifies the caller's JWT, checks with a strict regex that every path is inside the caller's own folder, and downloads *as the user*, so RLS still applies.
- **`/api/share-video`** is the only place the secret key is used. It looks up one match by token and returns 1-hour signed URLs.
- All network input is validated with zod at the boundary, and the client never trusts remote JSON shapes.
- Security headers are set in `vercel.json`: HSTS, nosniff, frame DENY, a strict referrer policy, and a permissions policy that allows camera and microphone only on the same origin.

## Sync

`syncNow()` runs on sign-in, when the app comes to the foreground, and every 60 s:
1. push tombstones (soft delete with `deleted = true`)
2. upsert records changed since `lastSyncAt`
3. pull rows with `updated_at > lastSyncAt` and merge by newest `updatedAt`
4. refresh coach comments for shared matches

## Platform splits

| Concern | Native (iOS/Android) | Web |
|---|---|---|
| Recording | `expo-camera` `recordAsync` in back-to-back parts of up to 60 s, run by `RecordingLoop` | `MediaRecorder` + 1 s chunks to IndexedDB |
| Storage | `expo-file-system` documents dir | IndexedDB (`seam-video`) |
| Live strike detection | — (camera owns the mic) | Web Audio analyser |
| Post-match detection | Vercel function + ffmpeg | In-browser `decodeAudioData` |
| Voice | Apple / Google recognisers | Web Speech API |

Platform files use the `.web.ts(x)` suffix and share a typed interface (`components/recorder/types.ts`).

## v0.7 additions

| Module | Kind | What it does |
|---|---|---|
| `src/domain/lore.ts` | pure | Ball-change schedule (ITF 7/9), match and career stamps, surfaces, umpire microcopy, daily "from the chair" notes |
| `src/domain/rating.ts` | pure | Seam rating: Elo weighted by share of games won, opponents rated by the same matches |
| `src/domain/clutch.ts` | pure | Pressure, deuce, tiebreak, set/match points, bounce-back and clutch index |
| `src/domain/weather.ts` | pure | Open-Meteo URL, response validation (zod), wind/heat read-outs |
| `src/domain/liveScore.ts` | pure | Lock-screen summary of a match (sets, game, status line, short names) |
| `src/lib/weather.ts` | effect | One coarse location fix at match start, then attaches `conditions` to the match; any failure is silent |
| `src/lib/live/scoreActivity.ios.ts` + `LiveScoreLayout.ios.tsx` | effect | Live Activity (Expo Widgets): start, update per point, end; the widget layout is its own file and is only required outside Expo Go; no-op on web/Android |
| `src/components/ui/{FloatingTabBar,ScrollChrome,Screen}.tsx` | UI | Floating pill tab bar shrinking on scroll, ＋ menu, collapsing titles |
| `src/components/tennis/*` | UI | Ticket + barcode, Stamp, Scorecard, Sparkline |

The design system is documented in [DESIGN.md](DESIGN.md).

**Native config.** `expo-widgets` adds an `ExpoWidgetsTarget` app extension at prebuild
(`NSSupportsLiveActivities`, frequent updates on). `expo-location` adds the when-in-use
permission string. Both are lazy-required at runtime, so Expo Go and the web build keep working.

## v0.8 additions: importing a recorded match

| Module | Kind | What it does |
|---|---|---|
| `src/app/match/import.tsx` | UI | Pick a video (Photos/Files, or a file on web), players, first server, format, surface |
| `src/lib/video/pickVideo.ts` | effect | Pickers (Photos exports at 960×540), and reading a video's length when the picker doesn't say |
| `src/lib/importMatch.ts` | effect | Creates the match (`source: 'imported'`), keeps the video in Seam's folder, starts the analysis |
| `src/domain/video.ts` (`chunkRanges`, `chunkPath`) | pure | Splitting a long video into 45 MB byte ranges |
| `src/lib/cloud/videoCloud.ts` (`streamSegment`) | effect | Uploads the chunks, pausing whenever 6 are waiting in storage |
| `src/domain/evaluation.ts`, `scripts/eval-autoscore.ts` | pure / tool | Measures auto-scoring against a hand-charted match ([AUTOSCORE-ACCURACY.md](AUTOSCORE-ACCURACY.md)) |

**Why chunks, and why streaming.** Storage takes at most 50 MB per file and 1 GB in total on
the free tier, and a two-hour match can be several GB. So any video over 50 MB is sent as raw
byte chunks (`seg-0.mp4.part-000`, `-001`…):

```
phone                              Supabase                         Mac worker
  │ insert vision_jobs ────────────► segments: [{path, parts[N],     │
  │   (all N chunk names known)       ephemeral: true}]  ◄── claim ──┤
  │ PUT part-000 ──────────────────► storage ──────── download ─────►│ save to .cache/jobs/<id>/
  │ PUT part-001 ──────────────────►           ◄────── delete ───────┤
  │ (pauses while ≥ 6 parts wait)                                    │ … all parts → join → analyse
```

- The job is queued **before** the upload, listing every chunk name, so the worker can start
  receiving straight away (it waits up to 6 hours for a chunk that hasn't arrived yet).
- The worker deletes each chunk once it is safely on disk (`ephemeral`), and the phone never
  gets more than 6 chunks ahead, so cloud storage use stays under ~300 MB for any length.
- Progress is persisted after each chunk (`VisionEntry.stream`). If the app is closed, the next
  background pass resumes from the next chunk; if the worker restarts, it resumes from the chunks
  already in its cache. A job that ended in the meantime is not resumed.
- No schema change: chunk lists live in the job's existing `segments` JSON. Videos under 50 MB
  (every new recording) still use the normal one-file backup.
- 60 fps video is analysed at every second frame (`engine.frame_stride`), matching the ~30 fps
  the ball and bounce models were trained on and halving the work.

## Recording that survives (capture)

| Module | Kind | What it does |
|---|---|---|
| `src/domain/capture/recordingLoop.ts` | pure | Keeps parts coming: retries failures with growing waits (0.5 s to 8 s, for as long as the match lasts), waits while the app is in the background, starts the next part while the last one saves |
| `src/domain/capture/journal.ts` | pure | Crash journal rules: which leftover file belongs to which part, and whether it can play |
| `src/components/recorder/useRecordingLoop.ts` | effect | Connects the loop to a screen, for both the phone and the web recorder |
| `src/lib/video/activeRecordings.ts` | effect | `flushRecording(id)`: wait for the last part before leaving; part numbers are never reused |
| `src/lib/video/recovery.ts` | effect | `recoverRecordings()`: puts lost parts back into their match |

**Journal.** Before each part, `beginSegment` writes `{ index, offset, startedAt }` (phones:
`seg-N.json` beside the video; web: a `journal:` key in IndexedDB). `recoverRecordings` runs when
the app opens, when it returns to the foreground, before a match starts recording again, and after
a recording screen closes. Any journaled part missing from the match is found, checked and added at
its original place on the clock. It never touches a match that is being recorded, including one in
another browser tab (Web Locks).

**What a crash costs.** Web: about the last second. iPhone: up to about the last 10 s, because iOS
writes the movie in 10-second fragments. Android: the current part, because Android writes a
movie's index only at the end and a file without one can't be played.

**Honest status.** The screen says "Rec" only while video is really being captured. Otherwise it
says "Starting…", "Reconnecting camera…", "Paused" or "Saving…".

Frame rate, exposure, the framing check, heat and battery, and the point prompt are described and
measured in [CAPTURE.md](CAPTURE.md).
