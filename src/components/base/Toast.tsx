import { useEffect, useRef } from 'react'
import { Toaster, toast } from 'sonner'
import { useTranslate } from '../../i18n/index.js'
import { dismissToast, useToast } from './toastState.js'

/**
 * Sonner 消息弹窗：showToast 的原有调用方式不变，这里把状态桥接到 Sonner，
 * 文案在渲染时按当前语言翻译，带链接/动作的提示保留可点按钮。
 */
export const Toast = () => {
  const t = useTranslate()
  const { id, message, action } = useToast()
  const shownId = useRef(0)

  useEffect(() => {
    if (!message || shownId.current === id) {
      return
    }
    shownId.current = id
    const text = typeof message === 'string' ? message : t(message.key, message.params)
    const isError = typeof message !== 'string' && message.type === 'error'
    const link = typeof message === 'string' ? undefined : message.link
    const options = {
      duration: link || action ? 5000 : 3000,
      action: action
        ? { label: t(action.label.key, action.label.params), onClick: () => { action.onClick(); dismissToast() } }
        : link
          ? { label: t(link.key), onClick: () => window.open(link.href, '_blank', 'noreferrer') }
          : undefined,
      onDismiss: dismissToast,
      onAutoClose: dismissToast,
    }
    if (isError) {
      toast.error(text, options)
    } else {
      toast(text, options)
    }
  }, [id, message, action, t])

  return <Toaster position="top-center" richColors closeButton toastOptions={{ style: { borderRadius: 14 } }} />
}
