import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';
import { questions, validAnswers, recommend, consentVersion } from '../src/quiz-model.js';

const inbox = 'epil.master@yandex.ru';
const secret = process.env.SMTP_FILE || '/run/secrets/yandex-smtp';
const monitorToken = process.env.MONITOR_TOKEN_FILE || '/run/secrets/monitor-token';
const origin = process.env.SITE_ORIGIN || 'https://152.228.121.198';
const db = new DatabaseSync(process.env.QUIZ_DB || '/data/quiz.db');
db.exec(`PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS leads (
 id TEXT PRIMARY KEY, created INTEGER NOT NULL, version TEXT NOT NULL,
 phone TEXT NOT NULL, name TEXT NOT NULL, report TEXT NOT NULL,
 sent INTEGER, attempts INTEGER DEFAULT 0, retry INTEGER DEFAULT 0
);`);
const prune = () => db.prepare('DELETE FROM leads WHERE created <= ?').run(Date.now()-30*86400000);
prune();
setInterval(prune, 60000).unref();

function report({name, phone, answers, version}, now) {
  const date = new Date(now).toLocaleString('ru-RU',{ timeZone:'Asia/Yekaterinburg' });
  const r = recommend(answers);
  return [
    'Заявка на консультацию · '+date+' (Тюмень)', name || 'Имя не указано', phone,
    '', 'Рекомендация — '+r.method, r.why, r.effect, r.extra, r.zoneNote, '',
    ...questions.map(([title, choices],i) => (i+1)+'. '+title+'\n'+choices[answers[i]]+'\n'),
    'Согласие на обработку данных получено '+date+' (Тюмень), версия '+version+'.',
  ].join('\n');
}

function mailTransport() {
  return nodemailer.createTransport({
    host:'smtp.yandex.ru', port:465, secure:true, connectionTimeout:10000, socketTimeout:20000,
    auth:{ user:inbox, pass:readFileSync(secret,'utf8').trim() },
    disableFileAccess:true, disableUrlAccess:true,
  });
}

let lastMailCheck = { expires:0 };
let checkingMail;
async function smtpStatus() {
  if (lastMailCheck.expires > Date.now()) return lastMailCheck.status;
  if (!checkingMail) {
    checkingMail = (async () => {
      let transport;
      try {
        transport = mailTransport();
        await transport.verify();
        return 'ok';
      } catch {
        return 'unavailable';
      } finally {
        transport?.close?.();
      }
    })().then(status => {
      lastMailCheck = { status, expires:Date.now()+60000 };
      return status;
    }).finally(() => { checkingMail = undefined; });
  }
  return checkingMail;
}

function isMonitor(header) {
  if (typeof header !== 'string' || !/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  try {
    const expected = readFileSync(monitorToken,'utf8').trim();
    return /^[a-f0-9]{64}$/.test(expected) && timingSafeEqual(Buffer.from(header.slice(7)),Buffer.from(expected));
  } catch {
    return false;
  }
}

async function mailHealth(req,res) {
  const json = (status, data) => {
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(JSON.stringify(data));
  };
  if (!isMonitor(req.headers.authorization)) return json(401,{status:'unauthorized'});
  const smtp = await smtpStatus();
  try {
    const delayed = db.prepare('SELECT 1 FROM leads WHERE sent IS NULL AND created<=? LIMIT 1').get(Date.now()-300000);
    const queue = delayed ? 'delayed' : 'ok';
    const ok = smtp === 'ok' && queue === 'ok';
    return json(ok?200:503,{status:ok?'ok':'degraded',smtp,queue});
  } catch {
    return json(503,{status:'degraded',smtp,queue:'unavailable'});
  }
}

let running = false;
async function deliver() {
  if (running || !existsSync(secret)) return;
  running = true;
  try {
    for (const row of db.prepare('SELECT * FROM leads WHERE sent IS NULL AND retry<=? ORDER BY created LIMIT 10').all(Date.now())) {
      try {
        const smtp = mailTransport();
        await smtp.sendMail({from:inbox, to:inbox, subject:'Epil_master · Заявка на консультацию №'+row.id.slice(0,8),
          text:row.report, messageId:'<quiz-'+row.id+'@yandex.ru>'});
        db.prepare('UPDATE leads SET sent=? WHERE id=?').run(Date.now(),row.id);
      } catch {
        console.error('SMTP failed. Report queued for retry.');
        db.prepare('UPDATE leads SET attempts=attempts+1, retry=? WHERE id=?')
          .run(Date.now()+Math.min(3600000,30000*2**row.attempts),row.id);
      }
    }
  } finally { running=false; }
}
setInterval(deliver, 10000).unref();
deliver();

const limits = new Map();
function limited(key, max, window) {
  const now = Date.now();
  const recent = (limits.get(key)||[]).filter(t=>t>now-window);
  if (recent.length >= max) return true;
  limits.set(key,[...recent,now]);
  return false;
}
setInterval(()=>{for(const [key,t] of limits) if(t.at(-1)<Date.now()-600000) limits.delete(key);},60000).unref();

const server = createServer(async (req,res) => {
  if (req.method === 'GET' && req.url === '/healthz/mail') return mailHealth(req,res);
  const send = status => {
    res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({ok:status===201}));
  };
  if (req.url !== '/api/quiz' || req.method !== 'POST') return send(404);
  if (req.headers.origin !== origin) return send(403);
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return send(415);
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
  if (limited(ip,20,600000) || limited('*',120,60000)) return send(429);
  let data;
  try {
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 2048) return send(413);
    }
    data = JSON.parse(raw);
  } catch { return send(400); }
  if (!data || data.consent !== true || data.version !== consentVersion ||
      typeof data.id !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(data.id) ||
      typeof data.name !== 'string' || !/^[\p{L}\p{M} .’'-]{0,50}$/u.test(data.name) ||
      typeof data.phone !== 'string' || !/^\+7[3489]\d{9}$/.test(data.phone) || !validAnswers(data.answers)) return send(400);
  const now = Date.now();
  try {
    const prior = db.prepare('SELECT phone FROM leads WHERE id=?').get(data.id);
    if (prior) return send(prior.phone === data.phone ? 201 : 409);
    if (db.prepare('SELECT count(*) n FROM leads WHERE phone=? AND created>?').get(data.phone,now-3600000).n>=3 ||
        limited('post:'+ip,6,600000)) return send(429);
    db.prepare('INSERT INTO leads (id,created,version,phone,name,report) VALUES(?,?,?,?,?,?)')
      .run(data.id,now,data.version,data.phone,data.name,report(data,now));
  } catch { return send(503); }
  send(201);
  void deliver();
});
server.requestTimeout=15000;
server.listen(Number(process.env.PORT || 8080), process.env.BIND || '0.0.0.0');
export { server, db, prune, deliver };
