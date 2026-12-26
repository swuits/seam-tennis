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
            │  replay()                          ▲ mergeRemote (by server revision)
            ▼                                    │
 Scoreboard · Stats · Momentum · Speech     lib/sync ⇄ Supabase (matches, practice_sessions,
                                                        opponents, match_comments)
 Recorder ──► segments (file system / IndexedDB) ──► optional backup ──► Storage bucket "videos"
```

### Timing model

Every match has a recording clock: `clockStartMs` is persisted on the match, so the clock survives an app restart. Points store `startT`/`endT` in seconds on that clock. Segments store their `offset` on the same clock. `locate()` maps any match time to a (segment, local time) pair, so playback across segments is seamless (`features/review/segmentDeck.ts`; see [PLAYBACK.md](PLAYBACK.md)).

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
- **`/api/share-video`** is the only place the secret key is used. It looks up one match by token and returns 1-hour signed URLs for its video (or its smaller coach video) and its analysis (`vision.json`). It only signs files directly inside that match's own folder, because the paths come from a record its owner can edit. The share page fetches new URLs every 45 minutes.
- **ffmpeg** on the server accepts real video containers only (`ffmpegArgs`), not playlists that could point at other files.
- **Limits per account** (`20261225090000_abuse_limits.sql`): 4 MB per record, 100 MB per table, 10 waiting and 50 daily analyses, 1,000 comments per match. `src/lib/__tests__/security.test.ts` runs the attacks.
- **Content Security Policy** (`vercel.json`): the site only runs its own scripts and only talks to Supabase and Open-Meteo. A new outside service must be added there. `npm run build:web` copies the headers to `dist/serve.json`, so the e2e tests run with them.
- All network input is validated with zod at the boundary, and the client never trusts remote JSON shapes.
- Security headers are set in `vercel.json`: HSTS, nosniff, frame DENY, a strict referrer policy, and a permissions policy that allows camera and microphone only on the same origin.

## Data, sync and accounts

### On the device
Each record is its own entry (`seam2:matches:<id>`, `seam2:sessions:<id>` …) plus one `seam2:core` for settings and sync state (`src/store/recordStorage.ts`). Saving a point writes one match, not everything. Nothing is written before a successful read; a damaged entry is set aside under `seam-damaged:` and the rest still opens. The old single `seam-store-v1` entry is imported once. A second account on the same device gets its own prefix, `seam2@<account>:`.

### Sync (`src/lib/sync.ts`)
Runs on sign-in, every 60 s, and when the app is opened or left. One sync at a time.
1. **Pull** rows with `rev` above the last one seen. `rev` is stamped by the database, so device clocks don't matter and a late offline upload is never skipped.
2. **Push** changed records with the `rev` they were based on (`sync_push`). If the server has a newer one it answers `conflict` and changes nothing; the app merges and tries again.
3. **Merge** (`src/domain/merge.ts`): the newest edit wins, notes and video parts from both sides are kept, and a losing version with real work in it is kept under *Data & privacy*.

A record the server refuses never blocks the others. Deleted records can be restored for 30 days.

### Video budgets
Phone video is about 1.2 GB per hour (calculated from the bitrate). Supabase's free tier holds 1 GB for all users together.

| | Free | Plus (no payments yet) |
|---|---|---|
| Backups kept | 700 MB | 50 GB |
| Pieces in transit to the worker | 283 MB | 283 MB |

- Numbers live in the `plans` table. `entitlements` says who has a paid plan; only the secret key can write it. A store or payment webhook would fill it.
- The upload policy on `storage.objects` enforces the budget. The size isn't known before an upload, so a user can end up one file (50 MB) over.
- The budget is **per user**: two free users with full backups already exceed the 1 GB project.
- `cloudCopy: 'keep'` means the user asked for a backup, or shared the match. Everything else is streamed to the worker and deleted as it is read. Older copies nobody asked for make room, but only if this device holds the whole video.
- `lib/cloud/uploads.ts` has no stored queue. It compares the recordings with the cloud, so it continues after a crash. It waits for Wi-Fi unless the user allows mobile data, and retries with growing waits.
- "Remove from this device" first checks that every part is in the cloud at the same size.
- Deleting a recording deletes its video here and in the cloud. If it was deleted on another device, this device keeps its file for 30 days.

### Account
*Data & privacy* (`src/app/privacy.tsx`) shows sync status, other versions, deleted items, share links and permissions, and can export, erase the device or delete the account. `delete_my_account()` refuses while video is left, because files can only be removed through the Storage API. Signing out affects this device only.

### Release order
1. Apply the migrations in `supabase/migrations/` first. The new app without them pauses sync with a message; nothing is lost.
2. Then deploy the web app and build the phone app (`expo-network` is a native module).
3. Password-reset links need `<web address>/auth` in Supabase's allowed redirect URLs.

### Tests
`src/lib/__tests__/sync.test.ts` and `cloudVideo.test.ts` run the real migrations on Postgres (PGlite) with several simulated devices. File storage itself is simulated.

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
| `src/domain/keepUps.ts` | pure | The keep-ups game on Home: how long each flight lasts and what a tap does |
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

## v0.9 additions: scoring a TV broadcast from the screen

A broadcast prints the score. Reading it beats ball tracking by a mile, so when the worker finds
a scoreboard the app scores the match from it, and keeps ball tracking for phone recordings.

| Module | Kind | What it does |
|---|---|---|
| `vision/seam_vision/ocr.py` | effect | Apple Vision text recognition (macOS) |
| `vision/seam_vision/scoreboard.py` | effect | Finds the score box (two stacked rows of player names) and reads both rows once a second. Digits come from a k-NN glyph reader trained on the broadcast's own font, using frames where Vision read a token cleanly as labels |
| `vision/seam_vision/speedboard.py` | effect | Finds the serve-speed display (a spot where 2–3 digit speeds keep changing) and reads it 4× a second. Each new value is a serve, with the window in which it was struck |
| `vision/seam_vision/commentary.py` | effect | On-device Whisper transcript of the commentary |
| `src/domain/scoreboard.ts` | pure | Viterbi decode of the readings over real score states (the app's scoring engine), forgiving dropped digits, ignoring other graphics, and inferring the unseen match point |
| `src/domain/broadcast.ts` | pure | Point winners from the decode; first/second serve and double faults from the speed readings; aces confirmed by the commentary |
| `src/domain/autoscore.ts` | pure | Uses `scoreBroadcast` first and falls back to ball tracking when there is no scoreboard |

```
video ─► scoreboard.py ─► [t, top tokens, bottom tokens, serving]…  ─┐
      ─► speedboard.py ─► [first seen, mph, last seen before]…       ├─► broadcast.ts ─► points
      ─► commentary.py ─► [t, "Ace down the T!"]…                    ─┘       ▲
                                    scoreboard.ts (Viterbi over legal scores)─┘
