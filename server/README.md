# 玄曜账号后端（自研）

Cloudflare Workers + D1。邮箱 / 全球手机号（E.164，如 `+86138…`、`+1415…`）注册登录。
密码 PBKDF2-SHA256（12 万轮）哈希，登录发 HS256 JWT（7 天）。

## 接口
- `GET /health`
- `POST /auth/code` `{kind:"email"|"phone", target}` 发 6 位验证码（10 分钟，每号每小时 ≤5）
- `POST /auth/register` `{kind,target,password(≥8),code,nickname?}`
- `POST /auth/login` `{kind,target,password}` 或 `{kind,target,code}`
- `GET /auth/me`（`Authorization: Bearer <jwt>`）

## 验证码投递（如实）
- 邮箱：配 `RESEND_API_KEY` + `MAIL_FROM`（需自有域名在 Resend 验证）。
- 短信：配 `SMS_WEBHOOK_URL`，后端 POST `{to,code,text}` 到你的短信网关（任意短信商中转均可），可选 `SMS_WEBHOOK_TOKEN`。
- 都没配：生产返回 503 明说未配置；`DEV_MODE=1` 时回 `devCode` 方便本地联调，**生产勿开**。

## 部署（需用户提供）
1. Cloudflare 账号（免费版够用）。
2. `npx wrangler d1 create xuanyao-auth`，把 database_id 填进 wrangler.toml。
3. `npx wrangler d1 execute xuanyao-auth --remote --file schema.sql`
4. `npx wrangler secret put JWT_SECRET`（随机长串）。
5. 邮箱验证码：Resend 账号 + 已验证域名 → `wrangler secret put RESEND_API_KEY`，wrangler.toml 填 MAIL_FROM。
6. 短信验证码：短信商账号/网关 URL → wrangler.toml 填 SMS_WEBHOOK_URL。
7. `npx wrangler deploy`，得到 `https://xuanyao-auth.<你的子域>.workers.dev`，填到前端设置→登录的「账号后端地址」（或构建时改默认）。

本地联调：`npx wrangler dev`（DEV_MODE=1 看 devCode）。
测试：`node --test test/`（哈希/JWT/格式校验）。
