import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { chmod, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Secret, TOTP } from 'otpauth'
import QRCode from 'qrcode'

function authenticator(secret, email) {
  return new TOTP({ issuer: 'Epil_master', label: email, algorithm: 'SHA1', digits: 6, period: 30, secret })
}

function validCounter(secret, code, timestamp = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return null
  const factor = authenticator(secret, 'owner')
  const delta = factor.validate({ token: code.trim(), timestamp, window: 1 })
  return delta === null ? null : factor.counter({ timestamp }) + delta
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

export async function openMfa(directory) {
  const key = createHash('sha256').update('Epil_master MFA vault v1\n')
    .update(await readFile(join(directory, 'secret'))).digest()
  const filename = join(directory, 'mfa.sqlite')
  const db = new DatabaseSync(filename, { timeout: 5000 })
  await chmod(filename, 0o600)
  db.exec('PRAGMA secure_delete=ON;' +
    'CREATE TABLE IF NOT EXISTS factor (id INTEGER PRIMARY KEY CHECK(id=1), vault TEXT NOT NULL, used_counter INTEGER NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS recovery (hash TEXT PRIMARY KEY);')
  const active = db.prepare('SELECT vault, used_counter FROM factor WHERE id=1')
  const advance = db.prepare('UPDATE factor SET used_counter=? WHERE id=1 AND used_counter<?')
  const consume = db.prepare('DELETE FROM recovery WHERE hash=?')
  const setFactor = db.prepare('INSERT OR REPLACE INTO factor (id,vault,used_counter) VALUES (1,?,?)')
  const insertCode = db.prepare('INSERT INTO recovery (hash) VALUES (?)')

  function encrypt(secret) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')
  }
  function decrypt(vault) {
    const encoded = Buffer.from(vault, 'base64')
    const decipher = createDecipheriv('aes-256-gcm', key, encoded.subarray(0, 12))
    decipher.setAuthTag(encoded.subarray(12, 28))
    return Buffer.concat([decipher.update(encoded.subarray(28)), decipher.final()]).toString('utf8')
  }
  return {
    enabled: () => Boolean(active.get()),
    async createSetup(email) {
      const secret = new Secret({ size: 20 }).base32
      const uri = authenticator(secret, email).toString()
      const qr = await QRCode.toDataURL(uri, { width: 256, margin: 2 })
      return { secret, qr }
    },
    activate(secret, code) {
      const counter = validCounter(secret, code)
      if (counter === null) return null
      const codes = Array.from({ length: 10 }, () => randomBytes(10).toString('hex').match(/.{5}/g).join('-'))
      db.exec('BEGIN IMMEDIATE')
      try {
        setFactor.run(encrypt(secret), counter)
        db.exec('DELETE FROM recovery')
        for (const recovery of codes) insertCode.run(digest(recovery.replaceAll('-', '')))
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return codes
    },
    verify(code) {
      const row = active.get()
      if (!row || typeof code !== 'string' || code.length > 32) return false
      const token = code.trim().toLowerCase().replaceAll('-', '')
      if (/^[a-f\d]{20}$/.test(token)) return consume.run(digest(token)).changes === 1
      const counter = validCounter(decrypt(row.vault), code)
      return counter !== null && advance.run(counter, counter).changes === 1
    },
  }
}
