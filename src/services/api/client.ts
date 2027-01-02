import { translate, type TranslationMessage } from '../../i18n/index.js'
import { resizeUploadImage } from '../../utils/resizeUploadImage.js'
import { readMessageEvent } from './parseEvent.js'
import { readServerSentEvents } from './sse.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  FileObject,
  FilePurpose,
  MessageStreamEvent,
} from './types.js'

/** 构建期 API 地址，默认 https://api.deepseek.com；本地开发支持开发服务器代理 */
export const API_ORIGIN = __API_ORIGIN__
/** Anthropic 兼容接口的前缀 */
const ANTHROPIC_BASE_URL = `${API_ORIGIN}/anthropic/v1`
/** 引用 Files API 上传的图片、调用 Anthropic 兼容 Files API 时必须携带 */
const FILES_BETA = 'files-api-2025-04-14'

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在 message_stop 之前结束 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  try {
    const body: unknown = JSON.parse(text)
    if (isErrorBody(body)) {
      message = body.error.message
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status)
}

export const request = async (url: string, init: RequestInit): Promise<Response> => {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) {
    throw await readErrorResponse(response)
  }
  return response
}

const anthropicHeaders = (apiKey: string, beta: boolean): Record<string, string> => ({
  // DeepSeek 兼容接口的鉴权方式，也可使用 Authorization: Bearer。
  'x-api-key': apiKey,
  // Files API 和通过 file_id 引用图片时必传；纯文本聊天无需携带。
  ...(beta ? { 'anthropic-beta': FILES_BETA } : {}),
})

/** 用 GET /models 校验 API Key（不产生费用） */
export const verifyApiKey = async (apiKey: string, signal?: AbortSignal): Promise<void> => {
  await request(`${API_ORIGIN}/models`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  })
}

const cleanBaseUrl = (url: string) => url.trim().replace(/\/+$/, '')

export const testCustomConnection = async (url: string, apiKey: string, signal?: AbortSignal) => {
  const response = await request(`${cleanBaseUrl(url)}/models`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  })
  const body: unknown = await response.json().catch(() => null)
  const data =
    typeof body === 'object' && body !== null && 'data' in body
      ? (body as { data?: unknown }).data
      : null
  return { count: Array.isArray(data) ? data.length : null }
}

export type OpenAIMessage = { role: 'system' | 'user' | 'assistant'; content: string }
export async function* streamOpenAIMessage(
  url: string,
  apiKey: string,
  model: string,
  messages: OpenAIMessage[],
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const response = await request(`${cleanBaseUrl(url)}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ model, messages, stream: true }),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
  let index = 0
  let started = false
  let openBlock: 'text' | 'thinking' | null = null
  for await (const { data } of readServerSentEvents(response.body, signal)) {
    if (data === '[DONE]') {
      if (!started) { yield { type: 'message_start', message: { id: 'openai', model } } }
      if (openBlock) { yield { type: 'content_block_stop', index } as MessageStreamEvent }
      yield { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null } }
      yield { type: 'message_stop' } as MessageStreamEvent
      return
    }
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      continue
    }
    if (!payload || typeof payload !== 'object') { continue }
    const item = payload as {
      error?: { message?: string }
      choices?: Array<{ delta?: { content?: unknown; reasoning_content?: unknown } }>
    }
    if (item.error?.message) { throw new ApiError('stream', item.error.message) }
    const delta = item.choices?.[0]?.delta
    if (!delta) { continue }
    const content = typeof delta.content === 'string' ? delta.content : ''
    const reasoning = typeof delta.reasoning_content === 'string' ? delta.reasoning_content : ''
    if (!started) {
      started = true
      yield { type: 'message_start', message: { id: 'openai', model } }
    }
    for (const [type, text] of [
      ['text', content],
      ['thinking', reasoning],
    ] as const) {
      if (!text) { continue }
      if (openBlock !== type) {
        if (openBlock) {
          yield { type: 'content_block_stop', index } as MessageStreamEvent
          index++
        }
        yield {
          type: 'content_block_start',
          index,
          content_block:
            type === 'text'
              ? { type: 'text', text: '' }
              : { type: 'thinking', thinking: '', signature: '' },
        } as MessageStreamEvent
        openBlock = type
      }
      yield {
        type: 'content_block_delta',
        index,
        delta:
          type === 'text'
            ? { type: 'text_delta', text }
            : { type: 'thinking_delta', thinking: text },
      } as MessageStreamEvent
    }
  }
  throw new ApiError('interrupted', '')
}

/**
 * POST /anthropic/v1/files 上传附件（不设过期时间，会话里的历史附件一直可用）。
 * purpose 为 null 时不传该字段（图片）；purpose 必须排在 file 之前。
 */
export const uploadFile = async (
  apiKey: string,
  file: File,
  purpose: FilePurpose | null,
  signal?: AbortSignal
): Promise<FileObject> => {
  const form = new FormData()
  if (purpose) {
    form.append('purpose', purpose)
  }
  form.append('file', purpose === null ? await resizeUploadImage(file, signal) : file)
  const response = await request(`${ANTHROPIC_BASE_URL}/files`, {
    method: 'POST',
    headers: anthropicHeaders(apiKey, true),
    body: form,
    signal,
  })
  return (await response.json()) as FileObject
}

/** DELETE /anthropic/v1/files/{file_id} */
export const deleteFile = async (apiKey: string, fileId: string): Promise<void> => {
  await request(`${ANTHROPIC_BASE_URL}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: anthropicHeaders(apiKey, true),
  })
}

