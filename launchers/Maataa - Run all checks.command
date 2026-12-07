#!/bin/bash
# Double-click: run every check that needs this Mac and write one summary.
#   1. Unit tests (temporary data only)
#   2. Browser checks (Playwright, 19 files; downloads its own Chromium the first time, ~150 MB)
#   3. Desktop app checks (Rust, if Rust is installed)
#   4. Real-model checks with the main model (Ollama)
# Nothing touches your projects or your Maataa data. Takes 10–30 minutes.
# Summary: nova-console/data/checks/all-checks-latest.md (paste it to Claude).
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NOVA="$ROOT/nova-console"
export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$NOVA" || exit 1
pause(){ [ -n "$MAATAA_CHAIN" ] && return; read -r -t 900 -p "Press Return to close." _; }
up(){ curl -s -m 2 -o /dev/null -w '%{http_code}' "$1" | grep -q '^2'; }
command -v node >/dev/null || { echo "Node is not installed (Maataa needs Node 22.5 or newer)."; pause; exit 1; }
FREE=$(df -Pk "$NOVA" | awk 'NR==2{print int($4/1048576)}')
if [ "${FREE:-0}" -lt 5 ]; then
  echo "Only ${FREE} GB is free on this Mac. These checks need about 5 GB (browser, app build, model)."
  echo "Free some space first (old app builds, unused Ollama models: ollama list / ollama rm <name>), then run this again."
  pause; exit 1
fi
mkdir -p data/checks
STAMP=$(date '+%Y-%m-%d %H:%M'); SHA=$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null)
LOGDIR="data/checks/all-checks"; mkdir -p "$LOGDIR"
SUMMARY="data/checks/all-checks-latest.md"
row(){ printf '| %s | %s | %s |\n' "$1" "$2" "$3" >> "$SUMMARY"; }
{ echo "# Maataa — all checks on this Mac"; echo; echo "$STAMP · commit $SHA · macOS $(sw_vers -productVersion 2>/dev/null) · Node $(node -v)"; echo; echo "| Check | Result | Details |"; echo "| --- | --- | --- |"; } > "$SUMMARY"

echo "== 1/4 Unit tests"
TMPD=$(mktemp -d)
TMPDIR="$TMPD" node --test --test-reporter=tap tests/*.test.js > "$LOGDIR/unit.log" 2>&1; U=$?
rm -rf "$TMPD"
UL=$(grep -E "^# (tests|pass|fail|skipped) " "$LOGDIR/unit.log" | awk '{print $2"="$3}' | paste -sd' ' -)
echo "   $UL"; grep -E "^not ok" "$LOGDIR/unit.log" | head -5 | sed 's/^/   /'
row "Unit tests" "$([ $U -eq 0 ] && echo pass || echo FAIL)" "$UL"

echo "== 2/4 Browser checks (Playwright)"
if [ ! -f node_modules/@playwright/test/package.json ]; then
  echo "   Installing the test tools (one time)…"
  npm install --no-audit --no-fund --loglevel=error > "$LOGDIR/npm-install.log" 2>&1 || echo "   ! npm install failed; see $LOGDIR/npm-install.log"
fi
if [ -f node_modules/@playwright/test/package.json ]; then
  npx playwright install chromium > "$LOGDIR/playwright-install.log" 2>&1 || echo "   ! Could not download Chromium; see $LOGDIR/playwright-install.log"
  npx playwright test --reporter=line > "$LOGDIR/browser.log" 2>&1; B=$?
  BL=$(grep -E "[0-9]+ (passed|failed|flaky|skipped)" "$LOGDIR/browser.log" | tail -4 | sed 's/^ *//' | paste -sd' ' -)
  echo "   ${BL:-see $LOGDIR/browser.log}"
  grep -E "^\s+[0-9]+\) " "$LOGDIR/browser.log" | head -8 | sed 's/^ */   /'
  row "Browser checks" "$([ $B -eq 0 ] && echo pass || echo FAIL)" "${BL:-see log}"
else
  row "Browser checks" "not run" "test tools could not be installed"
fi

echo "== 3/4 Desktop app checks (Rust)"
if command -v cargo >/dev/null; then
  cargo test --manifest-path packaging/tauri/Cargo.toml > "$LOGDIR/rust.log" 2>&1; R=$?
  RL=$(grep -E "^test result:" "$LOGDIR/rust.log" | tail -1)
  echo "   ${RL:-see $LOGDIR/rust.log}"
  row "Desktop app (Rust)" "$([ $R -eq 0 ] && echo pass || echo FAIL)" "${RL:-see log}"
else
  echo "   Rust is not installed; skipped (get it from https://rustup.rs)."
  row "Desktop app (Rust)" "not run" "Rust not installed"
fi

echo "== 4/4 Real-model checks"
if ! up http://127.0.0.1:11434/api/tags && command -v ollama >/dev/null; then
  echo "   Starting Ollama…"; (open -a Ollama 2>/dev/null || nohup ollama serve > "$HOME/ollama.log" 2>&1 &)
  for i in $(seq 1 20); do up http://127.0.0.1:11434/api/tags && break; sleep 1; done
fi
if up http://127.0.0.1:11434/api/tags; then
  MODELS=$(curl -s http://127.0.0.1:11434/api/tags | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const m of JSON.parse(s).models||[])console.log(m.name)})')
  MAIN=$(node -p "require('./lib/main-model').MAIN_MODEL" 2>/dev/null)
  M=$(printf '%s\n' "$MODELS" | grep -Fx "$MAIN" | head -1)
  [ -n "$M" ] || M=$(printf '%s\n' "$MODELS" | grep -viE 'embed|whisper' | head -1)
  if [ -n "$M" ]; then
    echo "   Model: $M (several minutes)"
    SAFE=$(printf '%s' "$M" | tr '/:' '__')
    node --no-warnings scripts/validate-real-models.js "$M" --out "data/checks/real-models-$SAFE.json" > "$LOGDIR/real-models.log" 2>&1
    ML=$(grep -F "passed for $M." "$LOGDIR/real-models.log" | tail -1)
    echo "   ${ML:-see $LOGDIR/real-models.log}"
    row "Real models ($M)" "$(echo "$ML" | grep -qE '^([0-9]+)/\1 ' && echo pass || echo "see details")" "${ML:-see log}"
  else row "Real models" "not run" "no chat model installed in Ollama"; fi
else
  row "Real models" "not run" "Ollama is not running or not installed"
fi

{ echo; echo "Logs: nova-console/$LOGDIR/"; } >> "$SUMMARY"
echo; echo "════ Summary"; cat "$SUMMARY"
echo; echo "Saved: nova-console/$SUMMARY — paste it to Claude. You can close this window."
pause
