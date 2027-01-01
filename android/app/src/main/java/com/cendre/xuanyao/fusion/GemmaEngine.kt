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
 * 玄曜内置模型：Google Gemma 4 E2B（int4，.litertlm 约 2.48GB）
 * 权重真在 APK assets/model/ 里，首次解压到应用目录，LiteRT-LM 离线推理。
 * 不下载、不填 Key。Gemma 许可见 README（Gemma Terms of Use）。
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

    @Volatile private var engine: Engine? = null
    @Volatile private var conversation: Conversation? = null
    private val stopFlag = AtomicBoolean(false)

    @JvmStatic
    fun isAvailable(ctx: Context): Boolean = try {
        ctx.assets.list("model")?.contains("$MODEL_FILE.part00") == true
    } catch (t: Throwable) {
        false
    }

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
            if (f != null && !stopFlag.get()) onError("内置 Gemma 生成失败：$f") else onDone()
        } catch (t: Throwable) {
            onError("内置 Gemma 出错：${t.message ?: t}")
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
        onStatus("玄曜内置 Gemma 4 E2B 加载中（包内权重，离线）…")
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

    /** assets/model/gemma-4-E2B-it.litertlm 解压到应用目录；大小对得上直接用。 */
    private fun ensureModel(ctx: Context, onStatus: (String) -> Unit): File {
        val dir = File(ctx.filesDir, "model")
        if (!dir.exists()) dir.mkdirs()
        // 旧版 Qwen GGUF 残留清掉，省 2.5GB
        dir.listFiles()?.forEach {
            if (it.name != MODEL_FILE && it.name != "$MODEL_FILE.tmp") it.delete()
        }
        val out = File(dir, MODEL_FILE)
        if (out.exists() && out.length() == MODEL_BYTES) return out
        onStatus("首次使用：解压包内 Gemma 4 E2B 权重（约 2.48GB，离线，不下载）…")
        val tmp = File(dir, "$MODEL_FILE.tmp")
        var written = 0L
        var lastPct = -10
        // 权重切 900MiB 分片存 assets（单文件超 APK zip 条目上限），按序合并并算哈希
        val digest = java.security.MessageDigest.getInstance("SHA-256")
        FileOutputStream(tmp).use { fos ->
            val buf = ByteArray(1024 * 1024)
            for (part in 0..2) {
                ctx.assets.open("model/$MODEL_FILE.part%02d".format(part)).use { input ->
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        fos.write(buf, 0, n)
                        digest.update(buf, 0, n)
                        written += n
                        val pct = (written * 100 / MODEL_BYTES).toInt()
                        if (pct - lastPct >= 10) {
                            lastPct = pct
                            onStatus("解压包内权重 $pct%…")
                        }
                    }
                }
            }
            fos.fd.sync()
        }
        val hex = digest.digest().joinToString("") { "%02x".format(it) }
        if (hex != MODEL_SHA256) {
            tmp.delete()
            throw IllegalStateException("权重哈希校验失败")
        }
        if (tmp.length() != MODEL_BYTES) {
            tmp.delete()
            throw IllegalStateException("权重解压不完整，请确认手机剩余空间足够（需再留约 2.5GB）")
        }
        if (out.exists()) out.delete()
        if (!tmp.renameTo(out)) throw IllegalStateException("权重文件落盘失败")
        return out
    }
}
