import { createServer } from 'node:http'
import { readFile, readdir, realpath, mkdir, unlink, rename } from 'node:fs/promises'
import { randomBytes, randomUUID } from 'node:crypto'
import { join, extname } from 'node:path'
import sharp from 'sharp'
import { connect, dbdir, media, site } from './db.js'
import { validate, render, digest } from './render.js'
import { openMfa } from './mfa.js'
import { openAudit } from './audit.js'

const origin = new URL(process.env.SITE_ORIGIN || 'http://127.0.0.1:4328').origin
const secure = origin.startsWith('https:')
if (!secure && !origin.startsWith('http://127.0.0.1:')) throw Error('CMS requires HTTPS')
const cookie = secure ? '__Host-epil' : 'epil-local'
const ttl = 8 * 3600
const sessions = new Map(),
  limits = new Map(),
  challenges = new Map()
setInterval(() => {
  const now = Date.now()
  for (const [key, s] of sessions) if (s.expires <= now) sessions.delete(key)
  for (const [key, s] of limits) if (s.until <= now) limits.delete(key)
  for (const [key, s] of challenges) if (s.expires <= now) challenges.delete(key)
}, 60000).unref()
const cms = await connect()
const mfa = await openMfa(dbdir)
const audit = await openAudit(dbdir)
// Daily local recovery point before the first editorial write. Uploads are immutable.
async function recoveryPoint() {
  const dir = join(dbdir, 'backups')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const filename = new Date().toISOString().slice(0, 10) + '.sqlite'
  const saved = (await readdir(dir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)).sort()
  if (saved.includes(filename)) return
  const temp = join(dir, randomUUID() + '.tmp')
  const { DatabaseSync, backup } = await import('node:sqlite')
  const connection = new DatabaseSync(join(dbdir, 'content.sqlite'), { readOnly: true })
  try {
    await backup(connection, temp)
    await rename(temp, join(dir, filename))
  } finally {
    connection.close()
  }
  for (const f of saved.slice(0, -6)) await unlink(join(dir, f))
}
const versions = async (params = {}) =>
  (await cms.find({ collection: 'revisions', limit: 15, sort: '-id', depth: 0, ...params })).docs
const baseline = (await versions({ sort: 'id', limit: 1 }))[0].content
let live = (await versions({ where: { published: { equals: true } }, limit: 1 }))[0]
const owners = await cms.find({ collection: 'owners', limit: 2, depth: 0 })
if (owners.totalDocs !== 1) throw Error('Initialize exactly one owner')
let owner = owners.docs[0]
const images = async () => [
  ...(await cms.find({ collection: 'photos', pagination: false, depth: 0, sort: '-id' })).docs.map(
    (p) => '/photos/' + p.filename,
  ),
  ...(await readdir(join(site, 'img'))).filter((f) => /^[\w-]+\.webp$/.test(f)).map((f) => '/img/' + f),
]
const staticFiles = new Map([
  ['/admin', 'ui/index.html'],
  ['/admin/', 'ui/index.html'],
  ['/admin/app.js', 'ui/app.js'],
  ['/admin/admin.css', 'ui/admin.css'],
  ['/admin/icons.js', 'node_modules/lucide/dist/umd/lucide.min.js'],
])
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
}
const msg = (res, status, error) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({ error }))
}
let cache
async function page() {
  const dir = await realpath(site)
  if (cache?.dir !== dir || cache?.id !== live.id) {
    const html = await readFile(join(dir, 'index.html'), 'utf8')
    cache = { dir, id: live.id, html: render(html, live.content, baseline), hash: digest(html) }
  }
  return cache
}
await page()
const publicPhoto = (path) =>
  live.content.sections.some((s) => s.visible && (s.photo === path || s.items?.some((i) => i.photo === path)))
const retry = 'Слишком много попыток. Подождите 10 минут.'
const expired = 'Войдите в панель заново.'
function allow(k, max, ms) {
  let hit = limits.get(k)
  if (!hit || hit.until < Date.now()) {
    hit = { n: 0, until: Date.now() + ms }
    limits.set(k, hit)
  }
  return ++hit.n <= max
}
function credentials(res, value) {
  res.setHeader(
    'Set-Cookie',
    cookie +
      '=' +
      value +
      '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
      (value ? ttl : 0) +
      (secure ? '; Secure' : ''),
  )
}
function signIn(res, previous) {
  const token = randomBytes(32).toString('hex')
  sessions.delete(previous)
  sessions.set(token, { expires: Date.now() + ttl * 1000 })
  credentials(res, token)
}
async function authenticate(email, password) {
  if (
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    email.length > 254 ||
    password.length > 256
  )
    return false
  try {
    const result = await cms.login({
      collection: 'owners',
      data: { email: email.trim().toLowerCase(), password },
    })
    return result.user.id === owner.id
  } catch {
    return false
  }
}
let writing = false,
  processingPhoto = false
