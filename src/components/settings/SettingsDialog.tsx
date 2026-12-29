import clsx from 'clsx'
import { useRef, useState, type ReactNode } from 'react'
import {
  IconDarkOutline16,
  IconDataOutline16,
  IconDownloadOutline16,
  IconFollowsystemOutline16,
  IconLightOutline16,
  IconLoadingOutline16,
  IconSettingsOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import {
  BackupError,
  clearHistory,
  exportHistory,
  importHistory,
} from '../../services/chat/backup.js'
import { useIsMobile } from '../../app/viewport.js'
import { useChatStore } from '../../services/chat/store.js'
import { regionCodes, getRegionName, provinces } from '../../services/location.js'
import {
  isChineseBrowser,
  setLocale,
  setLocation,
  setThemePreference,
  setTtsVoice,
  useSettings,
  type ThemePreference,
} from '../../services/settings.js'
import { useTranslate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import { ApiKeyConfirm, ApiKeyField, useApiKeyEditor } from './ApiKeyField.js'
import { ChannelSettings } from './ChannelSettings.js'
import { closeSettings, useSettingsDialog, type SettingsSection } from './settingsDialogState.js'
import styles from './Settings.module.css'
import { xuanyaoIcon } from '../../assets/xuanyao-icon.js'
import { getAuthBase, getAuthUser, login, logout, register, sendCode, setAuthBase } from '../../services/auth.js'

/**
 * 设置弹窗：分「通用设置」（主题、语言、朗读音色、位置）与「数据管理」（API Key、导入、导出、删除）。
 * 桌面端为居中弹窗、左侧导航；移动端为底部弹层、导航横排在内容上方
 */
export const SettingsDialog = () => {
  const open = useSettingsDialog((state) => state.open)
  const historyImport = useHistoryImport()
  return open ? <SettingsContent historyImport={historyImport} /> : null
}

const sections: { value: SettingsSection; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'general',
    label: 'settingDialogAsideGeneralOptionLabel',
    icon: <IconSettingsOutline16 />,
  },
  { value: 'data', label: 'settingDialogAsideDataOptionLabel', icon: <IconDataOutline16 /> },
]

const SettingsContent = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  // 打开时按调用方指定的分组选中，之后在弹窗内切换
  const [section, setSection] = useState(() => useSettingsDialog.getState().section)
  // 切换分组不丢失正在输入的 API Key
  const apiKeyEditor = useApiKeyEditor()
  const historyDelete = useHistoryDelete()
  const replacingHistory = useChatStore((state) => state.importingHistory)
  const historyBusy = historyImport.busy || historyDelete.busy || replacingHistory
  return (
    <>
      <Modal
        title={t('settings')}
        closable
        className={styles.dialog}
        mainClassName={styles.dialogMain}
        onClose={() => {
          if (!historyDelete.busy) {
            historyImport.dismiss()
            closeSettings()
          }
        }}
      >
        <div role="tablist" className={styles.navigation}>
          {sections.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={section === item.value}
              className={clsx(styles.navItem, section === item.value && styles.navItemActive)}
              onClick={() => setSection(item.value)}
            >
              {item.icon}
              {t(item.label)}
            </button>
          ))}
        </div>
        <div role="tabpanel" className={styles.content}>
          {section === 'login' ? (
            <LoginSection onBack={() => setSection('general')} />
          ) : section === 'general' ? (
            <>
              <GroupTitle zh="账户" en="Account" />
              <ProfileRow />
              <NavRow zh="登录 / 注册（邮箱 · 全球手机号）" en="Sign in (email · global phone)" onClick={() => setSection('login')} />
              <NavRow zh="账号管理（本地资料）" en="Account management (local profile)" onClick={() => setSection('data')} />
              <NavRow zh="模型渠道与 API Key" en="Model channels & API key" onClick={() => setSection('data')} />
              <GroupTitle zh="应用" en="App" />
              <LocaleSetting />
              <ThemeSetting />
              <LocationSetting />
              <GroupTitle zh="语音" en="Voice" />
              <TtsVoiceSetting />
              <GroupTitle zh="关于" en="About" />
              <NavRow zh="玄曜版本 1.2 · 内置 Qwen3-4B" en="Xuanyao 1.2 · built-in Qwen3-4B" />
              <NavRow
                zh="检查更新"
                en="Check for updates"
                onClick={() => showToast('已是最新版本')}
              />
              <NavRow zh="帮助与反馈" en="Help & feedback" href="https://github.com/Cendre-0714/sable-fusion/issues" />
            </>
          ) : (
            <>
              <ApiKeyField editor={apiKeyEditor} />
              <ChannelSettings />
              <ImportHistory historyImport={historyImport} disabled={historyBusy} />
              <ExportHistory disabled={historyBusy} />
              <SettingCell
                label={t('deleteAllSessions')}
                status={null}
                action={
                  <Button
                    variant="dangerOutlined"
                    size="m"
                    className={styles.cellButton}
                    disabled={historyBusy}
                    onClick={historyDelete.open}
                  >
                    {t('delete')}
                  </Button>
                }
              />
              {isMobile ? <ApiKeyConfirm editor={apiKeyEditor} /> : null}
            </>
          )}
        </div>
      </Modal>
      {historyImport.file ? <ImportConfirm historyImport={historyImport} /> : null}
      {historyDelete.opened ? <DeleteAllConfirm historyDelete={historyDelete} /> : null}
    </>
  )
}



