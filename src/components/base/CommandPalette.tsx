import { Command } from 'cmdk'
import { useMemo } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useSettings, setLocale, setThemePreference } from '../../services/settings.js'
import { useChatStore, newChat, selectSession } from '../../services/chat/store.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { Modal } from './Modal.js'
import styles from './CommandPalette.module.css'

/** cmdk 搜索面板：Ctrl/⌘+K 搜会话与命令，方向键/回车由 cmdk 处理 */
export const CommandPalette = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const locale = useSettings((state) => state.locale)
  const commands = useMemo(() => [
    ...sessions.map((session) => ({ key: `session:${session.id}`, label: session.title || t('untitledChat'), detail: t('commandOpenSession'), keywords: ['open', 'session', 'chat', '对话', '会话'], run: () => selectSession(session.id) })),
    { key: 'new', label: t('newChat'), detail: t('commandAction'), keywords: ['new', 'create', '新建'], run: newChat },
    { key: 'settings', label: t('settings'), detail: t('commandAction'), keywords: ['settings', '设置'], run: () => openSettings('general') },
    { key: 'theme', label: t('commandToggleTheme'), detail: t('commandAction'), keywords: ['theme', 'dark', 'light', '主题', '深色', '浅色'], run: () => setThemePreference(document.body.classList.contains('dark') ? 'light' : 'dark') },
    { key: 'locale', label: t('commandToggleLanguage'), detail: t('commandAction'), keywords: ['language', 'locale', '中文', 'English', '语言'], run: () => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN') },
  ], [sessions, t, locale])

  if (!open) {
    return null
  }
  return (
    <Modal title={t('commandPaletteTitle')} onClose={onClose} className={styles.modal} mainClassName={styles.main}>
      <Command label={t('commandPaletteTitle')} loop>
        <Command.Input autoFocus className={styles.input} placeholder={t('commandPalettePlaceholder')} />
        <Command.List className={styles.results}>
          <Command.Empty className={styles.empty}>{t('commandNoResults')}</Command.Empty>
          {commands.map((command) => (
            <Command.Item
              key={command.key}
              value={`${command.label} ${command.detail}`}
              keywords={command.keywords}
              className={styles.option}
              onSelect={() => { command.run(); onClose() }}
            >
              <span>{command.label}</span>
              <small>{command.detail}</small>
            </Command.Item>
          ))}
        </Command.List>
      </Command>
    </Modal>
  )
}
