#!/usr/bin/env bash
# 拉手动构建依赖到 deps/（Gradle 构建不需要这个，依赖声明在 app/build.gradle）
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p deps && cd deps
G=https://dl.google.com/dl/android/maven2
M=https://repo1.maven.org/maven2
for u in \
  "$G/com/google/ai/edge/litertlm/litertlm-android/0.21.0/litertlm-android-0.21.0.aar" \
  "$G/com/google/ai/edge/litert/litert-ynnpack/2.5.0/litert-ynnpack-2.5.0.aar" \
  "$G/com/google/ai/edge/litert/litert-gpu/2.5.0/litert-gpu-2.5.0.aar" \
  "$G/com/android/tools/r8/9.6.3/r8-9.6.3.jar" \
  "$M/com/google/code/gson/gson/2.14.0/gson-2.14.0.jar" \
  "$M/org/jetbrains/kotlin/kotlin-stdlib/2.4.0/kotlin-stdlib-2.4.0.jar" \
  "$M/org/jetbrains/kotlin/kotlin-reflect/2.4.0/kotlin-reflect-2.4.0.jar" \
  "$M/org/jetbrains/kotlinx/kotlinx-coroutines-android/1.11.0/kotlinx-coroutines-android-1.11.0.jar" \
  "$M/org/jetbrains/kotlinx/kotlinx-coroutines-core-jvm/1.11.0/kotlinx-coroutines-core-jvm-1.11.0.jar" \
  "$M/org/jetbrains/annotations/13.0/annotations-13.0.jar" ; do
  f=$(basename "$u")
  [ -f "$f" ] || curl -sL --fail -O "$u"
  echo "$f"
done
ls -lh
