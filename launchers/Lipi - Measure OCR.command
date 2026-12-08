#!/bin/bash
# Double-click: measure how well the Brahmi OCR reads REAL inscriptions.
# 1. Put 30–50 photos of inscriptions (PNG/JPEG) in one folder.
# 2. Run this and choose the folder: it writes readings.csv listing the photos and opens it.
# 3. For each photo type the scholar's reading (Brahmi or Devanagari, " / " between lines)
#    and where it comes from (book and page). Save.
# 4. Run this again on the same folder: it reads every photo and writes ocr-report.md there.
# Needs the OCR tools ("Lipi - Install OCR"). Nothing leaves this computer.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$ROOT/nova-console" || exit 1
DIR=$(osascript -e 'POSIX path of (choose folder with prompt "Choose the folder with the inscription photos")' 2>/dev/null)
[ -n "$DIR" ] || { echo "No folder chosen."; exit 0; }
if [ ! -f "$DIR/readings.csv" ]; then
  node --no-warnings scripts/lipi-ocr-eval.js "$DIR" --template
  open -e "$DIR/readings.csv"
  echo "Fill in the readings in readings.csv, save it, then double-click this file again."
else
  echo "Reading every photo (about 5–20 seconds each)…"
  node --no-warnings scripts/lipi-ocr-eval.js "$DIR" && cp "$DIR/ocr-report.md" data/checks/ocr-eval-latest.md 2>/dev/null && open "$DIR/ocr-report.md"
fi
read -r -t 900 -p "Press Return to close." _
