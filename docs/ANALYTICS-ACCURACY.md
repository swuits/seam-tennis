# How far can you trust the numbers?

What was measured, what wasn't, and how to repeat it. The test data is the
[Match Charting Project](https://github.com/JeffSackmann/tennis_MatchChartingProject)
(CC BY-NC-SA): professional matches charted by hand. It is used only for checking. No match data and
no professional benchmark is in the app or this repository.

## Results

| Question | Test | Result |
|---|---|---|
| Is the statistics maths right? | Recount 2,048 women's matches, compare with published totals | Serve points, aces, break points, return points: 100% of matches agree. First serves in 99.6%, double faults and unforced errors 98.9% |
| Do takeaways hold up? | 122 players with 10+ matches: find takeaways in half their matches, look in the other half | "Clear": 186 of 196 held (95%). "Worth watching": 84 of 108 (78%). A coin flip would hold about 50% |
| Does Seam invent patterns? | 400 simulated matches between two equal players with no patterns | Fewer than 15% got any "clear" takeaway, counting every rule except double faults (enforced by a test) |
| Does it invent trends? | 500 simulated players whose level never changes, only their opponents | Fewer than 12% are told a number is moving (enforced by a test). A perfect 95% test would say so 5% of the time |
| Does the clutch line overclaim? | 5,310 real player-matches | It makes a claim in 6% of them; the old version did in 63% |
| Are shots given to the right player? | One full club match filmed from behind the baseline: 131 points, server and end checked by eye for each | 506 of 556 shots (91%). The player at each end was settled by 79 serves to 14 |
| Does it guess on bad footage? | The first 65 points of that match with bounce positions shuffled, 300 times | It claimed to know the ends 1% of the time |
| Are bounces in the right place? | The same 65 points against another tracker's court map | Typical gap 0.5 m in rallies, 0.8 m on serves; serve direction agreed 13 of 14 times |

Matches that couldn't be compared were left out of the first row: 279 without full point codes and
333 that were retired or didn't fit a standard format.

## Limits to know about

- **Broadcast video shows no per-player shots.** On the 2025 US Open final only six serves were
  seen clearly, and they split 4 to 2 on who was at which end. Seam wants a lead of three and a 75%
  majority, so it says it doesn't know. Before this check it would have shown a 230 km/h "fastest
  serve"; the stadium radar's highest reading was 187.
- **The phone test is one match, and partly another app's word.** Server, end and side were checked by
  eye. Which player hit each rally ball, positions, speeds and rally lengths were compared with
  another tracker's overlay, which makes mistakes too. The first 30 points were used to fix the
  serve finder; on the 100 whole points after them it got 399 of 441 shots right (90%).
- **About a third of the "bounces" were not bounces:** the toss, a ball in the air, the next court.
  Impossible ones are dropped, and the serve is the first ball to land in the right box. A serve was
  found in 99 of 131 points, so serve counts from video run low.
- **One serve speed means little.** The typical speed was about right (9% below the other tracker's),
  but single serves ranged from 38% under to 21% over (the middle 80% of them). So Seam shows the middle of at least eight,
  to the nearest 5 km/h, and no "fastest serve".
- **Rally lengths from sound are estimates.** On the phone recording they were within one shot of the
  other tracker 85 times in 126; always guessing three gets 57. On a broadcast they were right only
  33 times in 119, worse than guessing (58). The app labels them as estimates and gives no advice
  from them.
- **Serve speed is an average from racket to bounce.** Radar reads the speed off the racket. By a drag
  calculation that is about 20% higher.
- **The takeaway score is uneven.** Most "clear" ones were double faults, first serves and unforced
  errors. "Harder on one side" held only 2 of 4 times, too few to judge. "Worth watching" unforced
  errors held 9 of 20 times, so the app no longer shows them; the 78% was measured after that
  change, on the same matches, so it is slightly flattering.
- **Rally length was tested with hand-counted lengths** (13 of 14 clear ones held). The app has no
  hand-counted lengths today, so that takeaway doesn't appear yet. Takeaways from video shots
  (depth, misses, serve direction) couldn't be tested, because the charts have no positions.
- **The takeaway test used professionals,** charted by hand. Club matches are more
  varied and tagged less carefully.
- **Auto-scored matches show no first-serve percentage.** The auto-scorer writes "first serve" when
  it saw no fault, which includes not seeing the serve, so that tag is treated as unknown.
- **Doubles gets counts, not advice.** The numbers belong to the pair.
- **Imported matches are left out of trends,** because Seam doesn't know when they were played.
- **"Unforced" is a judgement** made by whoever tags the point.

## Rules the app follows

- Every percentage comes with its counts.
- Serve percentages appear only when at least 80% of a player's service points say which serve was
  played; unforced-error shares only when 80% of lost points say how they ended.
- If more than 25% of a match's points are unchecked guesses by the auto-scorer, it gives no
  takeaways and stays out of trends.
- "Clear" needs a gap that luck alone would produce about once in 80 tries; "worth watching" about
  once in 10, and the card says it could be luck.
- You are compared with yourself, your goals and your opponent, never with professionals.

## Repeat it

```bash
npx tsx scripts/analytics/check-stats.ts <charting-w-points-2020s.csv> <charting-w-stats-Overview.csv>
npx tsx scripts/analytics/check-insights.ts <charting-w-points-2020s.csv>
npx tsx scripts/analytics/check-shots.ts <vision.json> <points.csv> <match_id> <truth-times.json> [speedboard.json]
npx tsx scripts/analytics/check-recording.ts <truth.json> <offset-seconds:vision.json>...
