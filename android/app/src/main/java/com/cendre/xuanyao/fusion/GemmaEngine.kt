package com.cendre.xuanyao.fusion

import android.content.Context
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.LogSeverity
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.SamplerConfig
import org.json.JSONArray
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 玄曜模型：Google Gemma 4 E2B（int4，.litertlm 约 2.48GB，Apache-2.0）
 * 权重不进 APK（2.51GB 整包无处分发）：首次使用从 Hugging Face
 * litert-community 下载到应用目录（断点续传+SHA256 校验），之后离线推理。
 * 不填 Key。许可见 README。
 */
interface GemmaCallback {
    fun onStatus(text: String)
    fun onToken(text: String)
    fun onDone()
    fun onError(text: String)
}

object GemmaEngine {
    const val MODEL_FILE = "gemma-4-E2B-it.litertlm"
    const val MODEL_BYTES = 2481831936L
    const val MODEL_SHA256 = "3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415"
    const val MODEL_URL =
        "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm"

    @Volatile private var engine: Engine? = null
    @Volatile private var conversation: Conversation? = null
    private val stopFlag = AtomicBoolean(false)

    @JvmStatic
    // 权重首次下载，桥本身即代表可用；下载在首次 generate 时触发并报进度
    fun isAvailable(ctx: Context): Boolean = true

    @JvmStatic
    fun stop() {
        stopFlag.set(true)
        try {
            conversation?.cancelProcess()
        } catch (t: Throwable) {
            // 运行时版本差异时忽略，stopFlag 仍会拦住后续 token 回调
        }
    }

    /** messagesJson: [{role,content},...]，流式回调 onToken，结束 onDone，出错 onError。阻塞调用，放后台线程。 */
    @JvmStatic
    fun generate(ctx: Context, messagesJson: String, cb: GemmaCallback) {
        val onStatus: (String) -> Unit = { cb.onStatus(it) }
        val onToken: (String) -> Unit = { cb.onToken(it) }
        val onDone: () -> Unit = { cb.onDone() }
        val onError: (String) -> Unit = { cb.onError(it) }
        stopFlag.set(false)
        try {
            val e = ensureEngine(ctx, onStatus)
            val arr = JSONArray(messagesJson)
            var system: String? = null
            val history = mutableListOf<Message>()
            var lastUser: String? = null
            for (i in 0 until arr.length()) {
                val m = arr.getJSONObject(i)
                val role = m.optString("role")
                val content = m.optString("content")
                if (content.isEmpty()) continue
                when (role) {
                    "system" -> system = content
                    "user" -> {
                        if (lastUser != null) history.add(Message.user(lastUser))
                        lastUser = content
                    }
                    "assistant" -> {
                        if (lastUser != null) {
                            history.add(Message.user(lastUser))
                            lastUser = null
                        }
                        history.add(Message.model(content))
                    }
                }
            }
            // 末尾是 assistant（续写）或无 user 时兜底，不再抛「没有用户消息」
            val prompt = lastUser ?: "请继续回答。"
            val cfg = ConversationConfig(
                systemInstruction = Contents.of("你是玄曜。用中文简洁回答。"),
                initialMessages = history,
                samplerConfig = SamplerConfig(topK = 40, topP = 0.9, temperature = 0.5, seed = 0)
            )
            val conv = e.createConversation(cfg)
            conversation = conv
            val latch = CountDownLatch(1)
            var failure: String? = null
            conv.sendMessageStream(prompt, object : MessageCallback {
                override fun onMessage(message: Message) {
                    if (stopFlag.get()) return
                    val text = textOf(message)
                    if (text.isNotEmpty()) onToken(text)
                }

                override fun onDone() {
                    latch.countDown()
                }

                override fun onError(throwable: Throwable) {
                    failure = throwable.message ?: throwable.toString()
                    latch.countDown()
                }
            })
            latch.await()
            try { conv.close() } catch (t: Throwable) { }
            conversation = null
            val f = failure
            if (f != null && !stopFlag.get()) onError("Gemma 生成失败：$f") else onDone()
        } catch (t: Throwable) {
            onError("Gemma 出错：${t.message ?: t}")
        }
    }

    private fun textOf(msg: Message?): String {
        if (msg == null) return ""
        val sb = StringBuilder()
        val list = msg.contents?.contents ?: return ""
        for (c in list) {
            if (c is Content.Text) sb.append(c.text)
        }
        return sb.toString()
    }

