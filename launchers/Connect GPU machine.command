#!/bin/bash
# Double-click: link Maataa Workstation to your GPU machine (RunPod, Vast.ai, E2E Networks
# or your own PC) through an SSH tunnel, so "Wan 2.2 on your GPU machine" works.
# First time: paste the SSH command your provider shows (for example
#   ssh root@194.68.245.12 -p 22105 -i ~/.ssh/id_ed25519 ). It is remembered.
# Keep this window open while you make videos. Close it (or press Ctrl+C) to disconnect.
cd "$(dirname "$0")/.." || exit 1
REPO="$(pwd)"
SETUP="$REPO/nova-console/scripts/gpu-machine-setup.sh"
CONF="$HOME/.maataa-gpu-machine"
DATA="$HOME/Library/Application Support/com.brahmini.nova-runtime"
LOCAL_PORT=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('gpuPort',8189))" "$DATA/video-engines.json" 2>/dev/null || echo 8189)

ask_target() {
  echo "Paste the SSH command your GPU provider shows for this machine"
  echo "(for example: ssh root@194.68.245.12 -p 22105 -i ~/.ssh/id_ed25519) and press Return:"
  read -r line
  line="${line#ssh }"
  TARGET=""; SSH_PORT=22; KEYFILE=""
  set -- $line
  while [ $# -gt 0 ]; do
    case "$1" in
      -p) SSH_PORT="$2"; shift 2 ;;
      -i) KEYFILE="${2/#\~/$HOME}"; shift 2 ;;
      -*) shift ;;
      *@*) TARGET="$1"; shift ;;
      *) shift ;;
    esac
  done
  [ -n "$TARGET" ] || { echo "That did not look like an SSH command (it needs user@address)."; exit 1; }
  printf 'TARGET=%q\nSSH_PORT=%q\nKEYFILE=%q\n' "$TARGET" "$SSH_PORT" "$KEYFILE" > "$CONF"
  chmod 600 "$CONF"
}

if [ "${1:-}" = "--change" ] || [ ! -f "$CONF" ]; then ask_target; fi
. "$CONF"
SSH=(ssh -p "$SSH_PORT" -o ServerAliveInterval=30 -o ServerAliveCountMax=4 -o StrictHostKeyChecking=accept-new)
[ -n "$KEYFILE" ] && SSH+=(-i "$KEYFILE")
SCP=(scp -P "$SSH_PORT" -o StrictHostKeyChecking=accept-new)
[ -n "$KEYFILE" ] && SCP+=(-i "$KEYFILE")

echo "GPU machine: $TARGET (SSH port $SSH_PORT). To use another machine: run this file with --change."
echo "Privacy: your prompts and any pictures you send to this machine are processed there (at your provider)."
echo "Use only a machine you rented or own, and stop it at the provider when you are done."
echo "Checking the connection..."
ERR=$(mktemp -t maataa-gpu-ssh); trap 'rm -f "$ERR"' EXIT
if ! "${SSH[@]}" -o BatchMode=yes -o ConnectTimeout=20 "$TARGET" true 2>"$ERR"; then
  cat "$ERR"
  if grep -q "REMOTE HOST IDENTIFICATION HAS CHANGED" "$ERR"; then
    echo
    echo "This address now answers with a different machine identity than last time."
    echo "That is normal if your provider gave the address to a NEW machine (rented machines are recycled)."
    echo "If you did not start a new machine, stop here: something may be in between."
    echo "If you did, forget the old identity with:  ssh-keygen -R \"[${TARGET#*@}]:$SSH_PORT\"   and run this again."
    exit 1
  fi
  echo
  echo "Could not log in. Usual fixes:"
  echo " - Is the machine running? (Start it in the provider's website.)"
  echo " - Add your Mac's public SSH key to the provider's account (RunPod: Settings > SSH Public Keys; Vast.ai: Account > SSH Keys)."
  [ -f "$HOME/.ssh/id_ed25519.pub" ] && { echo "   Your public key (safe to share):"; cat "$HOME/.ssh/id_ed25519.pub"; } || echo "   You have no key yet. Make one with:  ssh-keygen -t ed25519   then add ~/.ssh/id_ed25519.pub there."
  echo " - Copied the address wrong? Run this file again with --change."
  exit 1