/** 个人/账户区：本地头像+昵称，可编辑存本机，不接第三方账号体系 */
const ProfileRow = () => {
  const locale = useSettings((state) => state.locale)
  const [name, setName] = useState(() => {
    try { return localStorage.getItem('xuanyao:nickname') || (locale === 'zh-CN' ? '玄曜用户' : 'Xuanyao user') } catch { return '玄曜用户' }
  })
  const [editing, setEditing] = useState(false)
  const save = (v: string) => {
    const next = v.trim() || name
    setName(next)
    try { localStorage.setItem('xuanyao:nickname', next) } catch { /* 本地存储不可用时仅本次显示 */ }
    setEditing(false)
  }
  return (
    <div className={styles.profileRow}>
      <img className={styles.profileAvatar} src={xuanyaoIcon} alt="" aria-hidden="true" />
      {editing ? (
        <input
          className={styles.profileInput}
          defaultValue={name}
          autoFocus
          onBlur={(e) => save(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { save(e.currentTarget.value) } }}
        />
      ) : (
        <button type="button" className={styles.profileName} onClick={() => setEditing(true)}>
          <span>{name}</span>
          <span className={styles.profileHint}>{locale === 'zh-CN' ? '本地资料 · 点按改昵称' : 'Local profile · tap to rename'}</span>
        </button>
      )}
      <span className={styles.navRowArrow} aria-hidden="true">›</span>
    </div>
  )
}


/** 登录页：邮箱 + 全球手机号，接自研账号后端（server/，Workers+D1）。
 *  密码登录 / 验证码登录 / 注册（验证码+设密码）。后端地址可填，部署见 server/README。 */
