#!/usr/bin/env bash
# 拉 Gemma 4 E2B LiteRT-LM（2,481,831,936 字节，Apache-2.0） 权重到 assets/model/（权重不进 git，APK 里真内置）
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p app/src/main/assets/model
DIR=app/src/main/assets/model
OUT=$DIR/gemma-4-E2B-it.litertlm
URL=https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm
SHA=3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415
# 单文件 2.48GB 超 APK zip 条目上限，切 900MiB 分片进 assets，桥首次合并
if ls "$DIR"/*.part00 >/dev/null 2>&1 && [ "$(cat "$DIR"/gemma-4-E2B-it.litertlm.part* | wc -c)" = "2481831936" ]; then
  echo "model parts already present"; exit 0
fi
curl -L --fail -o "$OUT.dl" "$URL"
echo "$SHA  $OUT.dl" | sha256sum -c -
rm -f "$DIR"/gemma-4-E2B-it.litertlm.part*
split -b 900M -d "$OUT.dl" "$OUT.part"
rm "$OUT.dl"
ls -lh "$DIR"/gemma-4-E2B-it.litertlm.part*
