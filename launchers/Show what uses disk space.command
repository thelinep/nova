#!/bin/bash
# Double-click: list what takes the most space on this Mac. Deletes NOTHING.
# Report: ~/Maataa-disk-report.txt (paste it to Claude). Takes 1–5 minutes.
OUT="$HOME/Maataa-disk-report.txt"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
size(){ [ -e "$1" ] && du -sh "$1" 2>/dev/null | awk -v n="$2" '{printf "  %-8s %s\n", $1, n}'; }
{
  echo "Disk report — $(date '+%d %b %Y %H:%M')"
  echo
  echo "== Free space"
  df -h / /System/Volumes/Data 2>/dev/null | awk 'NR==1 || /\/System\/Volumes\/Data$/ || $NF=="/"'
  echo
  echo "== Biggest folders in your home (top 15)"
  du -xhd 1 "$HOME" 2>/dev/null | sort -rh | sed -n '2,16p' | sed 's/^/  /'
  echo
  echo "== Biggest folders in ~/Library (top 12)"
  du -xhd 1 "$HOME/Library" 2>/dev/null | sort -rh | sed -n '2,13p' | sed 's/^/  /'
  echo
  echo "== Known large items"
  size "$HOME/.ollama/models" "Ollama models"
  size "$HOME/Library/Caches/ms-playwright" "Playwright browsers (test Chromium)"
  size "$HOME/.cargo" "Rust tools and downloads (~/.cargo)"
  size "$HOME/.rustup" "Rust toolchains (~/.rustup)"
  size "$HOME/Library/Caches/Homebrew" "Homebrew download cache"
  size "$HOME/.npm" "npm cache"
  size "$HOME/.cache/huggingface" "Hugging Face downloads"
  size "$HOME/ComfyUI" "ComfyUI (with its models)"
  size "$HOME/anaconda3" "Anaconda"
  size "$HOME/miniconda3" "Miniconda"
  size "$HOME/Library/Developer/Xcode/DerivedData" "Xcode build data"
  size "$HOME/Library/Developer/CoreSimulator" "iPhone simulators"
  size "$HOME/Library/Containers/com.docker.docker" "Docker"
  size "$HOME/.Trash" "Trash"
  size "$HOME/Library/Application Support/com.brahmini.nova-runtime" "Maataa app data"
  size "$HOME/Documents/NOVA Library" "NOVA Library (your media)"
  REPO="$(cd "$(dirname "$0")/.." && pwd)"
  size "$REPO/nova-console/packaging/dist" "Maataa app builds (packaging/dist)"
  size "$REPO/nova-console/packaging/tauri/target" "Maataa app build cache (tauri/target)"
  size "$REPO/nova-console/data" "Maataa data in the repo"
  echo
  if command -v ollama >/dev/null; then echo "== Ollama models"; ollama list 2>/dev/null | sed 's/^/  /'; echo; fi
  echo "== Time Machine local snapshots (macOS removes these by itself when space runs low)"
  tmutil listlocalsnapshots / 2>/dev/null | sed 's/^/  /' | head -10
  echo
  echo "Nothing was deleted."
} 2>/dev/null | tee "$OUT"
echo; echo "Saved to $OUT — paste it to Claude. You can close this window."
read -r -t 900 -p "Press Return to close." _
