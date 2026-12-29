/** 安卓原生语音桥（SpeechRecognizer + 系统 TTS），不依赖 API Key。网页版无此桥时走原 API 路径。 */
type NativeVoiceBridge = {
  voiceAvailable?: () => boolean
  micGranted?: () => boolean
  startListening?: (locale: string) => void
  stopListening?: () => void
  speak?: (text: string, voice: string) => void
  stopSpeaking?: () => void
}

const bridge = (): NativeVoiceBridge | null => {
  const b = (globalThis as { XuanyaoNative?: NativeVoiceBridge }).XuanyaoNative
  return b && typeof b.speak === 'function' ? b : null
}

export const hasNativeVoice = () => bridge() !== null

export const nativeSpeak = (text: string, voice: string) => bridge()?.speak?.(text, voice)
export const nativeStopSpeaking = () => bridge()?.stopSpeaking?.()
export const nativeStartListening = (locale: string) => bridge()?.startListening?.(locale)
export const nativeStopListening = () => bridge()?.stopListening?.()

type VoiceHandlers = {
  onResult?: (text: string) => void
  onState?: (state: string) => void
  onError?: (text: string) => void
}

export const setNativeVoiceHandlers = (handlers: VoiceHandlers) => {
  const g = globalThis as Record<string, unknown>
  g.__xuanyaoSpeechResult = handlers.onResult
  g.__xuanyaoVoiceState = handlers.onState
  g.__xuanyaoVoiceError = handlers.onError
}