fi
echo "✓ Logged in."
FP=$(ssh-keygen -F "[${TARGET#*@}]:$SSH_PORT" -l 2>/dev/null | awk '/SHA256/{print $3; exit}')
[ -n "$FP" ] || FP=$(ssh-keygen -F "${TARGET#*@}" -l 2>/dev/null | awk '/SHA256/{print $3; exit}')
[ -n "$FP" ] && echo "  Machine identity (remembered from the first login): $FP"

"${SCP[@]}" -q "$SETUP" "$TARGET:gpu-machine-setup.sh" || { echo "Could not copy the setup script."; exit 1; }
STATE=$("${SSH[@]}" "$TARGET" 'bash ~/gpu-machine-setup.sh status' 2>/dev/null | head -1)
echo "$STATE"
if echo "$STATE" | grep -q "running on" && ! "${SSH[@]}" "$TARGET" 'bash ~/gpu-machine-setup.sh status' 2>/dev/null | grep -q "pictures: yes"; then
  printf "This GPU machine has no picture model yet. Add SDXL for pictures (about 7 GB there)? (y/n) "; read -r ya
  case "$ya" in y|Y) "${SSH[@]}" -t "$TARGET" 'bash ~/gpu-machine-setup.sh install --images --no-video' || exit 1 ;; esac
fi
if ! echo "$STATE" | grep -q "running on"; then
  if "${SSH[@]}" "$TARGET" 'test -f /workspace/ComfyUI/main.py || test -f ~/ComfyUI/main.py'; then
    echo "Starting ComfyUI on the GPU machine..."
    "${SSH[@]}" -t "$TARGET" 'bash ~/gpu-machine-setup.sh start' || exit 1
  else
    echo
    echo "ComfyUI is not on this GPU machine yet. It downloads there, on the provider's fast internet:"
    echo "  video (Wan 2.2, about 17 GB) and/or pictures (SDXL, about 7 GB)."
    printf "Install for video? (y/n) "; read -r yv
    printf "Install for pictures? (y/n) "; read -r yp
    OPTS=""; case "$yp" in y|Y) OPTS="--images";; esac; case "$yv" in y|Y) ;; *) OPTS="$OPTS --no-video";; esac
    [ "$OPTS" = " --no-video" ] && { echo "Nothing installed."; exit 0; }
    "${SSH[@]}" -t "$TARGET" "bash ~/gpu-machine-setup.sh install $OPTS" || exit 1
  fi
fi

if "${SSH[@]}" "$TARGET" 'bash ~/gpu-machine-setup.sh status' 2>/dev/null | grep -q "exposure: exposed"; then
  echo "✗ ComfyUI on the GPU machine is reachable from the internet (port 8188 on a public address)."
  echo "  Stop it there (bash ~/gpu-machine-setup.sh stop) and start it with this launcher, which keeps it local."
  exit 1
fi
if lsof -nP -iTCP:"$LOCAL_PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "Port $LOCAL_PORT on this Mac is already in use (an old tunnel?). Close that window first, or change the port in Settings > Video engines."; exit 1; fi
echo
echo "Opening the tunnel: this Mac's 127.0.0.1:$LOCAL_PORT -> the GPU machine's ComfyUI."
( for _ in $(seq 1 20); do sleep 2; if curl -fsS "http://127.0.0.1:$LOCAL_PORT/system_stats" >/dev/null 2>&1; then
    echo "✓ Workstation can reach the GPU machine. Choose it in Settings > Video engines and/or Picture engines (or per clip in Media)."
    echo "  Keep this window open while you make videos. Remember to stop the machine at your provider when done, so it stops billing."; exit 0; fi; done
  echo "The tunnel is open but ComfyUI does not answer yet; it may still be starting." ) &
exec "${SSH[@]}" -N -o ExitOnForwardFailure=yes -L "127.0.0.1:$LOCAL_PORT:127.0.0.1:8188" "$TARGET"
