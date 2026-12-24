# How far can you trust the numbers?

What was measured, what wasn't, and how to repeat it. The test data is the
[Match Charting Project](https://github.com/JeffSackmann/tennis_MatchChartingProject)
(CC BY-NC-SA): professional matches charted by hand. It is used only for checking. None of it, and
no figure derived from it, is in the app or this repository's code.

## Results

| Question | Test | Result |
|---|---|---|
| Is the statistics maths right? | Recount 2,048 women's matches, compare with published totals | Serve points, aces, break points, return points: 100% of matches agree. First serves in 99.6%, double faults and unforced errors 98.9% |
| Do takeaways hold up? | 122 players with 10+ matches: find takeaways in half their matches, look in the other half | "Clear": 184 of 196 held (94%). "Worth watching": 95 of 133 (71%). A coin flip would hold about 50% |
| Does Seam invent patterns? | 400 simulated matches between two equal players with no patterns | Fewer than 15% got any "clear" takeaway, counting every rule except double faults (enforced by a test) |
| Does it invent trends? | 500 simulated players whose level never changes, only their opponents | Fewer than 12% are told a number is moving (enforced by a test). A perfect 95% test would say so 5% of the time |
| Does the clutch line overclaim? | 5,310 real player-matches | It makes a claim in 6% of them; the old version did in 63% |
| Are shots given to the right player? | Simulated matches with known answers | Correct in simulation. **Not measured on a real phone recording** |

Matches that couldn't be compared were left out of the first row: 279 without full point codes and
333 that were retired or didn't fit a standard format.

## Limits to know about

- **Broadcast video shows no per-player shots.** On the 2025 US Open final only six serves were
  seen clearly, and they split 4 to 2 on who was at which end. Seam wants a lead of three and a 75%
  majority, so it says it doesn't know. Before this check it would have shown a 230 km/h "fastest
  serve"; the stadium radar's highest reading was 187.
- **Per-player shots need a test on a real recording.** The missing piece is one full match filmed
  from behind the baseline with every point charted by hand.
- **Rally lengths from sound are estimates.** On the broadcast they were within one shot only 33
  times in 119, worse than always guessing three (58). A phone near the court should hear better,
  but that hasn't been measured.
- **Serve speed is an average from racket to bounce.** Radar reads the speed off the racket. By a drag
  calculation that is about 20% higher.
- **The takeaway test used professionals,** charted by hand. Club matches are more
  varied and tagged less carefully.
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
```
