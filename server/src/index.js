// 玄曜账号后端（自研，Cloudflare Workers + D1）
// 邮箱 / 全球手机号(E.164) 注册登录、PBKDF2 密码哈希、HS256 JWT、验证码。
// 验证码投递：邮箱走 RESEND_API_KEY；短信走 SMS_WEBHOOK_URL（POST {to,code}，自接任意短信商）。
// 未配置投递且 DEV_MODE=1 时接口回 devCode（仅开发）；生产未配置则明确报错，不假装已发送。
const enc = new TextEncoder()
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))) }
async function pbkdf2(password, saltHex, iter = 120000) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  const salt = Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16)))
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256))
}
export async function hashPassword(pw) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  return `pbkdf2$120000$${salt}$${await pbkdf2(pw, salt)}`
}
export async function verifyPassword(pw, stored) {
  const [, iter, salt, hash] = String(stored || '').split('$')
  if (!salt || !hash) { return false }
  const got = await pbkdf2(pw, salt, Number(iter) || 120000)
  let diff = got.length ^ hash.length
  for (let i = 0; i < Math.min(got.length, hash.length); i++) { diff |= got.charCodeAt(i) ^ hash.charCodeAt(i) }
  return diff === 0
}
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', key, enc.encode(data))
}
export async function signJwt(secret, payload, ttlSec = 7 * 86400) {
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const body = b64url(enc.encode(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec })))
  return `${head}.${body}.${b64url(await hmac(secret, `${head}.${body}`))}`
}
export async function verifyJwt(secret, token) {
  const [head, body, sig] = String(token || '').split('.')
  if (!head || !body || !sig) { return null }
  if (b64url(await hmac(secret, `${head}.${body}`)) !== sig) { return null }
  const payload = JSON.parse(new TextDecoder().decode(fromB64url(body)))
  return payload.exp > Math.floor(Date.now() / 1000) ? payload : null
}
export const normalizeId = (kind, raw) => {
  const v = String(raw || '').trim()
  if (kind === 'email') { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.toLowerCase()) ? v.toLowerCase() : null }
  const digits = v.replace(/[^\d+]/g, '')
  return /^\+[1-9]\d{6,14}$/.test(digits) ? digits : null
}
const json = (data, status = 200, env) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json', 'access-control-allow-origin': env?.ALLOWED_ORIGIN || '*', 'access-control-allow-headers': 'content-type,authorization', 'access-control-allow-methods': 'GET,POST,OPTIONS' },
})
const err = (env, status, code, message) => json({ error: { code, message } }, status, env)

