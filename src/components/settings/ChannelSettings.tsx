import { useState, type CSSProperties } from 'react'
import {
  PRESETS, addChannel, modelList, removeChannel, setActiveChannel, updateChannel, useChannels,
  type ChannelFormat,
} from '../../services/channels.js'
import { fetchChannelModels, testChannel } from '../../services/api/client.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'

const box: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 0', fontSize: 14 }
const row: CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }
const input: CSSProperties = {
  flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 10,
  border: '1px solid var(--dsw-alias-border-l2-darkmode-thin, #ddd)',
  background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 14,
}
const chip = (active: boolean): CSSProperties => ({
  padding: '6px 12px', borderRadius: 999, cursor: 'pointer', font: 'inherit', fontSize: 13,
  border: '1px solid rgba(77,107,254,.35)',
  background: active ? 'rgba(77,107,254,.14)' : 'transparent', color: 'inherit',
})

/** 模型渠道管理：预设 + 自定义，模型不限制任意填，多 Key 轮换 */
export const ChannelSettings = () => {
  const { channels, activeId } = useChannels()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const ch = channels.find((c) => c.id === activeId) ?? channels[0]
  if (!ch) {return null}
  const run = async (fn: () => Promise<string>) => {
    setBusy(true); setStatus('')
    try { const m = await fn(); setStatus(m); showToast(m) } catch (e) { const m = `失败：${e instanceof Error ? e.message : String(e)}`; setStatus(m); showToast(m) }
    finally { setBusy(false) }
  }
  return (
    <div style={box}>
      <div style={{ fontWeight: 600 }}>模型渠道（模型不限制，任意填）</div>
      <div style={row}>
        {channels.map((c) => (
          <button key={c.id} type="button" style={chip(c.id === activeId)} onClick={() => setActiveChannel(c.id)}>
            {c.name}{c.id === activeId ? ' · 使用中' : ''}
          </button>
        ))}
      </div>
      <div style={row}>
        <span style={{ opacity: 0.65, fontSize: 13 }}>添加预设：</span>
        {PRESETS.map((p) => (
          <button key={p.preset} type="button" style={chip(false)} onClick={() => addChannel(p)}>{p.name}</button>
        ))}
        <button type="button" style={chip(false)} onClick={() => addChannel()}>+ 自定义</button>
      </div>
      <div style={row}>
        <input style={input} value={ch.name} placeholder="名称" onChange={(e) => updateChannel(ch.id, { name: e.target.value })} />
        <select style={{ ...input, flex: '0 0 190px' }} value={ch.format}
          onChange={(e) => updateChannel(ch.id, { format: e.target.value as ChannelFormat })}>
          <option value="openai-completions">openai-completions</option>
          <option value="openai-responses">openai-responses</option>
          <option value="anthropic-messages">anthropic-messages</option>
          <option value="webllm">本地 WebLLM</option>
          <option value="builtin">玄曜内置（免 Key）</option>
        </select>
      </div>
      {ch.format !== 'webllm' && ch.format !== 'builtin' ? (
        <>
          <input style={input} value={ch.baseUrl} placeholder="Base URL，如 https://api.example.com/v1"
            onChange={(e) => updateChannel(ch.id, { baseUrl: e.target.value })} />
          <textarea style={{ ...input, minHeight: 56 }} value={ch.keys} placeholder={'API Key（多 Key 一行一个，轮换使用）'}
            onChange={(e) => updateChannel(ch.id, { keys: e.target.value })} />
        </>
      ) : (
        <div style={{ opacity: 0.7, fontSize: 13 }}>{ch.format === 'builtin' ? '玄曜内置默认 Qwen3-4B：不用填 Key，首次发送自动加载约 2.84GB 并缓存，之后离线可用，需要 WebGPU 和足够内存，WiFi 和流量都能下载。无 WebGPU 时自动降到 Qwen3-1.7B（wasm 约 1.75GB，会慢）；弱设备也可手动切 1.7B（WebGPU 约 1.44GB）。' : '本地小模型在浏览器里跑，首次使用下载权重（约 2–3GB，WiFi 和流量都能下载），之后离线可用。需要 WebGPU。'}</div>
      )}
      <textarea style={{ ...input, minHeight: 64 }} value={ch.models} placeholder={'模型列表，一行一个，任意填'}
        onChange={(e) => updateChannel(ch.id, { models: e.target.value })} />
      <div style={row}>
        <span>当前模型</span>
        <input style={input} value={ch.model} placeholder="任意模型名" list="xuanyao-channel-models"
          onChange={(e) => updateChannel(ch.id, { model: e.target.value })} />
        <datalist id="xuanyao-channel-models">
          {modelList(ch).map((m) => <option key={m} value={m} />)}
        </datalist>
      </div>
      <div style={row}>
        <Button size="m" disabled={busy} onClick={() => void run(async () => {
          const models = await fetchChannelModels(ch)
          if (models.length) {updateChannel(ch.id, { models: models.join('\n'), model: ch.model || models[0] })}
          return `拉取到 ${models.length} 个模型`
        })}>拉取 /models</Button>
        <Button size="m" disabled={busy} onClick={() => void run(async () =>
          `连接成功，${await testChannel(ch)} 个模型`)}>测试连接</Button>
        <Button size="m" variant="dangerOutlined" disabled={channels.length <= 1}
          onClick={() => removeChannel(ch.id)}>删除渠道</Button>
      </div>
      {status ? <div style={{ fontSize: 13, opacity: 0.8 }}>{status}</div> : null}
    </div>
  )
}
