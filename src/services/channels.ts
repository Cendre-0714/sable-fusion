import { create } from 'zustand'

/** 模型渠道（自写，参考 dsh Go 的渠道设计思路）：模型不限制，任意填。 */
export type ChannelFormat = 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'webllm' | 'builtin'
export type Channel = {
  id: string
  name: string
  baseUrl: string
  format: ChannelFormat
  /** 多 Key，一行一个，轮换使用 */
  keys: string
  /** 模型列表，一行一个，任意填 */
  models: string
  model: string
  preset?: string
}

export const PRESETS: Omit<Channel, 'id' | 'keys' | 'model'>[] = [
  { name: '玄曜内置（免 Key）', baseUrl: '', format: 'builtin', models: 'onnx-community/Qwen3-4B-ONNX\nonnx-community/Qwen3-1.7B-ONNX', preset: 'builtin' },
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/anthropic/v1', format: 'anthropic-messages', models: 'deepseek-flash\ndeepseek-v4-pro', preset: 'deepseek' },
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', format: 'openai-responses', models: 'gpt-5.5\ngpt-5.5-mini', preset: 'openai' },
  { name: 'Claude', baseUrl: 'https://api.anthropic.com/v1', format: 'anthropic-messages', models: 'claude-sonnet-4-5\nclaude-opus-4-5', preset: 'claude' },
  { name: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', format: 'openai-completions', models: 'kimi-k2.5\nmoonshot-v1-128k', preset: 'kimi' },
  { name: 'GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', format: 'openai-completions', models: 'glm-5\nglm-4.7', preset: 'glm' },
  { name: '通义', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', format: 'openai-completions', models: 'qwen3-max\nqwen3-coder-plus', preset: 'qwen' },
  { name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', format: 'openai-completions', models: 'deepseek-ai/DeepSeek-V4\nQwen/Qwen3-235B-A22B', preset: 'siliconflow' },
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', format: 'openai-completions', models: 'openai/gpt-5.5\nanthropic/claude-sonnet-4.5', preset: 'openrouter' },
  { name: 'Grok', baseUrl: 'https://api.x.ai/v1', format: 'openai-responses', models: 'grok-4.7\ngrok-4.3', preset: 'grok' },
  { name: '豆包（火山方舟）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', format: 'openai-completions', models: 'doubao-seed-2-2-turbo-261215', preset: 'doubao' },
  { name: '元宝 / 腾讯混元', baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1', format: 'openai-completions', models: 'hunyuan-turbos-latest\nhunyuan-large', preset: 'hunyuan' },
  { name: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', format: 'openai-completions', models: 'gemini-3-pro\ngemini-3-flash', preset: 'gemini' },
  { name: '本地模型 WebLLM', baseUrl: '', format: 'webllm', models: 'Qwen3-4B-q4f16_1-MLC\nLlama-3.2-3B-Instruct-q4f16_1-MLC\nPhi-3.5-mini-instruct-q4f16_1-MLC', preset: 'webllm' },
]

const KEY = 'sable:channels'
const read = () => { try { return localStorage.getItem(KEY) } catch { return null } }
const write = (v: string) => { try { localStorage.setItem(KEY, v) } catch { /* ignore */ } }
const uid = () => Math.random().toString(36).slice(2, 10)
export const makeChannel = (p?: Partial<Channel>): Channel => ({
  id: uid(), name: '自定义渠道', baseUrl: 'https://api.example.com/v1',
  format: 'openai-completions', keys: '', models: '', model: '', ...p,
})

type State = { channels: Channel[]; activeId: string }
const initial = (): State => {
  try {
    const saved = JSON.parse(read() ?? 'null') as State | null
    if (saved?.channels?.length) {
      if (!saved.channels.some((c) => c.format === 'builtin')) {
        const builtin = makeChannel({ ...PRESETS[0], model: PRESETS[0].models.split('\n')[0] })
        return { channels: [builtin, ...saved.channels], activeId: saved.activeId }
      }
      // 旧版内置 Qwen2.5-0.5B 太弱，自动升级到 Qwen3-4B（保留 1.7B 弱设备备选）
      const channels = saved.channels.map((c) =>
        c.format === 'builtin' && (c.model.includes('Qwen2.5-0.5B') || !c.model.trim())
          ? { ...c, models: PRESETS[0].models, model: PRESETS[0].models.split('\n')[0] }
          : c)
      return { channels, activeId: saved.activeId }
    }
  } catch { /* ignore */ }
  const builtin = makeChannel({ ...PRESETS[0], model: PRESETS[0].models.split('\n')[0] })
  return { channels: [builtin], activeId: builtin.id }
}

export const useChannels = create<State>(() => { const s = initial(); write(JSON.stringify(s)); return s })
const save = (s: State) => { useChannels.setState(s); write(JSON.stringify(s)) }

export const activeChannel = (): Channel =>
  useChannels.getState().channels.find((c) => c.id === useChannels.getState().activeId) ??
  useChannels.getState().channels[0]

export const addChannel = (preset?: (typeof PRESETS)[number]) => {
  const ch = makeChannel(preset ? { ...preset, model: preset.models.split('\n')[0] } : {})
  const s = useChannels.getState()
  save({ channels: [...s.channels, ch], activeId: ch.id })
}
export const updateChannel = (id: string, patch: Partial<Channel>) => {
  const s = useChannels.getState()
  save({ ...s, channels: s.channels.map((c) => (c.id === id ? { ...c, ...patch } : c)) })
}
export const removeChannel = (id: string) => {
  const s = useChannels.getState()
  const channels = s.channels.filter((c) => c.id !== id)
  if (!channels.length) {return}
  save({ channels, activeId: s.activeId === id ? channels[0].id : s.activeId })
}
export const setActiveChannel = (id: string) => save({ ...useChannels.getState(), activeId: id })

/** 多 Key 轮换：每次取下一个 */
const rotation = new Map<string, number>()
export const nextKey = (ch: Channel): string => {
  const keys = ch.keys.split('\n').map((k) => k.trim()).filter(Boolean)
  if (!keys.length) {return ''}
  const i = rotation.get(ch.id) ?? 0
  rotation.set(ch.id, i + 1)
  return keys[i % keys.length]
}
export const modelList = (ch: Channel): string[] =>
  [...new Set(ch.models.split('\n').map((m) => m.trim()).filter(Boolean))]
