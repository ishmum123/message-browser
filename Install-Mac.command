#!/usr/bin/env bash
set -u

cd "$(dirname "$0")" || exit 1

find_node() {
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi

  local candidates=(
    "/opt/homebrew/bin/node"
    "/usr/local/bin/node"
    "$HOME/.volta/bin/node"
    "$HOME/.asdf/shims/node"
    "$HOME/.fnm/current/bin/node"
  )

  local candidate
  for candidate in "${candidates[@]}"; do
    if [ -x "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  if [ -d "$HOME/.nvm/versions/node" ]; then
    local nvm_node=""
    local p
    for p in "$HOME"/.nvm/versions/node/*/bin/node; do
      if [ -x "$p" ]; then
        nvm_node="$p"
      fi
    done
    if [ -n "$nvm_node" ]; then
      printf '%s\n' "$nvm_node"
      return 0
    fi
  fi

  return 1
}

NODE_BIN="$(find_node || true)"

if [ -z "$NODE_BIN" ]; then
  echo ""
  echo "============================================================"
  echo "  Node.js is needed before we can finish setup"
  echo "============================================================"
  echo ""
  echo "Message Browser needs Node.js (free, takes about 1 minute)."
  echo ""
  echo "1. Open this link in your browser and install the LTS version:"
  echo "   https://nodejs.org"
  echo ""
  echo "2. After Node.js finishes installing, double-click"
  echo "   Install-Mac.command again."
  echo ""
  printf 'Press Enter (Return) to close this window...'
  read -r _
  exit 1
fi

if [ -f "./setup-agy.mjs" ]; then
  SETUP_SCRIPT="./setup-agy.mjs"
elif [ -f "./scripts/setup-agy.mjs" ]; then
  SETUP_SCRIPT="./scripts/setup-agy.mjs"
else
  echo ""
  echo "Could not find setup-agy.mjs in this folder."
  echo "Please make sure you unzipped the entire Message Browser folder first."
  echo ""
  printf 'Press Enter (Return) to close this window...'
  read -r _
  exit 1
fi

"$NODE_BIN" "$SETUP_SCRIPT" --open-extension "$@"
STATUS=$?

echo ""
if [ "$STATUS" -ne 0 ]; then
  echo "Setup hit a snag (exit code $STATUS). Please check the message above."
fi
printf 'Press Enter (Return) to close this window...'
read -r _
exit "$STATUS"
