#!/bin/bash
# Double-click: frees space from things that can be downloaded or rebuilt again.
# Asks Yes/No for EACH item; nothing goes without your Yes. Your own files are never touched.
# At the end it lists the biggest folders inside ~/.codex and ~/Library/Application Support
# (only lists them) so you can decide about those with Claude.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$REPO/nova-console/packaging/dist"
free_gb(){ df -Pk / | awk 'NR==2{printf "%.1f", $4/1048576}'; }
# The question goes to AppleScript as an argument, so quotes and line breaks in it cannot break the command.
ask(){
  local r
  r=$(osascript - "$1" 2>/dev/null <<'AS'
on run argv
  set r to display dialog (item 1 of argv) buttons {"No", "Yes, remove"} default button "No" with title "Free disk space"
  return button returned of r
end run
AS
)
  if [ -z "$r" ]; then printf '%s\n(Yes/No dialog did not open) Type y to remove: ' "$1" >&2; read -r yn; [ "$yn" = y ]; return; fi
  [ "$r" = "Yes, remove" ]
}
echo "Free now: $(free_gb) GB"; echo

if command -v ollama >/dev/null && ollama list 2>/dev/null | grep -q '^gemma4:12b-it-q4_K_M'; then
  if ask "Remove the Ollama model gemma4:12b-it-q4_K_M (8 GB)? qwen3.5:9b, the main model, does the same work. It can be downloaded again later with: ollama pull gemma4:12b-it-q4_K_M"; then
    ollama rm gemma4:12b-it-q4_K_M && echo "✓ gemma4 removed"
  else echo "· gemma4 kept"; fi
fi

OLD=$(ls -t "$DIST"/Maataa-Workstation-*-mac-*.app.zip 2>/dev/null | tail -n +2 | sed 's/\.app\.zip$//')
if [ -n "$OLD" ]; then
  N=$(printf '%s\n' "$OLD" | wc -l | tr -d ' ')
  if ask "Remove $N older Maataa app builds from packaging/dist (about 850 MB)? The newest build stays. Builds can be made again with Build NOVA app."; then
    while IFS= read -r b; do rm -f "$b".app.zip "$b".dmg "$b"-portable.tar.gz "$b"-build.log "$b"-tests.log "$b"-manifest.json "$b"-update.json "$b"-clean-install.json; done <<< "$OLD"
    echo "✓ $N old builds removed"
  else echo "· old builds kept"; fi
fi

if [ -d "$HOME/.npm/_cacache" ] && ask "Empty the npm download cache (about 1.7 GB)? npm downloads packages again when it needs them."; then
  npm cache clean --force >/dev/null 2>&1 && echo "✓ npm cache emptied"
fi

if [ -d "$HOME/Library/Caches/Homebrew" ] && command -v brew >/dev/null && ask "Let Homebrew remove its old downloads and old versions (brew cleanup)?"; then
  brew cleanup -s >/dev/null 2>&1 && echo "✓ Homebrew cleaned"
fi

echo; echo "Free now: $(free_gb) GB"
echo; echo "== Biggest folders in ~/.codex (listed only)"
du -xhd 2 "$HOME/.codex" 2>/dev/null | sort -rh | sed -n '2,11p' | sed 's/^/  /'
echo; echo "== Biggest folders in ~/Library/Application Support (listed only)"
du -xhd 1 "$HOME/Library/Application Support" 2>/dev/null | sort -rh | sed -n '2,13p' | sed 's/^/  /'
echo; echo "Paste this window's text to Claude to decide about those two. You can close this window."
read -r -t 900 -p "Press Return to close." _
