# Seam architecture

## Principles

1. **Local-first.** Everything works on court with no signal and no account. The cloud is for backup, sync and sharing.
2. **Event-sourced scoring.** A match is an ordered list of points. The score, stats, momentum and spoken calls are all *derived* by replaying it (`src/domain/scoring.ts`). Editing history is therefore always consistent.
3. **Pure domain core.** `src/domain/**` has no React and no platform APIs. It is unit tested and shared by the app and the server (`api/_lib/core.ts` imports the same detector).
4. **Never lose a recording.** Video is written incrementally (2-minute native segments, 1-second web chunks in IndexedDB) and recovered after crashes.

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
| Recording | `expo-camera` `recordAsync({ maxDuration: 120 })` loop | `MediaRecorder` + 1 s chunks to IndexedDB |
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
| `src/lib/live/scoreActivity.ios.tsx` | effect | Live Activity (Expo Widgets): start, update per point, end; no-op on web/Android/Expo Go |
| `src/components/ui/{FloatingTabBar,ScrollChrome,Screen}.tsx` | UI | Floating pill tab bar shrinking on scroll, ＋ menu, collapsing titles |
| `src/components/tennis/*` | UI | Ticket + barcode, Stamp, Scorecard, Sparkline |

The design system is documented in [DESIGN.md](DESIGN.md).

**Native config.** `expo-widgets` adds an `ExpoWidgetsTarget` app extension at prebuild
(`NSSupportsLiveActivities`, frequent updates on). `expo-location` adds the when-in-use
permission string. Both are lazy-required at runtime, so Expo Go and the web build keep working.
