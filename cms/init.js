// Run explicitly on an empty data volume. The web process cannot create a first owner.
import { readFile, access } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { connect, bootstrap, dbdir } from './db.js'
import { seed } from './seed.js'
import { site } from './db.js'
import { join } from 'node:path'
if (process.env.NODE_ENV === 'production') throw Error('Use the one-time schema initialization command')
await access(join(dbdir, 'content.sqlite')).then(
  () => {
    throw Error('Existing database')
  },
  (e) => {
    if (e.code !== 'ENOENT') throw e
  },
)
const { email, password } = JSON.parse(
  bootstrap === '-' ? readFileSync(0, 'utf8') : await readFile(bootstrap, 'utf8'),
)
if (!email || password.length < 20) throw Error('Invalid initial credentials')
const cms = await connect(true)
await cms.create({ collection: 'owners', data: { email, password } })
await cms.create({
  collection: 'revisions',
  data: { content: seed(await readFile(join(site, 'index.html'), 'utf8')), published: true },
})
await cms.destroy()
