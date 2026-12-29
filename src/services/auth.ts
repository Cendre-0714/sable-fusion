/** 玄曜账号（自研后端 server/）：邮箱/全球手机号 + 密码/验证码，JWT 存本机。 */
export type AuthKind = 'email' | 'phone'
export interface AuthUser { id: string; kind: AuthKind; target: string; nickname: string }

const BASE_KEY = 'xuanyao:authBase'
const TOKEN_KEY = 'xuanyao:authToken'
const USER_KEY = 'xuanyao:authUser'

export const getAuthBase = () => {
  try { return (localStorage.getItem(BASE_KEY) || '').replace(/\/$/, '') } catch { return '' }
}
export const setAuthBase = (v: string) => {
  try { localStorage.setItem(BASE_KEY, v.trim().replace(/\/$/, '')) } catch { /* ignore */ }
}
export const getAuthUser = (): AuthUser | null => {
  try { const raw = localStorage.getItem(USER_KEY); return raw ? JSON.parse(raw) as AuthUser : null } catch { return null }
}
export const logout = () => {
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); localStorage.removeItem('xuanyao:account') } catch { /* ignore */ }
}

async function call(path: string, body?: unknown): Promise<Record<string, unknown>> {
  const base = getAuthBase()
  if (!base) { throw new Error('账号后端还没部署：先填后端地址（见 server/README）') }
  const token = (() => { try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' } })()
  const r = await fetch(`${base}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await r.json().catch(() => ({})) as Record<string, unknown>
  if (!r.ok) {
    const e = data.error as { message?: string } | undefined
    throw new Error(e?.message || `请求失败（${r.status}）`)
  }
  return data
}

export const sendCode = (kind: AuthKind, target: string) =>
  call('/auth/code', { kind, target }) as Promise<{ ok: boolean; sent: boolean; devCode?: string }>

async function finish(data: Record<string, unknown>): Promise<AuthUser> {
  const user = data.user as AuthUser
  try {
    localStorage.setItem(TOKEN_KEY, String(data.token))
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    localStorage.setItem('xuanyao:account', user.target)
    localStorage.setItem('xuanyao:nickname', user.nickname)
  } catch { /* ignore */ }
  return user
}
export const register = async (kind: AuthKind, target: string, password: string, code: string) =>
  finish(await call('/auth/register', { kind, target, password, code }))
export const login = async (kind: AuthKind, target: string, credential: { password?: string; code?: string }) =>
  finish(await call('/auth/login', { kind, target, ...credential }))
export const fetchMe = async (): Promise<AuthUser> => {
  const data = await call('/auth/me')
  return data.user as AuthUser
}