sharp.cache(false)
sharp.concurrency(1)
async function handle(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname
  const get = req.method === 'GET' || req.method === 'HEAD'
  const json = (obj) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(obj))
  }
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (get && (path === '/' || path === '/index.html')) {
    const output = await page()
    res.setHeader('Content-Type', types['.html'])
    res.setHeader('X-Epil-Template', output.hash)
    return res.end(output.html)
  }
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; font-src 'self' data:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; frame-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'",
  )
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'same-origin')
  const sid = (req.headers.cookie || '')
    .split(/;\s*/)
    .find((v) => v.startsWith(cookie + '='))
    ?.slice(cookie.length + 1)
  const session = sessions.get(sid)
  const auth = session?.expires > Date.now()
  if (get) {
    if (path === '/admin/api/audit') {
      if (!auth) return msg(res, 401, expired)
      return json({ events: audit.latest() })
    }
    if (path === '/admin/api/state') {
      if (!auth) return msg(res, 401, expired)
      return json({
        email: owner.email,
        library: await images(),
        revisions: await versions(),
        publishedId: live.id,
        mfaEnabled: mfa.enabled(),
      })
    }
    let file = staticFiles.get(path)
    if (
      /^\/admin\/fonts\/(onest|jetbrains-mono|cormorant)\/(wght(-italic)?\.css|files\/[a-z0-9-]+\.woff2)$/.test(
        path,
      )
    )
      file = 'node_modules/@fontsource-variable/' + path.slice(13)
    if (/^\/photos\/[a-z0-9-]+\.webp$/.test(path) && (auth || publicPhoto(path)))
      file = join(media, path.slice(8))
    if (!file) return msg(res, 404, 'Файл не найден')
    const bytes = await readFile(file)
    res.setHeader('Content-Type', types[extname(file)])
    return res.end(bytes)
  }
  if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-epil-admin'] !== '1')
    return msg(res, 403, 'Запрос отклонён')
  const login = path === '/admin/api/login' || path === '/admin/api/login-factor',
    upload = path === '/admin/api/photo'
  if (!auth && !login) return msg(res, 401, expired)
  const ip = String(req.headers['x-epil-address'] || req.socket.remoteAddress).slice(0, 80)
  if (login && (!allow('ip:' + ip, 12, 600000) || !allow('login', 80, 600000))) return msg(res, 429, retry)
  if (auth && !allow('session:' + sid, 150, 60000)) return msg(res, 429, 'Подождите минуту.')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > (upload ? 12582912 : 1048576)) return msg(res, 413, 'Превышен размер файла или страницы')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks)
  const body = upload ? null : JSON.parse(raw.toString() || '{}')
  if (path === '/admin/api/login') {
    if (!(await authenticate(body.email, body.password))) {
      audit.add('login_denied')
      return msg(res, 401, 'Проверьте почту и пароль. После нескольких ошибок вход блокируется на 10 минут.')
    }
    if (mfa.enabled()) {
      const challenge = randomBytes(32).toString('hex')
      challenges.set(challenge, { expires: Date.now() + 5 * 60000, attempts: 0 })
      return json({ challenge })
    }
    signIn(res, sid)
    audit.add('login_ok')
    return json({ ok: true })
  }
  if (path === '/admin/api/login-factor') {
    const challenge = challenges.get(body.challenge)
    if (!challenge || challenge.expires <= Date.now()) return msg(res, 401, 'Время входа истекло. Введите пароль снова.')
    challenge.attempts++
    if (!mfa.verify(body.code)) {
      audit.add('login_denied')
      if (challenge.attempts >= 5) {
        challenges.delete(body.challenge)
        return msg(res, 401, 'Попытки исчерпаны. Введите пароль снова.')
      }
      return msg(res, 400, 'Код не подошёл. Проверьте код или дождитесь следующего.')
    }
    challenges.delete(body.challenge)
    signIn(res, sid)
    audit.add('login_ok')
    return json({ ok: true })
  }
  if (sessions.get(sid)?.expires <= Date.now() || !sessions.has(sid)) return msg(res, 401, expired)
  if (path === '/admin/api/logout') {
    sessions.delete(sid)
    credentials(res, '')
    return json({ ok: true })
  }
  if (upload) {
    if (processingPhoto) return msg(res, 429, 'Подождите окончания загрузки')
    processingPhoto = true
    try {
      if (!['ffd8ff', '89504e', '524946'].includes(raw.subarray(0, 3).toString('hex')))
        return msg(res, 415, 'Допустимы JPG, PNG и WebP')
      const photo = sharp(raw, { limitInputPixels: 40000000 })
      if (!['jpeg', 'png', 'webp'].includes((await photo.metadata()).format))
        return msg(res, 415, 'Допустимы JPG, PNG и WebP')
      const buffer = await photo
        .rotate()
        .resize(1800, 1800, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer()
      const doc = await cms.create({
        collection: 'photos',
        data: {},
        file: { data: buffer, mimetype: 'image/webp', name: randomUUID() + '.webp', size: buffer.length },
      })
      return json({ url: '/photos/' + doc.filename })
    } finally {
      processingPhoto = false
    }
  }
  if (writing) return msg(res, 409, 'Сохранение уже выполняется.')
  writing = true
  try {
    if (path === '/admin/api/mfa/setup') {
      if (!allow('change-factor', 8, 600000)) return msg(res, 429, retry)
      if (!(await authenticate(owner.email, body.currentPassword))) return msg(res, 400, 'Текущий пароль не подошёл.')
      if (!sessions.has(sid)) return msg(res, 401, expired)
      if (mfa.enabled() && !mfa.verify(body.currentCode)) return msg(res, 400, 'Текущий код не подошёл.')
      const setup = await mfa.createSetup(owner.email)
      if (!sessions.has(sid)) return msg(res, 401, expired)
      session.factorSetup = { secret: setup.secret, expires: Date.now() + 10 * 60000, attempts: 0 }
      return json(setup)
    }
    if (path === '/admin/api/mfa/confirm') {
      const setup = session.factorSetup
      if (!setup || setup.expires <= Date.now() || setup.attempts >= 8) {
        delete session.factorSetup
        return msg(res, 409, 'Настройка истекла. Откройте её заново.')
      }
      setup.attempts++
      const recoveryCodes = mfa.activate(setup.secret, body.code)
      if (!recoveryCodes) return msg(res, 400, 'Код из приложения не подошёл.')
      sessions.clear()
      challenges.clear()
      signIn(res, sid)
      return json({ recoveryCodes })
    }
    if (path === '/admin/api/account') {
      if (
        typeof body.password !== 'string' ||
        body.password.length < 14 ||
        body.password.length > 128 ||
        body.password === body.currentPassword ||
        typeof body.email !== 'string' ||
        !/^\S+@\S+\.\S+$/.test(body.email)
      )
        return msg(res, 400, 'Проверьте почту и укажите новый пароль от 14 до 128 символов.')
      if (!(await authenticate(owner.email, body.currentPassword)))
        return msg(res, 400, 'Текущий пароль не подошёл.')
      if (!sessions.has(sid)) return msg(res, 401, expired)
      if (mfa.enabled() && !mfa.verify(body.code)) return msg(res, 400, 'Код второго фактора не подошёл.')
      owner = await cms.update({
        collection: 'owners',
        id: owner.id,
        data: { email: body.email.trim().toLowerCase(), password: body.password },
      })
      audit.add('password_changed')
      sessions.clear()
      challenges.clear()
      credentials(res, '')
      return json({ ok: true })
    }
    if (!['/admin/api/save', '/admin/api/preview'].includes(path)) return msg(res, 404, 'Нет операции')
    const { content, base, published } = body
    const library = await images()
    try {
      validate(content, baseline, library)
    } catch (err) {
      return msg(res, 400, err instanceof TypeError ? 'Проверьте заполнение полей.' : err.message)
    }
    const html = await readFile(join(site, 'index.html'), 'utf8')
    const preview = path.endsWith('/preview')
    const result = render(html, content, baseline, preview)
    if (preview) return json({ html: result })
    if ((await versions({ limit: 1 }))[0].id !== base)
      return msg(res, 409, 'Кто-то уже изменил страницу. Обновите вкладку перед продолжением.')
    await recoveryPoint()
    const rev = await cms.create({
      collection: 'revisions',
      data: { content, published: published === true },
    })
    if (rev.published) {
      live = rev
      cache = undefined
      audit.add('published', rev.id)
    }
    return json(rev)
  } finally {
    writing = false
  }
}
const server = createServer({ requestTimeout: 30000 }, (req, res) =>
  handle(req, res).catch((err) => {
    console.error('CMS request failed', err.name, err.code || '')
    if (!res.headersSent)
      msg(
        res,
        err.code === 'ENOENT' ? 404 : err instanceof SyntaxError ? 400 : 500,
        'Не удалось обработать запрос.',
      )
    else res.destroy()
  }),
)
server.listen(Number(process.env.PORT || 4328), process.env.BIND || '127.0.0.1', () =>
  console.log('CMS ready'),
)
