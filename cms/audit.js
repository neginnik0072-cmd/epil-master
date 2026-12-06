import { chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const kinds = new Set(['login_ok', 'login_denied', 'password_changed', 'published'])
const retentionMs = 90 * 86400000
const maxEntries = 20000

export async function openAudit(directory) {
  const filename = join(directory, 'audit.sqlite')
  const db = new DatabaseSync(filename)
  await chmod(filename, 0o600)
  db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS events (' +
    'id INTEGER PRIMARY KEY, created INTEGER NOT NULL, kind TEXT NOT NULL, revision INTEGER)')
  const insert = db.prepare('INSERT INTO events(created,kind,revision) VALUES(?,?,?)')
  const list = db.prepare('SELECT created, kind, revision FROM events WHERE created>=? ORDER BY id DESC LIMIT 100')
  const pruneDate = db.prepare('DELETE FROM events WHERE created<?')
  const pruneLimit = db.prepare('DELETE FROM events WHERE id < (SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET ?)')
  const prune = () => {
    pruneDate.run(Date.now() - retentionMs)
    pruneLimit.run(maxEntries - 1)
  }
  prune()
  setInterval(() => {
    try { prune() } catch { console.error('Epil_master audit retention failed') }
  }, 3600000).unref()
  return {
    add(kind, revision = null) {
      if (!kinds.has(kind) || (kind === 'published' && !Number.isSafeInteger(revision))) return
      try {
        insert.run(Date.now(), kind, kind === 'published' ? revision : null)
        pruneLimit.run(maxEntries - 1)
      } catch {
        // App operations may already be committed. Report failures without logging the request.
        console.error('Epil_master audit write failed')
      }
    },
    latest() { return list.all(Date.now() - retentionMs) },
  }
}
