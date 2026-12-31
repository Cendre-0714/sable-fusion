# 玄曜 Android 壳（sable-fusion）

WebView 装玄曜网页版，原生桥提供离线内置模型与语音（系统 SpeechRecognizer + TTS）。

## 内置模型：Google Gemma 3 1B（真内置）

- 权重 `gemma3-1b-it-int4.litertlm`（约 557MB，584,417,280 字节）真在 APK
  `assets/model/` 里，装完离线能聊，**不需要首次下载**；首次发送只把包内
  权重解压到应用目录（约 557MB，需预留约 600MB 空间）。
- 运行时 Google LiteRT-LM（`litertlm-android:0.21.0`），CPU 后端，
  流式输出，支持多轮上下文与停止生成。
- 权重不进 git：`./fetch-model.sh` 拉取并核 SHA-256
  `1325ae366d31950f137c9c357b9fa89448b176d76998180c08ceaca78bba98be`。
- 1.4 起替换旧版 Qwen3-4B GGUF（约 2.5GB）：APK 从约 2.5GB 降到约 612MB，
  内存需求大幅降低；代价是 1B 模型能力弱于 4B。旧 Qwen 残留会在首次
  解压时自动清理。
- 网页版「玄曜内置」渠道仍是 Qwen3 ONNX 首次下载方案，与 App 原生内置是两条路：
  App 内自动走 Gemma 原生桥。

## 许可

Gemma 模型受 **Gemma Terms of Use** 约束
（https://ai.google.dev/gemma/terms），使用与分发须遵守该条款；
LiteRT-LM 为 Apache-2.0。玄曜本体 MIT。

## 构建

Android Studio 打开本目录即可（Gradle，AGP 8.13.2 / Kotlin 2.4.0 /
compileSdk 35 / minSdk 26，仅 arm64-v8a）。

手动构建（无 Gradle 环境）：

```bash
./fetch-model.sh     # 权重
./fetch-deps.sh      # AAR/JAR 依赖到 deps/
./sync-frontend.sh   # 前端 dist 同步到 assets（保留 model/）
python3 make-icons.py  # 图标从 ../src/assets/xuanyao-icon.ts 生成
./build.sh           # 产物 ~/workspace/your_files/xuanyao-fusion.apk
```

`build.sh` 带构建闸门：启动类必须在 dex、Gemma 权重字节数精确在包内、
LiteRT 原生库齐全、旧 Qwen 无残留，任一不过构建失败。

版本：1.4（versionCode 5），包名 `com.cendre.xuanyao.fusion`。
