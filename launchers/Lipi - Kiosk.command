#!/bin/bash
# Double-click: open the Lipi OS kiosk full screen ("Write your name in Brahmi") for an exhibition.
# Runs on this computer only; no internet needed once Maataa is installed.
# Uses Google Chrome in kiosk mode with its own clean profile, and prints straight to the default
# printer (no print dialog) when the kiosk's Print button is on. Leave the kiosk with ⌘Q.
# Settings: press and hold the top-left corner of the kiosk for 3 seconds.
# Choose scripts in the address instead, for example:  "Lipi - Kiosk.command" "scripts=Brah+,Brah+Gupt,Brah-Taml&print=1"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
PORT=8787; URL="http://127.0.0.1:$PORT/lipi-kiosk.html${1:+?$1}"
up(){ curl -s -m 2 -o /dev/null -w '%{http_code}' "$1" | grep -q '^2'; }
if ! up "http://127.0.0.1:$PORT/api/health"; then
  command -v node >/dev/null || { echo "Node is not installed (Maataa needs Node 22.5 or newer)."; exit 1; }
  echo "Starting Maataa…"; (cd "$ROOT/nova-console" && nohup node --no-warnings server.js > "$HOME/Maataa-kiosk-server.log" 2>&1 &)
  for i in $(seq 1 30); do up "http://127.0.0.1:$PORT/api/health" && break; sleep 1; done
fi
if ! up "http://127.0.0.1:$PORT/lipi-kiosk.html"; then
  echo "The Maataa running on port $PORT has no kiosk page yet (probably the installed app, built before the kiosk)."
  echo "Quit Maataa Workstation and double-click this file again, or rebuild the app with Build NOVA app."
  read -r -t 600 -p "Press Return to close." _; exit 1
fi
if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --kiosk --kiosk-printing --no-first-run --no-default-browser-check \
    --user-data-dir="$HOME/.maataa/kiosk-chrome" --app="$URL"
  echo "Kiosk opened in Chrome. Leave it with ⌘Q."
else
  open -a Safari "$URL"
  echo "Google Chrome is not installed, so the kiosk opened in Safari. Press Ctrl+⌘+F for full screen."
  echo "(For a real kiosk, install Chrome: it can lock the screen and print without a dialog.)"
fi
