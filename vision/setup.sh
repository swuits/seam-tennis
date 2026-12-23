#!/usr/bin/env bash
# One-time setup for the Seam Vision worker (macOS / Linux). Personal use only:
# the upstream TennisProject code and weights have no license and must not be redistributed.
set -euo pipefail
cd "$(dirname "$0")"

command -v uv >/dev/null || { echo "Install uv first: brew install uv"; exit 1; }
command -v ffmpeg >/dev/null || echo "Note: install ffmpeg (brew install ffmpeg) to enable audio hit detection."

[ -d third_party/TennisProject ] || git clone --depth 1 https://github.com/yastrebksv/TennisProject.git third_party/TennisProject
uv venv --python 3.12 .venv >/dev/null
uv sync --group dev

mkdir -p weights
fetch() { [ -s "weights/$2" ] || .venv/bin/gdown -q "$1" -O "weights/$2"; }
fetch 1XEYZ4myUN7QT-NeBYJI0xteLsvs-ZAOl tracknet_ball.pt      # TrackNet ball tracker (tennis)
fetch 1f-Co64ehgq4uddcQm1aFBDtbnyZhQvgG court_keypoints.pt    # 14-keypoint court detector
fetch 1Eo5HDnAQE8y_FbOftKZ8pjiojwuy2BmJ bounce_catboost.cbm   # CatBoost bounce model

# The checkpoints are pre-PyTorch-1.6 pickles; re-save once in the safe zip format.
.venv/bin/python - <<'PY'
import torch
for name in ("tracknet_ball.pt", "court_keypoints.pt"):
    p = f"weights/{name}"
    try:
        torch.load(p, map_location="cpu", weights_only=True)
    except Exception:
        sd = torch.load(p, map_location="cpu", weights_only=False)
        assert all(isinstance(v, torch.Tensor) for v in sd.values())
        torch.save(sd, p)
        print("converted", name)
PY

.venv/bin/python -m pytest -q
echo "Seam Vision ready. Try:  .venv/bin/python -m seam_vision analyze my-match.mp4 --render overlay.mp4"
echo "Run the worker:          .venv/bin/python -m seam_vision worker"
