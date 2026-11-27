#!/bin/bash
# Double-click: build the MAATAA chat from ~/Documents/GitHub/maataa-ui and make it Maataa Workstation's
# main page. It goes into the data folders (the installed app's and the brahmini one), so no app rebuild
# is needed. The older console stays at /console. To keep the console at /, start NOVA with NOVA_HOME=console.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
UI="$HOME/Documents/GitHub/maataa-ui/fused-organism"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
pause(){ [ -n "$MAATAA_CHAIN" ] && return; read -r -t 600 -p "Press Return to close." _; }
fail(){ echo; echo "✗ $1"; pause; exit 1; }
[ -d "$UI" ] || fail "maataa-ui not found at $UI"
cd "$UI" || exit 1
grep -q 'import.meta.env.BASE_URL}maataa-docs.json' examples/local-chat/src/App.tsx \
  || fail "This maataa-ui checkout is older than the chat-in-Workstation change (feat/chat-in-workstation). Merge it first."
echo "== 1/3 Library build"
[ -d node_modules ] || npm ci || fail "npm ci failed"
npm run build >/dev/null && npm run build:ui >/dev/null || fail "The library did not build."
echo "== 2/3 Chat build for /chat/"
OUT="$(mktemp -d)/chat"
npm run chat:local:build -- --base /chat/ --outDir "$OUT" --emptyOutDir >/dev/null || fail "The chat did not build."
[ -f "$OUT/index.html" ] || fail "The build made no index.html."
echo "== 3/3 Put it in place"
for DATA in "$HOME/Library/Application Support/com.brahmini.nova-runtime" "$ROOT/nova-console/data"; do
  [ -d "$DATA" ] || continue
  rm -rf "$DATA/chat.new" && cp -R "$OUT" "$DATA/chat.new" && rm -rf "$DATA/chat" && mv "$DATA/chat.new" "$DATA/chat" \
    && echo "   ✓ $DATA/chat"
done
echo
echo "Done. Open http://127.0.0.1:8787/ (or the Maataa Workstation app) and reload: the chat is the main page;"
echo "the older console is at http://127.0.0.1:8787/console"
pause