const COUNTRY_CODES: [string, string][] = [
  ['+86', '中国大陆'], ['+852', '中国香港'], ['+853', '中国澳门'], ['+886', '中国台湾'],
  ['+1', '美国/加拿大'], ['+44', '英国'], ['+81', '日本'], ['+82', '韩国'],
  ['+65', '新加坡'], ['+61', '澳大利亚'], ['+49', '德国'], ['+33', '法国'],
  ['+91', '印度'], ['+7', '俄罗斯'], ['+55', '巴西'], ['+34', '西班牙'],
  ['+39', '意大利'], ['+31', '荷兰'], ['+46', '瑞典'], ['+41', '瑞士'],
  ['+60', '马来西亚'], ['+66', '泰国'], ['+84', '越南'], ['+63', '菲律宾'],
  ['+62', '印度尼西亚'], ['+971', '阿联酋'], ['+966', '沙特阿拉伯'], ['+90', '土耳其'],
  ['+52', '墨西哥'], ['+27', '南非'], ['+64', '新西兰'], ['+353', '爱尔兰'],
]
const LoginSection = ({ onBack }: { onBack: () => void }) => {
  const locale = useSettings((state) => state.locale)
  const zh = locale === 'zh-CN'
  const [tab, setTab] = useState<'email' | 'phone'>('email')
  const [mode, setMode] = useState<'password' | 'code' | 'register'>('password')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('+86')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [base, setBase] = useState(getAuthBase)
  const [user, setUser] = useState(getAuthUser)
  const [busy, setBusy] = useState(false)
  const target = tab === 'email' ? email.trim().toLowerCase() : `${code}${phone.replace(/\D/g, '')}`
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try { await fn() } catch (e) { showToast(e instanceof Error ? e.message : '失败') } finally { setBusy(false) }
  }
  const onSendCode = () => run(async () => {
    setAuthBase(base)
    const r = await sendCode(tab, target)
    showToast(r.devCode ? `开发模式验证码：${r.devCode}` : (zh ? '验证码已发送' : 'Code sent'))
  })
  const onSubmit = () => run(async () => {
    setAuthBase(base)
    const u = mode === 'register'
      ? await register(tab, target, password, otp)
      : await login(tab, target, mode === 'code' ? { code: otp } : { password })
    setUser(u)
    showToast(zh ? `已登录：${u.nickname}` : `Signed in: ${u.nickname}`)
  })
  return (
    <div>
      <button type="button" className={styles.navRow} onClick={onBack}>
        <span className={styles.navRowLabel}>‹ {zh ? '返回设置' : 'Back'}</span>
      </button>
      <GroupTitle zh="登录玄曜" en="Sign in to Xuanyao" />
      {user ? (
        <div className={styles.navRow}>
          <span className={styles.navRowLabel}>{user.nickname} · {user.target}</span>
          <button type="button" className={styles.loginSendCode} onClick={() => { logout(); setUser(null) }}>
            {zh ? '退出登录' : 'Log out'}
          </button>
        </div>
      ) : null}
      <div className={styles.loginTabs}>
        <button type="button" className={tab === 'email' ? styles.loginTabActive : styles.loginTab} onClick={() => setTab('email')}>{zh ? '邮箱' : 'Email'}</button>
        <button type="button" className={tab === 'phone' ? styles.loginTabActive : styles.loginTab} onClick={() => setTab('phone')}>{zh ? '手机号' : 'Phone'}</button>
      </div>
      <div className={styles.loginTabs}>
        {([['password', '密码登录'], ['code', '验证码登录'], ['register', '注册']] as const).map(([m, label]) => (
          <button key={m} type="button" className={mode === m ? styles.loginTabActive : styles.loginTab} onClick={() => setMode(m)}>{zh ? label : m}</button>
        ))}
      </div>
      <div className={styles.loginStack}>
        {tab === 'email' ? (
          <input className={styles.loginInput} type="email" inputMode="email" autoComplete="email"
            placeholder={zh ? '邮箱地址' : 'Email address'} value={email} onChange={(e) => setEmail(e.target.value)} />
        ) : (
          <div className={styles.loginPhoneRow}>
            <select className={styles.loginCode} value={code} onChange={(e) => setCode(e.target.value)} aria-label="country code">
              {COUNTRY_CODES.map(([c, name]) => <option key={c} value={c}>{name} {c}</option>)}
            </select>
            <input className={styles.loginInput} type="tel" inputMode="tel" autoComplete="tel"
              placeholder={zh ? '手机号' : 'Phone number'} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        )}
        {mode !== 'code' ? (
          <input className={styles.loginInput} type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            placeholder={zh ? '密码（至少 8 位）' : 'Password (8+)'} value={password} onChange={(e) => setPassword(e.target.value)} />
        ) : null}
        {mode !== 'password' ? (
          <div className={styles.loginCodeRow}>
            <input className={styles.loginInput} inputMode="numeric" autoComplete="one-time-code"
              placeholder={zh ? '6 位验证码' : '6-digit code'} value={otp} onChange={(e) => setOtp(e.target.value)} />
            <button type="button" className={styles.loginSendCode} disabled={busy} onClick={onSendCode}>{zh ? '发验证码' : 'Send code'}</button>
          </div>
        ) : null}
        <input className={styles.loginInput} type="url" inputMode="url"
          placeholder={zh ? '账号后端地址（部署后填，如 https://xuanyao-auth.xxx.workers.dev）' : 'Auth backend URL'}
          value={base} onChange={(e) => setBase(e.target.value)} />
      </div>
      <button type="button" className={styles.loginSubmit} disabled={busy} onClick={onSubmit}>
        {mode === 'register' ? (zh ? '注册并登录' : 'Register') : (zh ? '登录' : 'Sign in')}
      </button>
      <p className={styles.loginHint}>
        {zh
          ? '自研账号后端（Cloudflare Workers + D1）：密码哈希存储，邮箱和全球手机号都能注册登录。后端未部署前填地址也连不上，部署步骤见仓库 server/README。'
          : 'Self-hosted auth backend (Workers + D1). Deploy per server/README, then fill the backend URL.'}
      </p>
    </div>
  )
}

