// PROTOTYPE. Local Payload API, disposable SQLite, no connection to the production site.
import { createServer } from 'node:http'
import { readFile, mkdir, readdir } from 'node:fs/promises'
import { randomBytes, randomUUID } from 'node:crypto'
import { resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildConfig, getPayload } from 'payload'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import sharp from 'sharp'
import { seed } from './seed.js'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
if (process.env.NODE_ENV === 'production') throw Error('Local prototype only')
const port = Number(process.env.PORT || 4317)
const media = resolve('.sandbox/photos')
await mkdir(media, { recursive: true })
const cms = await getPayload({
  config: buildConfig({
    secret: randomBytes(32).toString('hex'),
    telemetry: false,
    sharp,
    db: sqliteAdapter({ client: { url: 'file:.sandbox/PROTOTYPE-wipe-me.sqlite' }, push: true }),
    collections: [
      {
        slug: 'revisions',
        fields: [
          { name: 'content', type: 'json', required: true },
          { name: 'published', type: 'checkbox', defaultValue: false },
        ],
      },
      { slug: 'photos', upload: { staticDir: media, mimeTypes: ['image/webp'] }, fields: [] },
    ],
  }),
})
const revisions = async () =>
  (await cms.find({ collection: 'revisions', limit: 15, sort: '-id', depth: 0 })).docs
const original = seed()
if (!(await revisions()).length)
  await cms.create({ collection: 'revisions', data: { content: original, published: true } })
const library = (await readdir('../../public/img')).filter((f) => f.endsWith('.webp')).map((f) => '/img/' + f)
const files = new Map([
  ['/prototype/admin', 'index.html'],
  ['/admin.css', 'admin.css'],
  ['/app.js', 'app.js'],
  ['/favicon.svg', '../../public/favicon.svg'],
  ['/icons.js', 'node_modules/lucide/dist/umd/lucide.min.js'],
])
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
}
const no = (res, code) => {
  res.writeHead(code)
  res.end()
}
createServer(async (req, res) => {
  try {
    const host = req.headers.host
    if (!['127.0.0.1:' + port, 'localhost:' + port].includes(host)) return no(res, 403)
    const path = new URL(req.url, 'http://' + host).pathname
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    )
    const json = (obj) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(obj))
    }
    if (req.method === 'GET') {
      if (path === '/') {
        res.writeHead(302, { Location: '/prototype/admin' })
        return res.end()
      }
      if (path === '/api/state') {
        const photos = (await cms.find({ collection: 'photos', pagination: false, depth: 0 })).docs.map(
          (p) => '/photos/' + p.filename,
        )
        return json({ revisions: await revisions(), library: [...photos, ...library] })
      }
      let file = files.get(path)
      if (/^\/(img|photos)\/[a-z\d-]+\.webp$/.test(path))
        file = path.startsWith('/img/') ? '../../public' + path : '.sandbox' + path
      if (
        /^\/fonts\/(onest|cormorant|jetbrains-mono)\/(wght(-italic)?\.css|files\/[a-z\d-]+\.woff2)$/.test(path)
      )
        file = 'node_modules/@fontsource-variable/' + path.slice(7)
      if (!file) return no(res, 404)
      const data = await readFile(file)
      res.setHeader('Content-Type', types[extname(file)])
      return res.end(data)
    }
    if (req.method !== 'POST' || req.headers.origin !== 'http://' + host || req.headers['x-epil-demo'] !== '1')
      return no(res, 403)
    let size = 0,
      chunks = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > 12582912) return no(res, 413)
      chunks.push(chunk)
    }
    const raw = Buffer.concat(chunks)
    if (path === '/api/photo') {
      const buffer = await sharp(raw, { limitInputPixels: 45000000 })
        .rotate()
        .resize(1800, 1800, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer()
      const photo = await cms.create({
        collection: 'photos',
        data: {},
        file: { data: buffer, mimetype: 'image/webp', name: randomUUID() + '.webp', size: buffer.length },
      })
      return json({ url: '/photos/' + photo.filename })
    }
    if (path === '/api/save') {
      const { content, published, base } = JSON.parse(raw)
      if ((await revisions())[0].id !== base) return no(res, 409)
      if (!Array.isArray(content.sections) || !content.sections.length) return no(res, 400)
      const revision = await cms.create({
        collection: 'revisions',
        data: { content, published: published === true },
      })
      return json(revision)
    }
    return no(res, 404)
  } catch (err) {
    console.error(err.message)
    no(res, err.code === 'ENOENT' ? 404 : 400)
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/prototype/admin'))
