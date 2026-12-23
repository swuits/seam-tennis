"""
CLI:
  python -m seam_vision analyze <video> [--out result.json] [--render overlay.mp4] [--no-players]
  python -m seam_vision worker            # process analysis jobs queued from the app
"""
from __future__ import annotations

import argparse
import json
import sys


def main() -> int:
    ap = argparse.ArgumentParser(prog="seam_vision")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("analyze", help="analyse a local video file")
    a.add_argument("video")
    a.add_argument("--out", default=None)
    a.add_argument("--render", default=None, help="write a debug overlay video")
    a.add_argument("--no-players", action="store_true")
    w = sub.add_parser("worker", help="run the Supabase job worker")
    w.add_argument("--once", action="store_true", help="process queued jobs then exit")
    args = ap.parse_args()

    if args.cmd == "analyze":
        from .pipeline import analyze

        def progress(p: float, msg: str) -> None:
            print(f"\r[{p * 100:5.1f}%] {msg:<24}", end="", file=sys.stderr, flush=True)

        result = analyze(args.video, with_players=not args.no_players, progress=progress)
        print(file=sys.stderr)
        text = json.dumps(result)
        if args.out:
            with open(args.out, "w") as f:
                f.write(text)
        else:
            print(text)
        if args.render:
            from .render import render

            render(args.video, result, args.render)
        s = result["stats"]
        print(
            f"court samples: {result['court']['samples'] if result['court'] else 0}  ball visible: {s['ballVisiblePct']}%  "
            f"bounces: {len(result['bounces'])}  hits: {len(result['hits'])}  time: {s['processingSec']}s on {s['device']}",
            file=sys.stderr,
        )
        return 0

    from .worker import run

    return run(once=args.once)


if __name__ == "__main__":
    raise SystemExit(main())
