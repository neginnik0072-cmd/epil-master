import { getPayload, buildConfig } from 'payload'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import sharp from 'sharp'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
export const dbdir = resolve(process.env.CMS_DATA || '.local')
export const media = resolve(dbdir, 'photos')
export const site = resolve(process.env.SITE_DIR || '../dist')
export const bootstrap = process.env.BOOTSTRAP_FILE || resolve(dbdir, 'bootstrap')
export async function connect(init = false) {
  await mkdir(media, { recursive: true })
  const secret = (await readFile(resolve(dbdir, 'secret'), 'utf8')).trim()
  if (secret.length < 40) throw Error('Missing CMS secret')
  return getPayload({
    config: buildConfig({
      secret,
      telemetry: false,
      sharp,
      db: sqliteAdapter({ client: { url: 'file:' + resolve(dbdir, 'content.sqlite') }, push: init }),
      collections: [
        { slug: 'owners', auth: { maxLoginAttempts: 8, lockTime: 600000, useSessions: false }, fields: [] },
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
}
