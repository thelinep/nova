#!/bin/bash
# Maataa Workstation — set up a Linux GPU machine (RunPod, Vast.ai, E2E Networks,
# or your own PC with an Nvidia card) to make Wan 2.2 video for Workstation.
#
# Run this ON THE GPU MACHINE (the "Connect GPU machine" launcher on your Mac can
# copy it there and run it for you):
#   bash gpu-machine-setup.sh install            # ComfyUI + Wan 2.2 5B video models (~17 GB), then start
#   bash gpu-machine-setup.sh install --images   # also SDXL for pictures (~7 GB more)
#   bash gpu-machine-setup.sh install --images --no-video   # pictures only
#   bash gpu-machine-setup.sh start       # start ComfyUI again (after a reboot)
#   bash gpu-machine-setup.sh stop
#   bash gpu-machine-setup.sh status
#
# ComfyUI listens only on 127.0.0.1:8188 of the GPU machine. Nothing is opened to
# the internet: Workstation reaches it through an SSH tunnel from your Mac.
# Put COMFY_DIR on the provider's persistent volume (RunPod: /workspace) so the
# models survive when you stop the machine:  COMFY_DIR=/workspace/ComfyUI bash gpu-machine-setup.sh install
set -euo pipefail

if [ -z "${COMFY_DIR:-}" ]; then
  if [ -d /workspace ] && [ -w /workspace ]; then COMFY_DIR=/workspace/ComfyUI; else COMFY_DIR="$HOME/ComfyUI"; fi
fi
PORT=8188
CMD="${1:-install}"; [ $# -gt 0 ] && shift
IMAGES=0; VIDEO=1
for arg in "$@"; do case "$arg" in --images) IMAGES=1;; --no-video) VIDEO=0;; *) echo "Unknown option: $arg"; exit 2;; esac; done
HF=https://huggingface.co
COMFY_REPO=https://github.com/comfyanonymous/ComfyUI.git
LOG="$COMFY_DIR/comfyui.log"
PIDFILE="$COMFY_DIR/comfyui.pid"

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nStopped: %s\n' "$*"; exit 1; }

fetch() { # url subfolder name min_bytes
  local url="$1" sub="$2" name="$3" min="$4" dest="$COMFY_DIR/models/$2/$3"
  mkdir -p "$COMFY_DIR/models/$sub"
  if [ -f "$dest" ] && [ "$(stat -c %s "$dest")" -ge "$min" ]; then echo "  have $name"; return; fi
  echo "  downloading $name"
  curl -fL --retry 5 --retry-delay 5 -C - -o "$dest.part" "$url" && mv "$dest.part" "$dest"
  [ "$(stat -c %s "$dest")" -ge "$min" ] || die "$name looks incomplete; run install again to resume."
}

running() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }

# Prints "exposed" if anything listens on the ComfyUI port on an address other than loopback.
exposure() {
  local lines
  lines=$( (ss -ltnH 2>/dev/null || netstat -ltn 2>/dev/null) | awk -v p=":$PORT" '$0 ~ p"( |$)" {print $4}')
  if printf '%s\n' "$lines" | grep -E ":$PORT\$" | grep -vqE '^(127\.0\.0\.1|\[::1\]|::1):'; then echo exposed; else echo local; fi
}

start() {
  [ -f "$COMFY_DIR/main.py" ] || die "ComfyUI is not installed in $COMFY_DIR. Run: bash gpu-machine-setup.sh install"
  if running; then echo "ComfyUI is already running (pid $(cat "$PIDFILE"))."; return; fi
  say "Starting ComfyUI on 127.0.0.1:$PORT (log: $LOG)"
  cd "$COMFY_DIR"
  nohup .venv/bin/python main.py --listen 127.0.0.1 --port "$PORT" >"$LOG" 2>&1 &
  echo $! >"$PIDFILE"
  for _ in $(seq 1 90); do
    if curl -fsS "http://127.0.0.1:$PORT/system_stats" >/dev/null 2>&1; then
      [ "$(exposure)" = local ] || { stop; die "Something listens on port $PORT on a public address. Stopped ComfyUI so it is not open to the internet."; }
      echo "ComfyUI is ready (listening on this machine only)."; return; fi
    running || { tail -20 "$LOG"; die "ComfyUI stopped while starting (see the lines above)."; }
    sleep 2
  done
  die "ComfyUI did not answer within 3 minutes. See $LOG"
}

stop() { if running; then kill "$(cat "$PIDFILE")" && rm -f "$PIDFILE" && echo "Stopped."; else echo "ComfyUI is not running."; fi; }

status() {
  if running && curl -fsS "http://127.0.0.1:$PORT/system_stats" >/dev/null 2>&1; then echo "ComfyUI running on 127.0.0.1:$PORT (pid $(cat "$PIDFILE"))"; ls "$COMFY_DIR/models/checkpoints" 2>/dev/null | grep -q safetensors && echo "pictures: yes" || echo "pictures: no"; echo "exposure: $(exposure)"; else echo "ComfyUI is not running."; fi
  command -v nvidia-smi >/dev/null && nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv,noheader || true
}