    @Synchronized
    private fun ensureEngine(ctx: Context, onStatus: (String) -> Unit): Engine {
        engine?.let { return it }
        val model = ensureModel(ctx, onStatus)
        onStatus("Gemma 4 E2B 加载中（本地权重，离线）…")
        Engine.setNativeMinLogSeverity(LogSeverity.ERROR)
        val cfg = EngineConfig(
            modelPath = model.absolutePath,
            backend = Backend.CPU(),
            cacheDir = ctx.cacheDir.absolutePath
        )
        val e = Engine(cfg)
        e.initialize()
        engine = e
        return e
    }

    /** 首次使用从 HF 下载权重（断点续传），SHA256 校验后落盘；已有完整权重直接用。 */
    private fun ensureModel(ctx: Context, onStatus: (String) -> Unit): File {
        val dir = File(ctx.filesDir, "model")
        if (!dir.exists()) dir.mkdirs()
        // 旧版 Qwen GGUF 等残留清掉（保留权重与续传临时文件）
        dir.listFiles()?.forEach {
            if (it.name != MODEL_FILE && it.name != "$MODEL_FILE.tmp") it.delete()
        }
        val out = File(dir, MODEL_FILE)
        if (out.exists() && out.length() == MODEL_BYTES) return out
        val tmp = File(dir, "$MODEL_FILE.tmp")
        if (tmp.length() > MODEL_BYTES) tmp.delete()
        var have = if (tmp.exists()) tmp.length() else 0L
        onStatus(
            if (have > 0) "继续下载 Gemma 4 E2B 权重（已下 ${have / 1048576}MB / 约 2367MB）…"
            else "首次使用：下载 Gemma 4 E2B 权重（约 2.48GB，建议 WiFi，之后离线聊）…"
        )
        val conn = java.net.URL(MODEL_URL).openConnection() as java.net.HttpURLConnection
        conn.connectTimeout = 30000
        conn.readTimeout = 60000
        conn.instanceFollowRedirects = true
        if (have > 0) conn.setRequestProperty("Range", "bytes=$have-")
        conn.connect()
        val code = conn.responseCode
        if (code != 200 && code != 206) {
            conn.disconnect()
            throw IllegalStateException("权重下载失败（HTTP $code），请检查网络后重试")
        }
        if (code == 200) have = 0 // 服务器不支持续传，从头下
        var written = have
        var lastPct = -1
        val t0 = System.currentTimeMillis()
        val startBytes = written
        try {
            conn.inputStream.use { input ->
                java.io.FileOutputStream(tmp, have > 0).use { fos ->
                    val buf = ByteArray(1024 * 1024)
                    while (true) {
                        if (stopFlag.get()) throw IllegalStateException("已取消下载，下次继续")
                        val n = input.read(buf)
                        if (n <= 0) break
                        fos.write(buf, 0, n)
                        written += n
                        val pct = (written * 100 / MODEL_BYTES).toInt()
                        if (pct != lastPct) {
                            lastPct = pct
                            val secs = (System.currentTimeMillis() - t0) / 1000.0
                            val speed = if (secs > 1) (written - startBytes) / secs / 1048576 else 0.0
                            onStatus(
                                "下载 Gemma 4 E2B 权重 $pct%（${written / 1048576}MB / 约 2367MB" +
                                    (if (speed > 0.1) "，%.1fMB/s".format(speed) else "") + "）…"
                            )
                        }
                    }
                    fos.fd.sync()
                }
            }
        } finally {
            conn.disconnect()
        }
        if (tmp.length() != MODEL_BYTES) {
            throw IllegalStateException(
                "权重下载不完整（${tmp.length() / 1048576}MB），请确认剩余空间足够（需约 2.5GB）后重试，会断点续传"
            )
        }
        onStatus("权重下载完成，校验中…")
        val digest = java.security.MessageDigest.getInstance("SHA-256")
        tmp.inputStream().use { input ->
            val buf = ByteArray(1024 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                digest.update(buf, 0, n)
            }
        }
        val hex = digest.digest().joinToString("") { "%02x".format(it) }
        if (hex != MODEL_SHA256) {
            tmp.delete()
            throw IllegalStateException("权重哈希校验失败，已删除，请重新下载")
        }
        if (out.exists()) out.delete()
        if (!tmp.renameTo(out)) throw IllegalStateException("权重文件落盘失败")
        onStatus("权重就绪，之后离线聊")
        return out
    }
}
