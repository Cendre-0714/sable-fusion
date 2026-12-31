package com.cendre.xuanyao.fusion;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;


import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.Executors;

/**
 * 玄曜原生内置桥：Google Gemma 4 E2B（int4 .litertlm 约 2.48GB）权重真在
 * APK assets/model/ 里，首次解压到应用目录，LiteRT-LM 离线生成。不下载、不填 Key。
 */
public class NativeBridge {
    private final Context ctx;
    private final WebView web;
    private final ExecutorService exec = Executors.newSingleThreadExecutor();
    private final Activity activity;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private SpeechRecognizer recognizer;

    public NativeBridge(Activity activity, WebView web) {
        this.activity = activity;
        this.ctx = activity.getApplicationContext();
        this.web = web;
        // 系统 TTS：不依赖 API Key，离线可用（取决于系统语音包）
        tts = new TextToSpeech(ctx, status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            if (ttsReady) {
                tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { voiceState("speaking"); }
                    @Override public void onDone(String id) { voiceState("idle"); }
                    @Override public void onError(String id) { voiceState("idle"); }
                });
            }
        });
    }

    @JavascriptInterface
    public boolean isAvailable() {
        return GemmaEngine.isAvailable(ctx);
    }

    @JavascriptInterface
    public void stop() {
        GemmaEngine.stop();
    }

    /** prompt 为 JSON 消息数组 [{role,content},...]（前端 streamNativeBuiltin 发送） */
    @JavascriptInterface
    public void generate(final String id, final String prompt) {
        exec.execute(() -> GemmaEngine.generate(ctx, prompt, new GemmaCallback() {
            @Override public void onStatus(String text) { status(id, text); }
            @Override public void onToken(String text) {
                js("window.__xuanyaoNativeToken&&window.__xuanyaoNativeToken("
                        + JSONObject.quote(id) + "," + JSONObject.quote(text) + ")");
            }
            @Override public void onDone() {
                js("window.__xuanyaoNativeDone&&window.__xuanyaoNativeDone("
                        + JSONObject.quote(id) + ")");
            }
            @Override public void onError(String text) { error(id, text); }
        }));
    }

    // ---------- 原生语音：SpeechRecognizer + TTS，不依赖 API Key ----------
    @JavascriptInterface
    public boolean voiceAvailable() {
        return SpeechRecognizer.isRecognitionAvailable(ctx) || ttsReady;
    }

    @JavascriptInterface
    public boolean micGranted() {
        return ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
    }

    /** 开始听写：没麦克风权限先申请，授权后自动开听；结果回 window.__xuanyaoSpeechResult(text) */
    @JavascriptInterface
    public void startListening(final String localeTag) {
        activity.runOnUiThread(() -> {
            if (!micGranted()) {
                pendingLocale = localeTag;
                activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 7001);
                voiceState("permission");
                return;
            }
            beginListening(localeTag);
        });
    }

    private volatile String pendingLocale = "zh-CN";

    public void onMicPermissionResult(boolean granted) {
        if (granted) {
            activity.runOnUiThread(() -> beginListening(pendingLocale));
        } else {
            voiceError("麦克风权限被拒绝，请在系统设置里允许玄曜使用麦克风");
            voiceState("idle");
        }
    }

    private void beginListening(String localeTag) {
        try {
            if (!SpeechRecognizer.isRecognitionAvailable(ctx)) {
                voiceError("这台手机没有可用的语音识别服务");
                voiceState("idle");
                return;
            }
            if (recognizer != null) { recognizer.destroy(); }
            recognizer = SpeechRecognizer.createSpeechRecognizer(ctx);
            recognizer.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle p) { voiceState("listening"); }
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float v) {}
                @Override public void onBufferReceived(byte[] b) {}
                @Override public void onEndOfSpeech() { voiceState("transcribing"); }
                @Override public void onError(int code) {
                    voiceError(code == SpeechRecognizer.ERROR_NO_MATCH
                            ? "没听清，请再说一次" : "语音识别失败（" + code + "）");
                    voiceState("idle");
                }
                @Override public void onResults(Bundle results) {
                    ArrayList<String> list = results.getStringArrayList(
                            SpeechRecognizer.RESULTS_RECOGNITION);
                    String text = list != null && !list.isEmpty() ? list.get(0) : "";
                    js("window.__xuanyaoSpeechResult&&window.__xuanyaoSpeechResult("
                            + JSONObject.quote(text) + ")");
                    voiceState("idle");
                }
                @Override public void onPartialResults(Bundle p) {}
                @Override public void onEvent(int t, Bundle p) {}
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE,
                    localeTag == null || localeTag.isEmpty() ? "zh-CN" : localeTag);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
            recognizer.startListening(intent);
        } catch (Throwable e) {
            voiceError("语音识别启动失败：" + e.getMessage());
            voiceState("idle");
        }
    }

    @JavascriptInterface
    public void stopListening() {
        activity.runOnUiThread(() -> {
            if (recognizer != null) { recognizer.stopListening(); }
        });
    }

    /** 朗读：voice=stella 清亮女声向（高音调），tide 低沉男声向（低音调）；系统音色可选 */
    @JavascriptInterface
    public void speak(final String text, final String voice) {
        if (!ttsReady || text == null || text.isEmpty()) {
            voiceError("系统朗读还没准备好");
            return;
        }
        boolean tide = "tide".equals(voice);
        tts.setPitch(tide ? 0.82f : 1.12f);
        tts.setSpeechRate(tide ? 0.95f : 1.0f);
        // 尽量挑对应性别的系统音色（名字含 female/male 或 #f/#m），没有就用默认
        try {
            for (android.speech.tts.Voice v : tts.getVoices()) {
                String n = v.getName().toLowerCase(Locale.ROOT);
                boolean female = n.contains("female") || n.contains("#f") || n.contains("-f-");
                boolean male = n.contains("male") && !female || n.contains("#m") || n.contains("-m-");
                if (tide ? male : female) { tts.setVoice(v); break; }
            }
        } catch (Throwable ignored) {}
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "xuanyao-read");
    }

    @JavascriptInterface
    public void stopSpeaking() {
        if (tts != null) { tts.stop(); }
        voiceState("idle");
    }

    private void voiceState(String state) {
        js("window.__xuanyaoVoiceState&&window.__xuanyaoVoiceState(" + JSONObject.quote(state) + ")");
    }

    private void voiceError(String text) {
        js("window.__xuanyaoVoiceError&&window.__xuanyaoVoiceError(" + JSONObject.quote(text) + ")");
    }

    private void status(String id, String text) {
        js("window.__xuanyaoNativeStatus&&window.__xuanyaoNativeStatus("
                + JSONObject.quote(id) + "," + JSONObject.quote(text) + ")");
    }

    private void error(String id, String text) {
        js("window.__xuanyaoNativeError&&window.__xuanyaoNativeError("
                + JSONObject.quote(id) + "," + JSONObject.quote(text) + ")");
    }

    private void js(final String code) {
        web.post(() -> web.evaluateJavascript(code, null));
    }
}
