# Competitor research (December 2026)

## SwingVision: the benchmark

Feature set, from the App Store listing and release notes:
- Automatic shot tracking: speed, depth, placement, spin; automatic line calls
- Scoreboard on video, highlight trimming / dead-time removal, rally filters, vertical highlights ("Ground Mode")
- Automated stats and weekly goals
- Apple Watch remote: start sessions, challenge line calls with slow-motion replay, HealthKit workouts
- AI coaching ("Swing Intelligence", "Swing Score", Nov 2026)
- USTA Connect: verified NTRP / WTN ratings on profiles
- Pickleball and padel support; Android launched late 2026

## What reviews praise and complain about

**Praise:** automated trimming and stats, useful video feedback, "if you play tennis and don't have this app you're missing out".

**Complaints**, roughly in order of frequency:
1. **Reliability.** Recordings fail or the app crashes mid-match, and the session is lost.
2. **Price.** Pro is about $25–50 a month or about $300 a year, steep for weekly players.
3. **Scores can't be corrected.** Users ask for manual score editing when automatic scoring is wrong.
4. **Lag and missing data**, e.g. stroke speed not shown after updates.
5. **Platform gaps.** iPhone-first for years, and most rivals are still iOS-only.

Other apps (Tennie, Tennis Swing Analyzer, Tennis Coach Plus, Full Court Tennis, Kinovea) focus on stroke analysis or manual video annotation. None combines scoring, recording, detection and coaching across both phone platforms.

## How Seam answers each point

| Gap | Seam |
|---|---|
| Lost recordings | Segmented and chunked recording with crash recovery |
| Price | The core (record, score, stats, replay, practice) is free and works offline |
| Can't fix the score | Event-sourced score: edit, flip, insert or delete any point |
| iOS-first | One codebase for iOS, Android and the web |
| Hands busy | Voice scoring, sound effects, haptics, "who won?" prompt |
| Coaching loop | Share link with timestamped notes and no account needed for the coach |
| Accessibility | Screen-reader-first scoreboard, large buttons, high-contrast theme, hands-free play |

Sources: [SwingVision on the App Store](https://apps.apple.com/us/app/swingvision-tennis-pickleball/id989461317) · [SwingVision Android / AI coaching release](https://insider.fitt.co/press-release/swingvision-launches-ai-coaching-for-tennis-players-and-brings-its-app-to-android/) · [Review aggregate](https://justuseapp.com/en/app/989461317/swingvision-a-i-tennis-app/reviews) · [AppsHunter reviews](https://appshunter.io/ios/app/989461317/reviews) · [Tennis app roundup](https://tennisgearguide.co.uk/best-tennis-apps/)
