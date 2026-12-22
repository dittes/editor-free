#!/bin/bash
# Starts Screen Recorder on http://localhost:<port>/screen-recorder/ and opens it in the browser.
# The whole editor-free folder is served, because the apps share ../shared/.
cd "$(dirname "$0")/.."
PORT=8000
while lsof -i :$PORT >/dev/null 2>&1; do PORT=$((PORT+1)); done
( sleep 1; open "http://localhost:$PORT/screen-recorder/" ) &
echo "Screen Recorder runs at http://localhost:$PORT/screen-recorder/  (close this window to stop it)"
python3 -m http.server $PORT
