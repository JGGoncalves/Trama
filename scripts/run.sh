#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLCHAIN_DIR="$ROOT_DIR/.toolchain"
NODE_DIR="$TOOLCHAIN_DIR/node"

if [ ! -x "$NODE_DIR/bin/node" ]; then
  echo "Node local não encontrado em .toolchain/node."
  echo "Execute primeiro: ./scripts/setup-local-node.sh"
  exit 1
fi

export PATH="$TOOLCHAIN_DIR/cargo/bin:$NODE_DIR/bin:$PATH"
export RUSTUP_HOME="$TOOLCHAIN_DIR/rustup"
export CARGO_HOME="$TOOLCHAIN_DIR/cargo"
export npm_config_cache="$TOOLCHAIN_DIR/npm-cache"
export npm_config_prefix="$TOOLCHAIN_DIR/npm-global"
export npm_config_update_notifier="false"

cd "$ROOT_DIR"

if [ $# -eq 0 ]; then
  echo "Uso: ./scripts/run.sh <dev|typecheck|test|build|tauri ...>"
  exit 1
fi

if [ "$1" = "tauri" ]; then
  shift
  npx tauri "$@"
  exit 0
fi

npm run "$@"
