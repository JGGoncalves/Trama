#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLCHAIN_DIR="$ROOT_DIR/.toolchain"
export RUSTUP_HOME="$TOOLCHAIN_DIR/rustup"
export CARGO_HOME="$TOOLCHAIN_DIR/cargo"

mkdir -p "$RUSTUP_HOME" "$CARGO_HOME"

if [ ! -x "$CARGO_HOME/bin/rustc" ]; then
  echo "Baixando e instalando Rust (stable) em $TOOLCHAIN_DIR..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --no-modify-path --default-toolchain stable
else
  echo "Rust local já instalado em $CARGO_HOME"
fi

export PATH="$CARGO_HOME/bin:$PATH"
echo "Versão local: $(rustc --version) | $(cargo --version)"
