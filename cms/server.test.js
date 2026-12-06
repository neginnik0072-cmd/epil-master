import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { TOTP } from 'otpauth'
const cwd = fileURLToPath(new URL('.', import.meta.url))
const password = () => randomBytes(24).toString('hex')
test(
  'Real Payload authentication, isolated drafts, photos, publishing and persistence',
  { timeout: 80000 },
  async (t) => {
    const dir = await mkdtemp(resolve(tmpdir(), 'epil-cms-test-'))
    const credentials = { email: 'test@example.org', password: password() }
    const sock = createServer()
    sock.listen(0, '127.0.0.1')
    await once(sock, 'listening')
    const port = sock.address().port
    sock.close()
    const origin = 'http://127.0.0.1:' + port
    const env = {
      ...process.env,
      CMS_DATA: dir,
      BOOTSTRAP_FILE: resolve(dir, 'bootstrap'),
      SITE_DIR: resolve(cwd, '../dist'),
      SITE_ORIGIN: origin,
      BIND: '127.0.0.1',
      PORT: String(port),
      NODE_ENV: 'development',
      PAYLOAD_TELEMETRY_DISABLED: '1',
    }
    let child
    const stop = async () => {
      if (child && child.exitCode === null && !child.killed) {
        child.kill()
        await once(child, 'exit')
      }
    }
    t.after(async () => {
      await stop()
      await rm(dir, { recursive: true, force: true })
    })
    await writeFile(env.BOOTSTRAP_FILE, JSON.stringify(credentials), { mode: 0o600 })
    await writeFile(resolve(dir, 'secret'), password(), { mode: 0o600 })
    execFileSync(process.execPath, ['init.js'], { cwd, env, timeout: 30000 })
    async function start() {
      child = spawn(process.execPath, ['server.js'], {
        cwd,
        env: { ...env, NODE_ENV: 'production' },
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      for await (const bytes of child.stdout) {
        if (String(bytes).includes('CMS ready')) return
      }
      throw Error('CMS did not start')
    }
    await start()
    let cookie = ''
    const get = (path) => fetch(origin + path, { headers: { cookie } })
    const api = (action, data = {}, o = origin) =>
      fetch(origin + '/admin/api/' + action, {
        method: 'POST',
        headers: { origin: o, cookie, 'x-epil-admin': '1' },
        body: Buffer.isBuffer(data) ? data : JSON.stringify(data),
      })
    const login = async () => {
      const res = await api('login', credentials)
      assert.equal(res.status, 200)
      const header = res.headers.get('set-cookie')
      assert.match(header, /HttpOnly.*SameSite=Strict/)
      cookie = header.split(';')[0]
    }
    const state = () => get('/admin/api/state').then((r) => r.json())
    assert.equal((await get('/admin/api/state')).status, 401)
    assert.equal((await get('/admin/api/audit')).status, 401)
    assert.equal((await api('save')).status, 401)
    assert.equal((await api('login', credentials, 'https://other.example')).status, 403)
    assert.equal((await api('login', { ...credentials, password: 'wrong' })).status, 401)
    await login()
    const first = (await state()).revisions[0]
    const content = structuredClone(first.content)
    const original = await (await get('/')).text()
    assert.equal(original, await readFile(resolve(env.SITE_DIR, 'index.html'), 'utf8'))
    assert.equal((await api('photo', Buffer.from('bad image'))).ok, false)
    const photo = await (await api('photo', await readFile(resolve(cwd, '../public/img/s-room.webp')))).json()
    assert.ok(photo.url?.startsWith('/photos/'))
    assert.equal((await fetch(origin + photo.url)).status, 404)
    content.sections.find((s) => s.key === 'studio').items.push({ title: 'Кабинет', photo: photo.url })
    content.sections[0].title = 'Проверка публикации'
    const draft = await (await api('save', { content, base: first.id, published: false })).json()
    assert.ok(draft.id)
    assert.equal(await (await get('/')).text(), original)
    assert.equal((await api('save', { content, base: first.id, published: true })).status, 409)
    const pre = await (await api('preview', { content })).json()
    assert.ok(pre.html?.includes('Проверка'))
    assert.equal((await api('save', { content, base: draft.id, published: true })).status, 200)
    assert.ok((await (await get('/')).text()).includes('Проверка'))
    assert.equal((await fetch(origin + photo.url)).status, 200)
    const next = { email: 'other@example.org', password: password() }
    assert.equal((await api('account', { ...next, currentPassword: 'bad' })).ok, false)
    assert.equal((await api('account', { ...next, currentPassword: credentials.password })).status, 200)
    assert.equal((await get('/admin/api/state')).status, 401)
    assert.equal((await api('login', credentials)).status, 401)
    Object.assign(credentials, next)
    await login()
    assert.equal((await api('logout')).status, 200)
    assert.equal((await get('/admin/api/state')).status, 401)
    await stop()
    await start()
    await login()
    assert.ok((await (await get('/')).text()).includes('Проверка'))
    const latest = await state()
    assert.equal(latest.revisions.length, 3)
    assert.equal(
      (await api('save', { base: latest.revisions[0].id, content: first.content, published: true })).status,
      200,
    )
    assert.equal(await (await get('/')).text(), original)
    const journalResponse = await get('/admin/api/audit')
    assert.equal(journalResponse.status, 200)
    const {events} = await journalResponse.json()
    assert.ok(events.some(event=>event.kind==='login_denied'))
    assert.ok(events.some(event=>event.kind==='login_ok'))
    assert.ok(events.some(event=>event.kind==='password_changed'))
    assert.equal(events.filter(event=>event.kind==='published').length,2)
    assert.ok(events.every(event=>Object.keys(event).sort().join(',')==='created,kind,revision'))
    assert.equal((await fetch(origin + photo.url)).status, 404)
    const beforeEnrollment = cookie
    const setupResponse = await api('mfa/setup', { currentPassword: credentials.password })
    assert.equal(setupResponse.status, 200)
    const setup = await setupResponse.json()
    assert.match(setup.qr, /^data:image\/png;base64,/)
    const factor = new TOTP({ secret: setup.secret })
    const earlierCode = factor.generate({ timestamp: Date.now() - 30000 })
    const enrollment = await api('mfa/confirm', { code: earlierCode })
    assert.equal(enrollment.status, 200)
    const { recoveryCodes } = await enrollment.json()
    assert.equal(new Set(recoveryCodes).size, 10)
    cookie = beforeEnrollment
    assert.equal((await get('/admin/api/state')).status, 401)
    await stop()
    await start()
    async function challenge() {
      const response = await api('login', credentials)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('set-cookie'), null)
      assert.equal((await get('/admin/api/state')).status, 401)
      return (await response.json()).challenge
    }
    let token = await challenge()
    assert.equal((await api('login-factor', { challenge: token, code: 'bad' })).status, 400)
    const code = factor.generate()
    const verified = await api('login-factor', { challenge: token, code })
    assert.equal(verified.status, 200)
    cookie = verified.headers.get('set-cookie').split(';')[0]
    assert.equal((await state()).mfaEnabled, true)
    await api('logout')
    token = await challenge()
    assert.equal((await api('login-factor', { challenge: token, code })).status, 400)
    const recovered = await api('login-factor', { challenge: token, code: recoveryCodes[0] })
    assert.equal(recovered.status, 200)
    token = await challenge()
    assert.equal((await api('login-factor', { challenge: token, code: recoveryCodes[0] })).status, 400)
    assert.equal((await api('login-factor', { challenge: token, code: recoveryCodes[1] })).status, 200)
  },
)
