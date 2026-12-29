import { create } from 'zustand'
import { useSettings } from '../../services/settings.js'
import { activeChannel } from '../../services/channels.js'

/** 设置弹窗的分组：通用设置 / 数据管理 */
export type SettingsSection = 'general' | 'data' | 'login'

/** 设置弹窗：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  section: 'general' as SettingsSection,
}))

export const openSettings = (section: SettingsSection) =>
  useSettingsDialog.setState({ open: true, section })

export const closeSettings = () => useSettingsDialog.setState({ open: false })

/** 当前服务未配置好时打开设置并选中所在的「数据管理」，返回是否已配置好 */
export const ensureApiKey = () => {
  const channel = activeChannel()
  // 玄曜内置 / 本地 WebLLM 免 Key，自带 Key 的渠道也不拦
  if (channel.format === 'builtin' || channel.format === 'webllm' || channel.keys.trim()) {
    return true
  }
  const settings = useSettings.getState()
  if (settings.serviceType === 'custom') {
    if (
      settings.customBaseUrl.trim() &&
      settings.customApiKey.trim() &&
      settings.customModel.trim()
    ) {
      return true
    }
    openSettings('data')
    return false
  }
  if (settings.apiKey) {
    return true
  }
  openSettings('data')
  return false
}
