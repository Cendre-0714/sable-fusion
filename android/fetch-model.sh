#!/usr/bin/env bash
# 拉 Gemma 3 1B int4 LiteRT-LM 权重到 assets/model/（权重不进 git，APK 里真内置）
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p app/src/main/assets/model
OUT=app/src/main/assets/model/gemma3-1b-it-int4.litertlm
URL=https://huggingface.co/lotapa/gemma3-1b-it-int4.litertlm/resolve/main/gemma3-1b-it-int4.litertlm
SHA=1325ae366d31950f137c9c357b9fa89448b176d76998180c08ceaca78bba98be
if [ -f "$OUT" ] && echo "$SHA  $OUT" | sha256sum -c - >/dev/null 2>&1; then
  echo "model already present, sha256 OK"; exit 0
fi
curl -L --fail -o "$OUT.part" "$URL"
echo "$SHA  $OUT.part" | sha256sum -c -
mv "$OUT.part" "$OUT"
ls -lh "$OUT"
