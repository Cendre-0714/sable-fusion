#!/usr/bin/env bash
# 1.6 起权重不进 APK：首次打开由 GemmaEngine 从 HF litert-community
# 下载 gemma-4-E2B-it.litertlm（2,481,831,936 字节，SHA256 校验）后离线聊。
# 构建不再需要拉权重，本脚本保留为说明（CI 调用无副作用）。
set -euo pipefail
echo "1.6 first-download build: no model fetch needed"