const hasFile = (body: CreateMessageRequest) =>
  body.messages.some(
    (message) =>
      typeof message.content !== 'string' &&
      message.content.some((block) => block.type === 'image' || block.type === 'document')
  )

/**
 * POST /anthropic/v1/messages（stream: true），逐个产出流式事件，收到 message_stop 时结束。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 */
export async function* streamMessage(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const response = await request(`${ANTHROPIC_BASE_URL}/messages`, {
    method: 'POST',
    headers: {
      ...anthropicHeaders(apiKey, hasFile(body)),
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ ...body, stream: true }),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
  for await (const { event: eventName, data } of readServerSentEvents(response.body, signal)) {
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      if (eventName !== 'error') {
        continue
      }
    }
    if (isErrorBody(payload)) {
      throw new ApiError('stream', payload.error.message)
    }
    if (eventName === 'error') {
      throw new ApiError('stream', data)
    }
    const event = readMessageEvent(payload)
    if (!event) {
      continue
    }
    yield event
    if (event.type === 'message_stop') {
      return
    }
  }
  // 服务端没有提供错误内容时保持为空，不推测断流原因。
  throw new ApiError('interrupted', '')
}

/** ── 模型渠道（自写）：/models 拉取、三种格式流式、WebLLM 本地 ── */
import type { Channel } from '../channels.js'
import { nextKey } from '../channels.js'

const channelHeaders = (ch: Channel, key: string): Record<string, string> =>
  ch.format === 'anthropic-messages'
    ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
    : { Authorization: `Bearer ${key}` }

export const fetchChannelModels = async (ch: Channel): Promise<string[]> => {
  if (ch.format === 'webllm' || ch.format === 'builtin') {return ch.models.split('\n').map((s) => s.trim()).filter(Boolean)}
  if (!ch.baseUrl.trim()) {throw new ApiError('protocol', '先填 Base URL')}
  const key = nextKey(ch)
  if (!key) {throw new ApiError('protocol', '先填 API Key')}
  const res = await request(`${cleanBaseUrl(ch.baseUrl)}/models`, {
    method: 'GET', headers: channelHeaders(ch, key),
  })
  const body = (await res.json().catch(() => null)) as
    { data?: Array<{ id?: string; name?: string }>; models?: Array<{ id?: string; name?: string }> } | null
  const list = [...(body?.data ?? []), ...(body?.models ?? [])]
    .map((m) => m.id ?? m.name ?? '').filter(Boolean)
  if (!list.length) {throw new ApiError('protocol', '接口没返回模型列表，可手动填模型名')}
  return [...new Set(list)]
}

export const testChannel = async (ch: Channel): Promise<number> =>
  (await fetchChannelModels(ch)).length

const textEvents = (model: string) => {
  let started = false
  return {
    *push(text: string): Generator<MessageStreamEvent> {
      if (!text) {return}
      if (!started) {
        started = true
        yield { type: 'message_start', message: { id: 'channel', model } }
        yield { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } as MessageStreamEvent
      }
      yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } as MessageStreamEvent
    },
    *done(): Generator<MessageStreamEvent> {
      if (!started) {
        yield { type: 'message_start', message: { id: 'channel', model } }
        yield { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } as MessageStreamEvent
      }
      yield { type: 'content_block_stop', index: 0 } as MessageStreamEvent
      yield { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null } }
      yield { type: 'message_stop' } as MessageStreamEvent
    },
  }
}


