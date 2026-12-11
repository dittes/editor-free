#!/bin/bash
# Starts Video Studio on http://localhost:8000 and opens it in the browser.
cd "$(dirname "$0")"
PORT=8000
while lsof -i :$PORT >/dev/null 2>&1; do PORT=$((PORT+1)); done
( sleep 1; open "http://localhost:$PORT" ) &
echo "Video Studio runs at http://localhost:$PORT  (close this window to stop it)"
python3 -m http.server $PORT