/** 设置分组列表（参考通用设置页结构，自有文案）：分组标题 + 行高分隔 + 右箭头 */
const GroupTitle = ({ zh, en }: { zh: string; en: string }) => {
  const locale = useSettings((state) => state.locale)
  return <div className={styles.groupTitle}>{locale === 'zh-CN' ? zh : en}</div>
}
const NavRow = ({ zh, en, onClick, href }: { zh: string; en: string; onClick?: () => void; href?: string }) => {
  const locale = useSettings((state) => state.locale)
  const inner = (
    <>
      <span className={styles.navRowLabel}>{locale === 'zh-CN' ? zh : en}</span>
      <span className={styles.navRowArrow} aria-hidden="true">›</span>
    </>
  )
  return href ? (
    <a className={styles.navRow} href={href} target="_blank" rel="noreferrer">{inner}</a>
  ) : (
    <button type="button" className={styles.navRow} onClick={onClick}>{inner}</button>
  )
}

/** 删除确认保留在设置之上；失败可重试，成功只关闭确认弹窗。 */
const DeleteAllConfirm = ({
  historyDelete,
}: {
  historyDelete: ReturnType<typeof useHistoryDelete>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('deleteAllSessionsModalTitle')}
      className={styles.deleteConfirm}
      onClose={historyDelete.cancel}
      footer={
        <div className={styles.deleteActions} aria-busy={historyDelete.busy}>
          <Button
            variant="outlined"
            autoFocus
            disabled={historyDelete.busy}
            onClick={historyDelete.cancel}
          >
            {t('cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={historyDelete.busy}
            onClick={() => void historyDelete.confirm()}
          >
            {t(historyDelete.busy ? 'historyDeleting' : 'deleteAllSessions')}
          </Button>
        </div>
      }
    >
      {t('deleteAllSessionsModalDescription')}
    </Modal>
  )
}

const useHistoryDelete = () => {
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const deleting = useRef(false)

  const confirm = async () => {
    if (deleting.current) {
      return
    }
    deleting.current = true
    setBusy(true)
    try {
      await clearHistory()
      setOpened(false)
      showToast({ key: 'historyDeleted' })
    } catch {
      showToast({ key: 'historyDeleteFailed', type: 'error' })
    } finally {
      deleting.current = false
      setBusy(false)
    }
  }

  return {
    opened,
    busy,
    open: () => setOpened(true),
    cancel: () => {
      if (!deleting.current) {
        setOpened(false)
      }
    },
    confirm,
  }
}

const LocationSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const location = useSettings((state) => state.location)
  const province =
    location?.region === 'CN'
      ? provinces.find((item) => item.code === location.province)
      : undefined

  return (
    <SettingCell
      label={t('settingsLocation')}
      status={null}
      className={styles.locationCell}
      action={
        <div className={styles.locationSelectors}>
          {isChineseBrowser() ? (
            <>
              <Select
                ariaLabel={t('settingsLocationProvince')}
                className={styles.provinceSelect}
                value={province?.code ?? ''}
                placeholder={t('settingsLocationProvince')}
                options={provinces.map((item) => ({ value: item.code, label: item.name }))}
                onChange={(value) => {
                  if (value !== province?.code) {
                    setLocation({ region: 'CN', province: value })
                  }
                }}
              />
              <Select
                ariaLabel={t('settingsLocationCity')}
                className={styles.citySelect}
                value={province ? (location?.city ?? '') : ''}
                disabled={!province?.cities.length}
                placeholder={t('settingsLocationCity')}
                options={
                  province?.cities.map((item) => ({ value: item.code, label: item.name })) ?? []
                }
                onChange={(value) => {
                  if (province) {
                    setLocation({ region: 'CN', province: province.code, city: value })
                  }
                }}
              />
            </>
          ) : (
            <Select
              ariaLabel={t('settingsLocationRegion')}
              className={styles.regionSelect}
              value={location?.region ?? ''}
              placeholder={t('settingsLocationRegion')}
              options={regionCodes
                .map((code) => ({ value: code, label: getRegionName(code, locale) }))
                .sort((a, b) => a.label.localeCompare(b.label, locale))}
              onChange={(value) => setLocation({ region: value })}
            />
          )}
        </div>
      }
    />
  )
}