/** 玄曜内置模型：默认 Qwen3-4B-ONNX（q4f16 权重约 2.83GB + 分词器约 9MB，
 * 首次约 2.84GB），弱设备可切 Qwen3-1.7B-ONNX（q4f16 约 1.44GB）。
 * 权重塞不进仓库，首次发送从 Hugging Face CDN 自动加载并由浏览器缓存，
 * 之后离线可用；用户不用填 Key、不用手动下载。4B 只有 q4f16 权重，必须 WebGPU。 */
const BUILTIN_MODELS: Record<string, { label: string; size: string; gpuOnly: boolean }> = {
  'onnx-community/Qwen3-4B-ONNX': { label: 'Qwen3-4B', size: '约 2.84GB', gpuOnly: true },
  'onnx-community/Qwen3-1.7B-ONNX': { label: 'Qwen3-1.7B', size: '约 1.44GB', gpuOnly: false },
}
type BuiltinPipeline = (
  messages: OpenAIMessage[],
  options: Record<string, unknown>
) => Promise<unknown>
type BuiltinEngine = { generate: BuiltinPipeline; TextStreamer: new (t: unknown, o: Record<string, unknown>) => unknown; tokenizer: unknown }
let builtinEngine: { model: string; promise: Promise<BuiltinEngine> } | null = null
const loadBuiltin = (model: string, onProgress?: (text: string) => void) => {
  if (builtinEngine?.model !== model) {
    const meta = BUILTIN_MODELS[model] ?? { label: model, size: '较大', gpuOnly: false }
    const promise = (async (): Promise<BuiltinEngine> => {
      const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator
      if (meta.gpuOnly && !hasGpu) {
        // 安卓 WebView 多半没有 WebGPU：自动降到 1.7B（wasm q8 约 1.75GB，会慢），不让默认内置直接报错
        onProgress?.(`${meta.label} 需要 WebGPU，当前设备不支持，自动切到 Qwen3-1.7B（首次约 1.75GB）`)
        return loadBuiltin('onnx-community/Qwen3-1.7B-ONNX', onProgress)
      }
      const tf = await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js' as string)
      tf.env.allowLocalModels = false
      let lastPct = -10
      const generate = await tf.pipeline('text-generation', model, {
        dtype: hasGpu ? 'q4f16' : 'q8',
        device: hasGpu ? 'webgpu' : 'wasm',
        progress_callback: (p: { status?: string; progress?: number; file?: string }) => {
          if (p.status === 'progress' && typeof p.progress === 'number' && p.progress - lastPct >= 10) {
            lastPct = p.progress
            onProgress?.(`玄曜内置 ${meta.label} 加载中 ${Math.round(p.progress)}%（首次${meta.size}，之后离线可用）`)
          }
        },
      })
      return { generate, TextStreamer: tf.TextStreamer, tokenizer: generate.tokenizer }
    })().catch((e) => { if (builtinEngine?.model === model) {builtinEngine = null} throw e })
    builtinEngine = { model, promise }
  }
  return builtinEngine.promise
}

/** 去掉 Qwen3 可能输出的 <think>…</think>，跨 chunk 也处理 */
const stripThink = () => {
  let buf = ''
  let inThink = false
  return {
    push(text: string): string {
      buf += text
      let out = ''
      for (;;) {
        if (inThink) {
          const end = buf.indexOf('</think>')
          if (end < 0) { buf = buf.slice(-8); break }
          buf = buf.slice(end + 8); inThink = false
        } else {
          const start = buf.indexOf('<think>')
          if (start < 0) {
            const keep = Math.min(buf.length, 7)
            out += buf.slice(0, buf.length - keep); buf = buf.slice(buf.length - keep); break
          }
          out += buf.slice(0, start); buf = buf.slice(start + 7); inThink = true
        }
      }
      return out
    },
    flush(): string { const out = inThink ? '' : buf; buf = ''; return out },
  }
}


/** 复读循环检测：尾部同一 4–24 字片段连续重复 >=4 次判定为循环。 */
const isRepeating = (text: string): boolean => {
  if (text.length < 32) return false
  const tail = text.slice(-240)
  for (let len = 4; len <= 24; len += 1) {
    const unit = tail.slice(-len)
    if (!unit.trim()) continue
    let count = 0
    let end = tail.length
    while (end >= len && tail.slice(end - len, end) === unit) { count += 1; end -= len }
    if (count >= 4) return true
  }
  return false
}