```

Worker results are version 2 (`scoreboard`, `speedboard`, `commentary`, `duration` fields);
older results simply lack them.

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

## Analytics and coaching

Everything is worked out from the point list and the Seam Vision result when a screen opens.
Nothing is stored, so correcting a point corrects every number.

```
match.points ──► stats.ts, clutch.ts ─────────────┐
     │                                            ▼
     └─► analytics/evidence.ts ──► insights.ts ──► takeaways + drills
             ▲            └──────► trends.ts ────► recent v earlier matches
vision ──► analytics/shots.ts (whose shot was it?)
```

| Module | Kind | What it does |
|---|---|---|
| `src/domain/analytics/confidence.ts` | pure | Wilson interval, two-rate comparison, median |
| `src/domain/analytics/shots.ts` | pure | Gives each bounce to a player, drops impossible ones, speed/depth/direction |
| `src/domain/analytics/evidence.ts` | pure | Raw counts for one match; counts add up across matches |
| `src/domain/analytics/insights.ts` | pure | One small rule per takeaway, each with counts, certainty and drills |
| `src/domain/analytics/trends.ts` | pure | Recent v earlier matches, allowing for normal match-to-match variation |
| `src/domain/analytics/glossary.ts` | pure | The explanation behind every metric |
| `src/features/analytics/useMatchAnalysis.ts` | hook | Connects the store to the modules above |
| `src/components/analytics/*`, `src/app/analysis/[id].tsx`, `src/app/trends.tsx` | UI | Takeaway cards, bars, shot panel, tap-to-explain rows |

**Adding a metric:** add it to `glossary.ts` first (the type makes the explanation compulsory),
then count it in `evidence.ts`. **Adding a takeaway:** add a rule to `insights.ts`, then run
`scripts/analytics/check-insights.ts` to see whether it holds in matches it hasn't seen.

What has and hasn't been measured: [ANALYTICS-ACCURACY.md](ANALYTICS-ACCURACY.md).
