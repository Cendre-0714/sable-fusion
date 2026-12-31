#!/usr/bin/env bash
# 拉 Gemma 4 E2B LiteRT-LM（2,481,831,936 字节，Apache-2.0） 权重到 assets/model/（权重不进 git，APK 里真内置）
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p app/src/main/assets/model
OUT=app/src/main/assets/model/gemma-4-E2B-it.litertlm
URL=https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm
SHA=3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415
if [ -f "$OUT" ] && echo "$SHA  $OUT" | sha256sum -c - >/dev/null 2>&1; then
  echo "model already present, sha256 OK"; exit 0
fi
curl -L --fail -o "$OUT.part" "$URL"
echo "$SHA  $OUT.part" | sha256sum -c -
mv "$OUT.part" "$OUT"
ls -lh "$OUT"