const LocaleSetting = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  return (
    <SettingCell
      label={t('settingsLocalePreference')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsLocalePreference')}
          value={locale}
          options={[
            { value: 'zh-CN', label: t('settingsLocaleZhCN'), lang: 'zh-CN' },
            { value: 'en-US', label: t('settingsLocaleEnUS'), lang: 'en' },
          ]}
          onChange={setLocale}
        />
      }
    />
  )
}

/** 朗读音色：stella（海星，女声）/ tide（暗潮，男声） */
const TtsVoiceSetting = () => {
  const t = useTranslate()
  const ttsVoice = useSettings((state) => state.ttsVoice)
  return (
    <SettingCell
      label={t('settingsTtsVoice')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsTtsVoice')}
          value={ttsVoice}
          options={[
            { value: 'stella', label: t('settingsTtsVoiceStella') },
            { value: 'tide', label: t('settingsTtsVoiceTide') },
          ]}
          onChange={setTtsVoice}
        />
      }
    />
  )
}

/** 覆盖导入的二次确认，叠在设置弹窗上 */
const ImportConfirm = ({
  historyImport,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
}) => {
  const t = useTranslate()
  return (
    <Modal
      title={t('historyImportConfirmTitle')}
      className={styles.importConfirm}
      onClose={historyImport.cancel}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus onClick={historyImport.cancel}>
            {t('cancel')}
          </Button>
          <Button variant="dangerOutlined" size="m" onClick={() => void historyImport.confirm()}>
            {t('historyImportConfirm')}
          </Button>
        </>
      }
    >
      <div className={styles.importConfirmText}>{t('historyImportConfirmDescription')}</div>
    </Modal>
  )
}

const themeOptions: { value: ThemePreference; label: TranslationKey; icon: ReactNode }[] = [
  {
    value: 'light',
    label: 'avatarMenuSettingsDialogThemeSelectLightOption',
    icon: <IconLightOutline16 />,
  },
  {
    value: 'dark',
    label: 'avatarMenuSettingsDialogThemeSelectDarkOption',
    icon: <IconDarkOutline16 />,
  },
  {
    value: 'system',
    label: 'avatarMenuSettingsDialogThemeSelectSystemOption',
    icon: <IconFollowsystemOutline16 />,
  },
]

/**
 * 主题项：标题下方浅色 / 深色 / 跟随系统三个选块。
 * 与下方语言选项连续排列。
 */
