#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLCHAIN_DIR="$ROOT_DIR/.toolchain"
NODE_DIR="$TOOLCHAIN_DIR/node"
NPM_CACHE_DIR="$TOOLCHAIN_DIR/npm-cache"
NODE_VERSION="v22.13.1"

ARCH="$(uname -m)"
if [ "$ARCH" = "arm64" ]; then
  NODE_ARCH="darwin-arm64"
elif [ "$ARCH" = "x86_64" ]; then
  NODE_ARCH="darwin-x64"
else
  echo "Arquitetura não suportada automaticamente: $ARCH" >&2
  exit 1
fi

ARCHIVE_NAME="node-${NODE_VERSION}-${NODE_ARCH}.tar.gz"
DOWNLOAD_URL="https://nodejs.org/dist/${NODE_VERSION}/${ARCHIVE_NAME}"

mkdir -p "$TOOLCHAIN_DIR" "$NPM_CACHE_DIR"

if [ ! -x "$NODE_DIR/bin/node" ]; then
  echo "Baixando Node.js ${NODE_VERSION} (${NODE_ARCH}) para dentro de .toolchain/node..."
  TMP_TAR="$TOOLCHAIN_DIR/${ARCHIVE_NAME}"
  curl -fsSL "$DOWNLOAD_URL" -o "$TMP_TAR"
  rm -rf "$NODE_DIR"
  mkdir -p "$NODE_DIR"
  tar -xzf "$TMP_TAR" -C "$NODE_DIR" --strip-components=1
  rm -f "$TMP_TAR"
else
  echo "Node.js local já instalado em $NODE_DIR"
fi

export PATH="$NODE_DIR/bin:$PATH"
export npm_config_cache="$NPM_CACHE_DIR"
export npm_config_prefix="$TOOLCHAIN_DIR/npm-global"
export npm_config_update_notifier="false"

echo "Versão local: node $(node -v) | npm $(npm -v)"
echo "Instalando dependências do projeto em $ROOT_DIR/node_modules..."
cd "$ROOT_DIR"
npm install

echo "Pronto! Tudo está isolado dentro de $ROOT_DIR."
echo "Use ./scripts/run.sh test | ./scripts/run.sh typecheck | ./scripts/run.sh dev"
