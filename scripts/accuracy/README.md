# Grading auto-scoring against a real match

Results and method: [docs/AUTOSCORE-ACCURACY.md](../../docs/AUTOSCORE-ACCURACY.md).

1. Get a full-match video and its chart from the [Match Charting Project](https://github.com/JeffSackmann/tennis_MatchChartingProject).
2. Analyse the video: `cd vision && .venv/bin/python -m seam_vision analyze match.mp4 --out vision.json`
3. Optional, for time-based grading: crop the score box once a second, read it, and time each point:
   ```bash
   ffmpeg -i match.mp4 -vf "fps=1,crop=W:H:X:Y,scale=iw*4:ih*4" crops/s%05d.png   # W:H:X:Y = the score box
   swift scripts/accuracy/scoreboard-ocr.swift crops > ocr.tsv
   npx tsx scripts/accuracy/expected-scores.ts points.csv <match_id> expected.json
   python3 scripts/accuracy/scoreboard-times.py expected.json ocr.tsv TOPNAME BOTTOMNAME > truth-times.json
   ```
4. Grade: `npx tsx scripts/eval-autoscore.ts vision.json points.csv <match_id> --times truth-times.json --near-start me`

Videos, charts and results stay out of the repo (they belong to their owners).
