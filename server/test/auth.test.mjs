import { test } from 'node:test'
import assert from 'node:assert'
import worker, { hashPassword, verifyPassword, signJwt, verifyJwt, normalizeId } from '../src/index.js'

test('password hash', async () => {
  const h = await hashPassword('correct horse')
  assert.ok(await verifyPassword('correct horse', h))
  assert.ok(!(await verifyPassword('wrong', h)))
})
test('jwt', async () => {
  const t = await signJwt('s3cret', { sub: 'u1' })
  assert.equal((await verifyJwt('s3cret', t)).sub, 'u1')
  assert.equal(await verifyJwt('other', t), null)
})
test('normalize', () => {
  assert.equal(normalizeId('email', ' A@B.com '), 'a@b.com')
  assert.equal(normalizeId('phone', '+86 138-0000-0000'), '+8613800000000')
  assert.equal(normalizeId('phone', '13800000000'), null)
})
// 内存假 D1 跑通注册→登录→me
test('flow with fake D1', async () => {
  const users = new Map(); const codes = []
  const DB = { prepare(sql) { let args = []; const stmt = {
    bind(...a) { args = a; return stmt },
    async first() {
      if (sql.includes('COUNT')) { return { c: codes.filter(c => c.target === args[0]).length } }
      if (sql.includes('FROM codes')) { return [...codes].reverse().find(c => c.target === args[0]) || null }
      if (sql.includes('WHERE target')) { return [...users.values()].find(u => u.target === args[0]) || null }
      if (sql.includes('WHERE id')) { return [...users.values()].find(u => u.id === args[0]) || null }
      return null
    },
    async run() {
      if (sql.startsWith('INSERT INTO codes')) { codes.push({ id: codes.length + 1, target: args[0], kind: args[1], code_hash: args[2], expires_at: args[3], created_at: args[4], used: 0 }) }
      if (sql.startsWith('UPDATE codes')) { codes.find(c => c.id === args[0]).used = 1 }
      if (sql.startsWith('INSERT INTO users')) { users.set(args[0], { id: args[0], kind: args[1], target: args[2], password_hash: args[3], nickname: args[4] }) }
      return {}
    },
  }; return stmt } }
  const env = { DB, JWT_SECRET: 'test-secret', DEV_MODE: '1' }
  const call = async (path, body, headers = {}) => {
    const r = await worker.fetch(new Request(`https://x${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }), env)
    return { status: r.status, data: await r.json() }
  }
  const code = await call('/auth/code', { kind: 'email', target: 'a@b.com' })
  assert.ok(code.data.devCode)
  const reg = await call('/auth/register', { kind: 'email', target: 'a@b.com', password: 'password1', code: code.data.devCode })
  assert.equal(reg.status, 200); assert.ok(reg.data.token)
  const login = await call('/auth/login', { kind: 'email', target: 'a@b.com', password: 'password1' })
  assert.equal(login.status, 200)
  const bad = await call('/auth/login', { kind: 'email', target: 'a@b.com', password: 'nope-nope' })
  assert.equal(bad.status, 401)
  const me = await call('/auth/me', null, { authorization: `Bearer ${login.data.token}` })
  assert.equal(me.data.user.target, 'a@b.com')
})