async function deliverCode(env, kind, target, code) {
  if (kind === 'email' && env.RESEND_API_KEY && env.MAIL_FROM) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: target, subject: '玄曜验证码', text: `你的玄曜验证码是 ${code}，10 分钟内有效。` }),
    })
    return r.ok
  }
  if (kind === 'phone' && env.SMS_WEBHOOK_URL) {
    const r = await fetch(env.SMS_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(env.SMS_WEBHOOK_TOKEN ? { authorization: `Bearer ${env.SMS_WEBHOOK_TOKEN}` } : {}) },
      body: JSON.stringify({ to: target, code, text: `【玄曜】验证码 ${code}，10分钟内有效` }),
    })
    return r.ok
  }
  return false
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') { return json({}, 204, env) }
    const url = new URL(req.url)
    const path = url.pathname.replace(/\/$/, '') || '/'
    if (path === '/health') { return json({ ok: true, service: 'xuanyao-auth' }, 200, env) }
    if (!env.DB || !env.JWT_SECRET) { return err(env, 500, 'not_configured', '后端未配置 DB/JWT_SECRET') }
    let body = {}
    if (req.method === 'POST') { try { body = await req.json() } catch { return err(env, 400, 'bad_json', '请求格式不对') } }
    const now = Math.floor(Date.now() / 1000)

    if (path === '/auth/code' && req.method === 'POST') {
      const kind = body.kind === 'phone' ? 'phone' : 'email'
      const target = normalizeId(kind, body.target)
      if (!target) { return err(env, 400, 'bad_target', kind === 'email' ? '邮箱格式不对' : '手机号需带国家区号，如 +86…') }
      const recent = await env.DB.prepare('SELECT COUNT(*) c FROM codes WHERE target=? AND created_at>?').bind(target, now - 3600).first()
      if ((recent?.c || 0) >= 5) { return err(env, 429, 'rate_limited', '验证码发太勤了，稍后再试') }
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
      await env.DB.prepare('INSERT INTO codes(target,kind,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)')
        .bind(target, kind, await sha256(`${target}:${code}`), now + 600, now).run()
      const sent = await deliverCode(env, kind, target, code)
      if (!sent && env.DEV_MODE !== '1') {
        return err(env, 503, 'delivery_not_configured', kind === 'email' ? '邮箱验证码服务未配置（RESEND_API_KEY/MAIL_FROM）' : '短信服务未配置（SMS_WEBHOOK_URL）')
      }
      return json({ ok: true, sent, ...(sent ? {} : { devCode: code }) }, 200, env)
    }

    const checkCode = async (kind, target, code) => {
      const row = await env.DB.prepare('SELECT id,code_hash,expires_at,used FROM codes WHERE target=? ORDER BY id DESC LIMIT 1').bind(target).first()
      if (!row || row.used || row.expires_at < now) { return false }
      if (row.code_hash !== await sha256(`${target}:${code}`)) { return false }
      await env.DB.prepare('UPDATE codes SET used=1 WHERE id=?').bind(row.id).run()
      return true
    }
    const issue = async (user) => json({
      token: await signJwt(env.JWT_SECRET, { sub: user.id, kind: user.kind, target: user.target }),
      user: { id: user.id, kind: user.kind, target: user.target, nickname: user.nickname },
    }, 200, env)

    if ((path === '/auth/register' || path === '/auth/login') && req.method === 'POST') {
      const kind = body.kind === 'phone' ? 'phone' : 'email'
      const target = normalizeId(kind, body.target)
      if (!target) { return err(env, 400, 'bad_target', '账号格式不对') }
      const user = await env.DB.prepare('SELECT * FROM users WHERE target=?').bind(target).first()
      if (path === '/auth/register') {
        if (user) { return err(env, 409, 'exists', '这个账号已注册，直接登录') }
        if (!body.password || String(body.password).length < 8) { return err(env, 400, 'weak_password', '密码至少 8 位') }
        if (!await checkCode(kind, target, String(body.code || ''))) { return err(env, 400, 'bad_code', '验证码不对或已过期') }
        const id = crypto.randomUUID()
        const nickname = String(body.nickname || (kind === 'email' ? target.split('@')[0] : '玄曜用户')).slice(0, 40)
        await env.DB.prepare('INSERT INTO users(id,kind,target,password_hash,nickname,created_at) VALUES(?,?,?,?,?,?)')
          .bind(id, kind, target, await hashPassword(String(body.password)), nickname, now).run()
        return issue({ id, kind, target, nickname })
      }
      // login: password OR code
      if (!user) { return err(env, 401, 'no_user', '账号不存在，先注册') }
      const ok = body.code
        ? await checkCode(kind, target, String(body.code))
        : await verifyPassword(String(body.password || ''), user.password_hash)
      if (!ok) { return err(env, 401, 'bad_credential', body.code ? '验证码不对或已过期' : '密码不对') }
      return issue(user)
    }

    if (path === '/auth/me' && req.method === 'GET') {
      const payload = await verifyJwt(env.JWT_SECRET, (req.headers.get('authorization') || '').replace(/^Bearer /, ''))
      if (!payload) { return err(env, 401, 'unauthorized', '登录已过期') }
      const user = await env.DB.prepare('SELECT id,kind,target,nickname FROM users WHERE id=?').bind(payload.sub).first()
      return user ? json({ user }, 200, env) : err(env, 401, 'unauthorized', '账号不存在')
    }
    return err(env, 404, 'not_found', '接口不存在')
  },
}
