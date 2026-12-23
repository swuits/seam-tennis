#!/usr/bin/env bash
# Seam Vision worker as a macOS background service (launchd LaunchAgent).
#
#   ./service.sh install    start now and on every login (restarts itself if it crashes)
#   ./service.sh stop       stop it until the next login (or until `start`)
#   ./service.sh start      start it again
#   ./service.sh restart    restart (e.g. after updating the code)
#   ./service.sh status     is it running?
#   ./service.sh logs       follow the worker's log (Ctrl+C to quit)
#   ./service.sh uninstall  stop it and remove auto-start completely
set -euo pipefail

LABEL="app.seam.vision-worker"
DIR="$(cd "$(dirname "$0")" && pwd)"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs/SeamVision"
LOG="$LOG_DIR/worker.log"
DOMAIN="gui/$(id -u)"
PY="$DIR/.venv/bin/python"

write_plist() {
  mkdir -p "$(dirname "$PLIST")" "$LOG_DIR"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$PY</string><string>-m</string><string>seam_vision</string><string>worker</string>
  </array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PYTHONUNBUFFERED</key><string>1</string>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <!-- Start at login, and restart if it crashes (but not if you stop it on purpose). -->
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF
}

loaded() { launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; }
running() { pgrep -f "seam_vision worker" >/dev/null; }
# Wait up to N seconds for a condition ("running" or "! running").
wait_for() { local n=$1; shift; for _ in $(seq 1 "$n"); do if eval "$*"; then return 0; fi; sleep 1; done; return 1; }

do_start() {
  [ -f "$PLIST" ] || write_plist
  if loaded; then launchctl kickstart "$DOMAIN/$LABEL"; else launchctl bootstrap "$DOMAIN" "$PLIST"; fi
  if wait_for 15 running; then echo "Seam Vision worker started (pid $(pgrep -f 'seam_vision worker' | head -1))."; else echo "Worker did not start — see $LOG"; exit 1; fi
}

do_stop() {
  loaded && launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  wait_for 15 "! running" || pkill -f "seam_vision worker" || true
}

case "${1:-status}" in
  install)
    [ -x "$PY" ] || { echo "Run ./setup.sh first."; exit 1; }
    write_plist
    do_stop
    launchctl enable "$DOMAIN/$LABEL" 2>/dev/null || true
    do_start
    echo "Installed: it now also starts automatically every time you log in."
    echo "Log: $LOG"
    ;;
  start)
    do_start
    ;;
  stop)
    if running || loaded; then do_stop; echo "Seam Vision worker stopped. It will start again at your next login (use 'uninstall' to turn that off)."; else echo "Not running."; fi
    ;;
  restart)
    do_stop
    do_start
    ;;
  status)
    if running; then
      echo "Seam Vision worker: RUNNING (pid $(pgrep -f 'seam_vision worker' | head -1))"
    elif [ -f "$PLIST" ]; then
      echo "Seam Vision worker: STOPPED (auto-start is on; it will run at next login)"
    else
      echo "Seam Vision worker: NOT INSTALLED (run ./service.sh install)"
    fi
    [ -f "$LOG" ] && { echo "--- last log lines:"; tail -n 5 "$LOG"; }
    ;;
  logs)
    touch "$LOG"; tail -n 40 -f "$LOG"
    ;;
  uninstall)
    do_stop
    rm -f "$PLIST"
    echo "Seam Vision worker stopped and auto-start removed."
    ;;
  *)
    sed -n '2,12p' "$0"; exit 1
    ;;
esac
