#!/usr/bin/env bash
# 玄曜 fusion APK 1.6：Gemma 4 E2B 首次下载（权重不进包，包约几十 MB）
# 手动构建 aapt2 + kotlinc + javac + d8 + zipalign + apksigner。
# 不用 Gradle：本机 Gradle daemon 无法与客户端通信（2026-12-31 实测），
# 工程仍保留 Gradle 配置，Android Studio 里可正常打开编译。
# 前置：deps/ 下有 litertlm AAR 与 kotlin/gson/coroutines jar（fetch-deps.sh 拉取），
#       权重不进包：首次打开从 HF 下载 2.48GB 校验后离线聊。
set -euo pipefail
cd "$(dirname "$0")"
XA="$HOME/workspace/xuanyao-android"
if [ -d "$XA/tools/jdk17" ]; then export JAVA_HOME="$XA/tools/jdk17" PATH="$XA/tools/jdk17/bin:$PATH"; fi
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$XA/sdk}}"
BT="${BUILD_TOOLS:-$SDK/build-tools/36.0.0}"
[ -d "$BT" ] || BT=$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)
AJAR="$SDK/platforms/android-35/android.jar"
KEYSTORE="${XUANYAO_KEYSTORE:-$XA/xuanyao-debug.keystore}"
KOTLINC="${KOTLINC:-$HOME/workspace/tools/kotlinc/bin/kotlinc}"
OUT="${1:-$HOME/workspace/your_files/xuanyao-fusion.apk}"
WORK=build/manual
rm -rf "$WORK"; mkdir -p "$WORK/classes" "$WORK/dex" "$WORK/aar" "$(dirname "$OUT")"

# 解 AAR：classes.jar 进 dex，arm64 .so 进 lib/
for aar in deps/litertlm-android-0.21.0.aar deps/litert-ynnpack-2.5.0.aar deps/litert-gpu-2.5.0.aar; do
  name=$(basename "$aar" .aar)
  mkdir -p "$WORK/aar/$name"
  (cd "$WORK/aar/$name" && unzip -q -o "../../../../$aar")
done
CP="$AJAR:$WORK/aar/litertlm-android-0.21.0/classes.jar:$WORK/aar/litert-ynnpack-2.5.0/classes.jar:deps/kotlin-stdlib-2.4.0.jar:deps/kotlinx-coroutines-core-jvm-1.11.0.jar:deps/gson-2.14.0.jar"

# 图标不进仓（.gitignore 忽略 mipmap png），缺失时从 xuanyao-icon.ts 生成
if [ ! -f app/src/main/res/mipmap-xxxhdpi/ic_launcher.png ]; then
  python3 -c "import PIL" 2>/dev/null || python3 -m pip install -q pillow
  python3 make-icons.py
fi

"$BT/aapt2" compile --dir app/src/main/res -o "$WORK/res.zip"
"$BT/aapt2" link -o "$WORK/unsigned.apk" -I "$AJAR" \
  --manifest app/src/main/AndroidManifest.xml \
  -A app/src/main/assets \
  --min-sdk-version 26 --target-sdk-version 34 \
  --version-code 8 --version-name 1.6 \
  "$WORK/res.zip"

# Kotlin（GemmaEngine）+ Java（MainActivity/NativeBridge）
"$KOTLINC" -cp "$CP" -jvm-target 17 -d "$WORK/classes" \
  app/src/main/java/com/cendre/xuanyao/fusion/GemmaEngine.kt
find app/src/main/java -name '*.java' > "$WORK/sources.txt"
javac -encoding UTF-8 -source 17 -target 17 -cp "$CP:$WORK/classes" -d "$WORK/classes" @"$WORK/sources.txt"

# dex：自有类 + 全部依赖 jar
# litertlm classes.jar 是 Java 25 字节码（major 69），build-tools 自带 d8 读不了，用 R8 9.6.3
java -Xmx1536m -cp deps/r8-9.6.3.jar com.android.tools.r8.D8 --lib "$AJAR" --min-api 26 --output "$WORK/dex" \
  $(find "$WORK/classes" -name '*.class') \
  "$WORK/aar/litertlm-android-0.21.0/classes.jar" \
  "$WORK/aar/litert-ynnpack-2.5.0/classes.jar" \
  "$WORK/aar/litert-gpu-2.5.0/classes.jar" \
  deps/kotlin-stdlib-2.4.0.jar deps/kotlin-reflect-2.4.0.jar \
  deps/kotlinx-coroutines-android-1.11.0.jar deps/kotlinx-coroutines-core-jvm-1.11.0.jar \
  deps/gson-2.14.0.jar deps/annotations-13.0.jar

cp "$WORK/unsigned.apk" "$WORK/with-dex.apk"
(cd "$WORK/dex" && zip -q ../with-dex.apk classes*.dex)
mkdir -p "$WORK/lib/arm64-v8a"
cp "$WORK"/aar/*/jni/arm64-v8a/*.so "$WORK/lib/arm64-v8a/"
(cd "$WORK" && zip -q -0 with-dex.apk lib/arm64-v8a/*.so)
"$BT/zipalign" -f -p 4 "$WORK/with-dex.apk" "$WORK/aligned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --out "$OUT" "$WORK/aligned.apk"
"$BT/apksigner" verify "$OUT"
"$BT/aapt2" dump badging "$OUT" > "$WORK/badging.txt"; sed -n "1,4p" "$WORK/badging.txt"
ls -la "$OUT"

# 启动类闸门：清单 launchable-activity 必须真在 dex 里（2026-12-29 包名不一致闪退根因）
LAUNCH=$(grep -o "launchable-activity: name='[^']*'" "$WORK/badging.txt" | cut -d"'" -f2)
DEXCLASS="L$(echo "$LAUNCH" | tr . /);"
if ! unzip -p "$OUT" classes.dex | strings | grep -F "$DEXCLASS" > /dev/null; then
  echo "FATAL: launchable $LAUNCH not in dex ($DEXCLASS)" >&2; exit 1
fi
echo "launch gate OK: $LAUNCH in dex"
# 权重闸门：1.6 权重不进包（首次下载），包内不许有模型分片/GGUF，LiteRT 原生库齐全
python3 - "$OUT" <<'PYEOF'
import os, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
names = [i.filename for i in z.infolist()]
libs = [n for n in names if n.startswith("lib/arm64-v8a/")]
print(f"libs={libs}")
assert not [n for n in names if n.endswith((".litertlm", ".gguf")) or ".litertlm.part" in n], "FATAL: model weights in APK (1.6 must be first-download)"
assert any("liblitertlm_jni.so" in x for x in libs), "FATAL: liblitertlm_jni missing"
assert any("libLiteRt.so" in x for x in libs), "FATAL: libLiteRt missing"
size = os.path.getsize(sys.argv[1])
print(f"apk_size={size}")
assert size < 200 * 1024 * 1024, "FATAL: APK too large for first-download build"
print("weights gate OK: no weights in APK, first-download build")
PYEOF
sha256sum "$OUT"
