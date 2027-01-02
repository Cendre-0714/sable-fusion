# 玄曜 Android 壳（sable-fusion）

WebView 装玄曜网页版，原生桥提供本地模型与语音（系统 SpeechRecognizer + TTS）。

## 模型：Google Gemma 4 E2B（首次下载）

- 1.6 起权重**不进 APK**（1.5 的 2.51GB 整包超 GitHub Release 2GiB 上限、
  各分发渠道都传不了）：包约几十 MB，首次发送从 Hugging Face
  `litert-community/gemma-4-E2B-it-litert-lm` 下载权重
  `gemma-4-E2B-it.litertlm`（约 2.48GB，2,481,831,936 字节）到应用目录，
  带进度与速度显示、断点续传、SHA256 校验，之后离线能聊
  （需预留约 2.5GB 空间，建议 WiFi）。
- 运行时 Google LiteRT-LM（`litertlm-android:0.21.0`），CPU 后端，
  流式输出，支持多轮上下文与停止生成。
- 权重 SHA-256
  `3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415`，
  下载后校验不过自动删除重下。
- 1.5 起由 Gemma 3 1B（约 557MB）换 Gemma 4 E2B，能力明显更强，
  内存需求更高。旧模型残留会在首次下载时自动清理。
- 网页版「玄曜内置」渠道仍是 Qwen3 ONNX 首次下载方案，与 App 原生内置是两条路：
  App 内自动走 Gemma 原生桥。

## 许可

Gemma 4 与 LiteRT-LM 均为 Apache-2.0。玄曜本体 MIT。

## 构建

Android Studio 打开本目录即可（Gradle，AGP 8.13.2 / Kotlin 2.4.0 /
compileSdk 35 / minSdk 26，仅 arm64-v8a）。

手动构建（无 Gradle 环境）：

```bash
./fetch-deps.sh      # AAR/JAR 依赖到 deps/
./sync-frontend.sh   # 前端 dist 同步到 assets
python3 make-icons.py  # 图标从 ../src/assets/xuanyao-icon.ts 生成
./build.sh           # 产物 ~/workspace/your_files/xuanyao-fusion.apk
```

`build.sh` 带构建闸门：启动类必须在 dex、包内不许有模型权重、
LiteRT 原生库齐全、包体积 <200MB，任一不过构建失败。

版本：1.6（versionCode 8），包名 `com.cendre.xuanyao.fusion`。