install() {
  [ "$(uname -s)" = Linux ] || die "Run this on the Linux GPU machine, not on the Mac."
  command -v nvidia-smi >/dev/null || die "No Nvidia GPU driver found (nvidia-smi). Choose a GPU machine/template with CUDA."
  nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
  vram=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1 | tr -d ' ')
  [ "${vram:-0}" -ge 20000 ] || echo "Note: this GPU has under 20 GB of memory; Wan 2.2 5B at 720p wants 24 GB. Use 480p sizes."
  command -v git >/dev/null || { command -v apt-get >/dev/null && { apt-get update -qq && apt-get install -y -qq git curl python3-venv >/dev/null; } || die "git is missing."; }
  PY="$(command -v python3.12 || command -v python3.11 || command -v python3.10 || command -v python3 || true)"
  [ -n "$PY" ] || die "python3 is missing."
  mkdir -p "$COMFY_DIR"
  free_gb=$(df -BG --output=avail "$COMFY_DIR" | tail -1 | tr -dc 0-9)
  need=8; [ $VIDEO = 1 ] && need=$((need + 17)); [ $IMAGES = 1 ] && need=$((need + 7))
  say "Installing into $COMFY_DIR (about ${need} GB needed, ${free_gb} GB free)"
  [ "${free_gb:-0}" -ge "$need" ] || die "Not enough disk space here. Use a bigger volume (COMFY_DIR=/path/with/space)."

  # Only tagged ComfyUI releases, never the untested tip of the main branch. No custom nodes are installed.
  TAG=$(git ls-remote --tags --refs "$COMFY_REPO" 'v*' | sed 's#.*/##' | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1)
  [ -n "$TAG" ] || die "Could not read the ComfyUI release list from GitHub."
  if [ -d "$COMFY_DIR/.git" ]; then
    say "Updating ComfyUI to release $TAG"
    { git -C "$COMFY_DIR" fetch -q --depth 1 origin tag "$TAG" && git -C "$COMFY_DIR" checkout -q "$TAG"; } || echo "(could not update; keeping the current version)"
  elif [ ! -f "$COMFY_DIR/main.py" ]; then
    say "Downloading ComfyUI release $TAG"
    tmp="$COMFY_DIR.clone-$$"; git clone -q --depth 1 --branch "$TAG" "$COMFY_REPO" "$tmp"
    shopt -s dotglob; mv "$tmp"/* "$COMFY_DIR"/; rmdir "$tmp"; shopt -u dotglob
  fi
  cd "$COMFY_DIR"
  # Reuse the image's CUDA PyTorch (RunPod/Vast templates have one) instead of downloading 3 GB again.
  [ -x .venv/bin/python ] || { say "Creating Python environment"; "$PY" -m venv --system-site-packages .venv; }
  VPY="$COMFY_DIR/.venv/bin/python"
  "$VPY" -m pip install -q --upgrade pip wheel
  if ! "$VPY" -c "import torch,sys; sys.exit(0 if torch.cuda.is_available() else 1)" 2>/dev/null; then
    say "Installing PyTorch with CUDA"
    "$VPY" -m pip install -q torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128
  fi
  say "Installing ComfyUI requirements"
  "$VPY" -m pip install -q -r requirements.txt
  "$VPY" -c "import torch; print('PyTorch', torch.__version__, 'CUDA', torch.cuda.is_available())"

  if [ $VIDEO = 1 ]; then
  say "Downloading the Wan 2.2 5B models (about 17 GB; interrupted downloads resume)"
  fetch "$HF/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors" diffusion_models wan2.2_ti2v_5B_fp16.safetensors 9000000000
  fetch "$HF/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan2.2_vae.safetensors" vae wan2.2_vae.safetensors 500000000
  # On Nvidia the fp8 text encoder works and is half the size of fp16.
  fetch "$HF/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors" text_encoders umt5_xxl_fp8_e4m3fn_scaled.safetensors 6000000000
  fi
  if [ $IMAGES = 1 ]; then
    say "Downloading SDXL base 1.0 for pictures (about 7 GB)"
    fetch "$HF/stabilityai/stable-diffusion-xl-base-1.0/resolve/main/sd_xl_base_1.0.safetensors" checkpoints sd_xl_base_1.0.safetensors 6000000000
  fi
  start
  say "Done. On your Mac, keep \"Connect GPU machine\" open, then choose \"Wan 2.2 on your GPU machine\" in Maataa > Settings > Video engines and/or Picture engines."
}

case "$CMD" in
  install) install ;;
  start) start ;;
  stop) stop ;;
  status) status ;;
  *) echo "Use: install | start | stop | status"; exit 2 ;;
esac