const ThemeSetting = () => {
  const t = useTranslate()
  const themePreference = useSettings((state) => state.themePreference)
  const label = t('avatarMenuSettingsDialogThemeItemLabel')
  return (
    <div className={styles.theme}>
      {label}
      <div role="radiogroup" aria-label={label} className={styles.themeOptions}>
        {themeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={themePreference === option.value}
            className={clsx(
              styles.themeOption,
              themePreference === option.value && styles.themeOptionSelected
            )}
            onClick={() => setThemePreference(option.value)}
          >
            {option.icon}
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** `reason` 为失败原因的文案 key，展示时按当前语言翻译后填入 `message` 参数。 */
type Status = (TranslationMessage & { error?: boolean; reason?: TranslationKey }) | null

/** 导出失败附带原因：预期的错误用对应文案作原因，其他错误用错误信息。 */
const errorStatus = (key: TranslationKey, error: unknown): Status => ({
  key,
  ...(error instanceof BackupError
    ? { reason: error.key }
    : { params: { message: error instanceof Error ? error.message : String(error) } }),
  error: true,
})

const SettingCell = ({
  label,
  description,
  status,
  action,
  className,
}: {
  label: string
  description?: string
  status: Status | null
  action: ReactNode
  className?: string
}) => {
  const t = useTranslate()
  return (
    <div className={clsx(styles.cell, styles.row, className)}>
      <div className={styles.text}>
        <div className={styles.label}>{label}</div>
        {status || description ? (
          <div className={clsx(styles.description, status?.error && styles.error)}>
            {status
              ? t(status.key, status.reason ? { message: t(status.reason) } : status.params)
              : description}
          </div>
        ) : null}
      </div>
      {action}
    </div>
  )
}

/** 选文件后先提示覆盖；确认后才检查文件并执行导入，任何错误都提示导入失败。 */
const useHistoryImport = () => {
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<{ processed: number; total?: number } | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const importing = useRef(false)

  const confirm = async () => {
    if (!file || importing.current) {
      return
    }
    importing.current = true
    setFile(null)
    setProgress({ processed: 0 })
    setStatus(null)
    try {
      const count = await importHistory(file, (processed, total) =>
        setProgress({ processed, total })
      )
      setStatus({ key: count === 1 ? 'historyImportedOne' : 'historyImported', params: { count } })
    } catch {
      setStatus({ key: 'historyImportFailed', error: true })
    } finally {
      importing.current = false
      setProgress(null)
    }
  }

  return {
    file,
    busy: progress !== null,
    progress,
    status,
    select: setFile,
    cancel: () => setFile(null),
    dismiss: () => {
      setFile(null)
      setStatus(null)
    },
    confirm,
  }
}

/** 导入 = 覆盖：用选中文件替换本地全部会话与附件。 */
const ImportHistory = ({
  historyImport,
  disabled,
}: {
  historyImport: ReturnType<typeof useHistoryImport>
  disabled: boolean
}) => {
  const t = useTranslate()
  const inputRef = useRef<HTMLInputElement>(null)
  const { progress } = historyImport

  return (
    <SettingCell
      className={progress ? styles.importing : undefined}
      label={t('historyImport')}
      description={t('historyImportDescription')}
      status={historyImport.status}
      action={
        <>
          <Button
            variant="outlined"
            size="m"
            className={clsx(styles.cellButton, styles.uploadButton)}
            aria-busy={historyImport.busy}
            aria-label={historyImport.busy ? t('historyImport') : undefined}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {progress ? (
              <IconLoadingOutline16 />
            ) : (
              <>
                <IconUploadOutline14 />
                {t('upload')}
              </>
            )}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                historyImport.select(file)
              }
            }}
          />
          {progress?.total !== undefined && (
            <div className={styles.importProgress}>
              <div
                className={styles.importTrack}
                role="progressbar"
                aria-label={t('historyImport')}
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.processed}
              >
                <span
                  style={{
                    width: `${progress.total ? (progress.processed / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span>
                {progress.processed} / {progress.total}
              </span>
            </div>
          )}
        </>
      }
    />
  )
}

/** 将全部会话及图片导出为 ZIP 文件并下载 */
const ExportHistory = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslate()
  const empty = useChatStore((state) => state.sessions.length === 0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status>(null)

  const onExport = async () => {
    setBusy(true)
    setStatus(null)
    try {
      const { name, blob } = await exportHistory()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (error) {
      setStatus(errorStatus('historyExportFailed', error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('exportAllLabel')}
      description={t('historyExportDescription')}
      status={status}
      action={
        <Button
          variant="outlined"
          size="m"
          className={styles.cellButton}
          disabled={disabled || busy || empty}
          onClick={() => void onExport()}
        >
          <IconDownloadOutline16 />
          {t('exportAllDownload')}
        </Button>
      }
    />
  )
}