/** 安卓 App 原生：Google Gemma 4 E2B（int4 .litertlm 约 2.48GB）权重不进包，
 * 首次使用从 HF 下载（进度经 onStatus 回报）校验后 LiteRT-LM 离线生成，不填 Key。 */
type XuanyaoNativeBridge = {
  isAvailable: () => boolean
  generate: (id: string, prompt: string) => void
  stop: () => void
}
const nativeBridge = (): XuanyaoNativeBridge | null => {
  const b = (globalThis as { XuanyaoNative?: XuanyaoNativeBridge }).XuanyaoNative
  try { return b && b.isAvailable() ? b : null } catch { return null }
}
async function* streamNativeBuiltin(
  bridge: XuanyaoNativeBridge, messages: OpenAIMessage[], signal: AbortSignal,
  onProgress?: (text: string) => void
): AsyncGenerator<string> {
  // 1B 小模型：系统提示极简化。长提示+日期/星期/Web/中文串会被整段复读（真机实证），
  // 所以原生桥只给一句话，不透传上游 system 与 latestReminder。
  const recent = messages.filter((m) => m.role !== 'system' && m.content.trim()).slice(-12)
  // 末尾必须是 user：续写/重新生成时末尾是 assistant，桥会抛「没有用户消息」
  if (!recent.length || recent[recent.length - 1].role !== 'user') {
    recent.push({ role: 'user', content: '请继续回答。' })
  }
  const prompt = JSON.stringify([
    { role: 'system', content: '你是玄曜。用中文简洁回答。' },
    ...recent.map((m) => ({ role: m.role, content: m.content })),
  ])
  const id = `native-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const queue: string[] = []
  let wake: (() => void) | null = null
  let done = false
  let failure: string | null = null
  const g = globalThis as Record<string, unknown>
  const prevToken = g.__xuanyaoNativeToken
  const prevDone = g.__xuanyaoNativeDone
  const prevError = g.__xuanyaoNativeError
  const prevStatus = g.__xuanyaoNativeStatus
  g.__xuanyaoNativeToken = (rid: string, text: string) => { if (rid === id) { queue.push(text); wake?.(); wake = null } }
  g.__xuanyaoNativeDone = (rid: string) => { if (rid === id) { done = true; wake?.(); wake = null } }
  g.__xuanyaoNativeError = (rid: string, text: string) => { if (rid === id) { failure = text; done = true; wake?.(); wake = null } }
  g.__xuanyaoNativeStatus = (rid: string, text: string) => { if (rid === id) { onProgress?.(text) } }
  onProgress?.('Gemma 4 E2B 准备中（首次需下载约 2.48GB，之后离线聊）…')
  bridge.generate(id, prompt)
  const filter = stripThink()
  let emitted = ''
  try {
    while (!done || queue.length) {
      if (signal.aborted) { bridge.stop(); throw new DOMException('aborted', 'AbortError') }
      if (!queue.length) { await new Promise<void>((r) => { wake = r }) }
      while (queue.length) {
        const text = filter.push(queue.shift() as string)
        if (text) {
          emitted += text
          // 复读检测：同一短语连刷 4 次以上就截断停生成，不让循环刷满屏
          if (isRepeating(emitted)) { bridge.stop(); queue.length = 0; done = true; break }
          yield text
        }
      }
    }
    const tail = filter.flush()
    if (tail) { yield tail }
    if (failure) { throw new Error(failure) }
  } finally {
    g.__xuanyaoNativeToken = prevToken
    g.__xuanyaoNativeDone = prevDone
    g.__xuanyaoNativeError = prevError
    g.__xuanyaoNativeStatus = prevStatus
  }
}

async function* streamBuiltin(
  model: string, messages: OpenAIMessage[], signal: AbortSignal,
  onProgress?: (text: string) => void
): AsyncGenerator<string> {
  const meta = BUILTIN_MODELS[model] ?? { label: model, size: '较大', gpuOnly: false }
  const notify = onProgress ?? ((text: string) => {
    void import('../../components/base/toastState.js').then((m) => m.showToast(text, { duration: 8000 })).catch(() => {})
  })
  notify(`玄曜内置 ${meta.label} 加载中…（首次${meta.size}，WiFi 和流量都能下载，之后离线可用）`)
  const { generate, TextStreamer, tokenizer } = await loadBuiltin(model, notify)
  const queue: string[] = []
  let wake: (() => void) | null = null
  let done = false
  let failure: unknown = null
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true, skip_special_tokens: true,
    callback_function: (text: string) => { queue.push(text); wake?.(); wake = null },
  })
  const recent = messages.slice(-13).map((m) => ({ ...m }))
  const sys = recent.find((m) => m.role === 'system')
  if (sys) {sys.content = `${sys.content}\n/no_think`} else {recent.unshift({ role: 'system', content: '你是玄曜，回答简洁有用。/no_think' })}
  const run = generate(recent, {
    max_new_tokens: 1024, do_sample: true, temperature: 0.7, top_p: 0.8, top_k: 20, streamer,
  }).then(() => { done = true; wake?.() }, (e: unknown) => { failure = e; done = true; wake?.() })
  const filter = stripThink()
  while (!done || queue.length) {
    if (signal.aborted) {throw new DOMException('aborted', 'AbortError')}
    if (!queue.length) {await new Promise<void>((r) => { wake = r })}
    while (queue.length) {
      const text = filter.push(queue.shift() as string)
      if (text) {yield text}
    }
  }
  const tail = filter.flush()
  if (tail) {yield tail}
  await run
  if (failure) {throw failure instanceof Error ? failure : new Error(String(failure))}
}

export async function* streamChannel(
  ch: Channel, messages: OpenAIMessage[], signal: AbortSignal,
  onProgress?: (text: string) => void
): AsyncGenerator<MessageStreamEvent> {
  const model = ch.model.trim()
  const ev = textEvents(model)
  if (ch.format === 'builtin') {
    const bridge = nativeBridge()
    const source = bridge
      ? streamNativeBuiltin(bridge, messages, signal, onProgress)
      : streamBuiltin(model, messages, signal, onProgress)
    for await (const text of source) {
      yield* ev.push(text)
    }
    yield* ev.done()
    return
  }
  if (ch.format === 'webllm') {
    // 本地小模型：首次使用从 CDN 加载 WebLLM 并下载模型权重（浏览器缓存）
    onProgress?.('正在加载本地模型（首次需下载，WiFi 和流量都能下载）…')
    const webllm = await import(/* @vite-ignore */ 'https://esm.run/@mlc-ai/web-llm' as string)
    const engine = await webllm.CreateMLCEngine(model, {
      initProgressCallback: (p: { text: string }) => onProgress?.(p.text),
    })
    const stream = await engine.chat.completions.create({ messages, stream: true })
    for await (const chunk of stream) {
      if (signal.aborted) {throw new DOMException('aborted', 'AbortError')}
      yield* ev.push(chunk.choices?.[0]?.delta?.content ?? '')
    }
    yield* ev.done()
    return
  }
  const key = nextKey(ch)
  const base = cleanBaseUrl(ch.baseUrl)
  const isAnthropic = ch.format === 'anthropic-messages'
  const isResponses = ch.format === 'openai-responses'
  const url = isAnthropic ? `${base}/messages` : isResponses ? `${base}/responses` : `${base}/chat/completions`
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
  const rest = messages.filter((m) => m.role !== 'system')
  const body = isAnthropic
    ? { model, max_tokens: 8192, system, messages: rest, stream: true }
    : isResponses
      ? { model, input: messages, stream: true }
      : { model, messages, stream: true }
  const response = await request(url, {
    method: 'POST',
    headers: { ...channelHeaders(ch, key), 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body), signal,
  })
  if (!response.body) {throw new ApiError('protocol', '')}
  for await (const { data } of readServerSentEvents(response.body, signal)) {
    if (data === '[DONE]') {break}
    let payload: Record<string, unknown>
    try { payload = JSON.parse(data) as Record<string, unknown> } catch { continue }
    if (isErrorBody(payload)) {throw new ApiError('stream', payload.error.message)}
    let text = ''
    if (isAnthropic) {
      const delta = payload.delta as { type?: string; text?: string } | undefined
      if (payload.type === 'content_block_delta' && delta?.type === 'text_delta') {text = delta.text ?? ''}
    } else if (isResponses) {
      if (payload.type === 'response.output_text.delta') {text = String(payload.delta ?? '')}
    } else {
      const choices = payload.choices as Array<{ delta?: { content?: string } }> | undefined
      text = choices?.[0]?.delta?.content ?? ''
    }
    yield* ev.push(text)
  }
  yield* ev.done()
}
