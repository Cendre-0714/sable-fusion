# 玄曜 Android 壳（sable-fusion）

WebView 装玄曜网页版，原生桥提供离线内置模型与语音（系统 SpeechRecognizer + TTS）。

## 内置模型：Google Gemma 4 E2B（真内置）

- 权重 `gemma-4-E2B-it.litertlm`（约 2.48GB，2,481,831,936 字节）真在 APK
  `assets/model/` 里，装完离线能聊，**不需要首次下载**；首次发送只把包内
  权重解压到应用目录（约 2.48GB，需预留约 2.5GB 空间）。
- 运行时 Google LiteRT-LM（`litertlm-android:0.21.0`），CPU 后端，
  流式输出，支持多轮上下文与停止生成。
- 权重不进 git：`./fetch-model.sh` 拉取并核 SHA-256
  `3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415`。
- 1.5 起由 Gemma 3 1B（约 557MB）换 Gemma 4 E2B：APK 约 2.5GB，
  能力明显更强，内存需求更高。旧模型残留会在首次解压时自动清理。
- 网页版「玄曜内置」渠道仍是 Qwen3 ONNX 首次下载方案，与 App 原生内置是两条路：
  App 内自动走 Gemma 原生桥。

## 许可

Gemma 4 与 LiteRT-LM 均为 Apache-2.0。玄曜本体 MIT。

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
