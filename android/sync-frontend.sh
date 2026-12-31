#!/usr/bin/env bash
# 前端构建产物同步进安卓 assets（保留 model/ 权重）
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
if [ -f "$ROOT/package.json" ]; then
  (cd "$ROOT" && npm run build)
  DIST="$ROOT/dist"
else
  DIST="$HOME/workspace/sable-real/dist"
fi
ASSETS=app/src/main/assets
mkdir -p "$ASSETS/model"
find "$ASSETS" -mindepth 1 -maxdepth 1 ! -name model -exec rm -rf {} +
cp -r "$DIST"/* "$ASSETS"/
ls "$ASSETS"
