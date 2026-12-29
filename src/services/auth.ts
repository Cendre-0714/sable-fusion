/** 玄曜账号：后端逻辑内置 app 本地运行，不部署、不连服务器。
 *  账号库存本机 localStorage（安卓 WebView 持久化），密码 PBKDF2-SHA256 加盐哈希，
 *  邮箱 / 全球手机号（E.164）注册登录离线可用。换机/清数据账号不迁移——这是不用部署的代价，如实写在登录页。 */
export type AuthKind = 'email' | 'phone'
export interface AuthUser { id: string; kind: AuthKind; target: string; nickname: string }

interface Account {
  id: string
  kind: AuthKind
  target: string
  nickname: string
  salt: string
  hash: string
  iterations: number
  createdAt: number
}

const ACCOUNTS_KEY = 'xuanyao:accounts:v1'
const TOKEN_KEY = 'xuanyao:authToken'
const USER_KEY = 'xuanyao:authUser'
const ITERATIONS = 120_000

const loadAccounts = (): Account[] => {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY)
    const list = raw ? (JSON.parse(raw) as Account[]) : []
    return Array.isArray(list) ? list : []
  } catch { return [] }
}
const saveAccounts = (list: Account[]) => {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list))
}

export const getAuthUser = (): AuthUser | null => {
  try { const raw = localStorage.getItem(USER_KEY); return raw ? JSON.parse(raw) as AuthUser : null } catch { return null }
}
export const logout = () => {
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); localStorage.removeItem('xuanyao:account') } catch { /* ignore */ }
}

const normalize = (kind: AuthKind, target: string): string => {
  const t = target.trim()
  if (kind === 'email') {
    const email = t.toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { throw new Error('邮箱格式不对') }
    return email
  }
  const phone = t.replace(/[\s()-]/g, '')
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) { throw new Error('手机号格式不对（需带国家区号）') }
  return phone
}

const b64 = (buf: ArrayBuffer | Uint8Array): string => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (const b of bytes) { s += String.fromCharCode(b) }
  return btoa(s)
}
const unb64 = (s: string): Uint8Array => {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) { out[i] = bin.charCodeAt(i) }
  return out
}

async function hashPassword(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256,
  )
  return b64(bits)
}

const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) { return false }
  let diff = 0
  for (let i = 0; i < a.length; i++) { diff |= a.charCodeAt(i) ^ b.charCodeAt(i) }
  return diff === 0
}

function finish(account: Account): AuthUser {
  const user: AuthUser = { id: account.id, kind: account.kind, target: account.target, nickname: account.nickname }
  const token = b64(crypto.getRandomValues(new Uint8Array(32)))
  try {
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem(USER_KEY, JSON.stringify(user))
    localStorage.setItem('xuanyao:account', user.target)
    localStorage.setItem('xuanyao:nickname', user.nickname)
  } catch { /* ignore */ }
  return user
}

export async function register(kind: AuthKind, target: string, password: string): Promise<AuthUser> {
  const normalized = normalize(kind, target)
  if (password.length < 8) { throw new Error('密码至少 8 位') }
  const accounts = loadAccounts()
  if (accounts.some((a) => a.kind === kind && a.target === normalized)) {
    throw new Error('这个账号已注册，直接登录')
  }
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const account: Account = {
    id: b64(crypto.getRandomValues(new Uint8Array(12))),
    kind,
    target: normalized,
    nickname: kind === 'email' ? normalized.split('@')[0] : `用户${normalized.slice(-4)}`,
    salt: b64(salt),
    hash: await hashPassword(password, salt, ITERATIONS),
    iterations: ITERATIONS,
    createdAt: Date.now(),
  }
  accounts.push(account)
  saveAccounts(accounts)
  return finish(account)
}

export async function login(kind: AuthKind, target: string, password: string): Promise<AuthUser> {
  const normalized = normalize(kind, target)
  const account = loadAccounts().find((a) => a.kind === kind && a.target === normalized)
  if (!account) { throw new Error('账号不存在，先注册') }
  const hash = await hashPassword(password, unb64(account.salt), account.iterations)
  if (!timingSafeEqual(hash, account.hash)) { throw new Error('密码不对') }
  return finish(account)
}

export const fetchMe = async (): Promise<AuthUser> => {
  const user = getAuthUser()
  if (!user) { throw new Error('未登录') }
  return user
}
