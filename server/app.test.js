import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import { recommend, consentVersion, questions } from '../src/quiz-model.js';
const origin='http://127.0.0.1';
const checkDir=mkdtempSync(join(tmpdir(),'epil-monitor-test-'));
const token=randomBytes(32).toString('hex');
const tokenFile=join(checkDir,'monitor-token');
writeFileSync(tokenFile,token,{mode:0o600});
Object.assign(process.env, { QUIZ_DB:':memory:', SMTP_FILE:'/dev/null', MONITOR_TOKEN_FILE:tokenFile,
  SITE_ORIGIN:origin, PORT:'0', BIND:'127.0.0.1' });
const outbox=[];
let offline=true;
let verified=0;
nodemailer.createTransport=options=>({
  verify:async()=>{++verified;if(offline) throw Error('Simulated outage');},
  sendMail:async message=>{
  outbox.options=options;
  if(offline) throw Error('Simulated outage');
  outbox.push(message);
}});
const { server, db, prune, deliver } = await import('./app.js');
if (!server.listening) await once(server,'listening');
test.after(()=>{server.close();db.close();rmSync(checkDir,{recursive:true,force:true});});
const answers=['legs','black','light','coarse','shave','reduce','course','time'];
test('Goals, pigmentation, prior laser, limited time and conflicting priorities',()=>{
  const cases=[
    [{},'Лазерная эпиляция'],[{2:'dark'},'Лазерная эпиляция'],
    [{1:'light'},'Электроэпиляция'],[{3:'few',4:'laser'},'Электроэпиляция'],
    [{5:'event',7:'now'},'Депиляция'],[{5:'event'},'Лазерная эпиляция'],
    [{5:'permanent',7:'now'},'Электроэпиляция'],[{6:'quick'},'Депиляция']
  ];
  for(const [changes,method] of cases) assert.equal(recommend(Object.assign([...answers],changes)).method,method);
});
test('Consent, report contents, retries, deduplication and deletion',async()=>{
  const url=origin+':'+server.address().port+'/api/quiz';
  const data={name:'Тест',phone:'+79000000000',consent:true,version:consentVersion,id:randomUUID(),answers};
  const post=async(p={},from=origin)=>(await fetch(url,{method:'POST',headers:{origin:from,'Content-Type':'application/json'},body:JSON.stringify({...data,...p})})).status;
  assert.equal(await post({},'https://invalid.example'),403);
  for(const invalid of [{consent:false},{version:''},{answers:[]},{phone:'123'},{answers:['__proto__',...answers.slice(1)]}])
    assert.equal(await post(invalid),400);
  assert.equal(db.prepare('SELECT count(*) n FROM leads').get().n,0);
  assert.equal(await post(),201);
  assert.equal(await post(),201);
  assert.equal(db.prepare('SELECT attempts FROM leads').get().attempts,1);
  offline=false;
  db.exec('UPDATE leads SET retry=0');
  await deliver();
  await deliver();
  assert.equal(outbox.length,1);
  const {text,to}=outbox[0];
  assert.equal(to,'epil.master@yandex.ru');
  assert.equal(outbox[0].from,to);
  assert.equal(outbox[0].cc,undefined);
  assert.equal(outbox[0].bcc,undefined);
  assert.equal(outbox.options.auth.user,to);
  assert.equal(outbox.options.host,'smtp.yandex.ru');
  assert.equal(outbox.options.port,465);
  assert.equal(outbox.options.secure,true);
  for(const term of [data.phone,data.name,consentVersion,recommend(answers).method,...questions.map(([,opts],i)=>opts[answers[i]])])
    assert.ok(text.includes(term));
  db.exec('UPDATE leads SET created=0');
  prune();
  assert.equal(db.prepare('SELECT count(*) n FROM leads').get().n,0);
});

test('Mail health hides status without token, detects outage and aged pending mail without sending',async()=>{
  const url=origin+':'+server.address().port+'/healthz/mail';
  const check=(provided=token)=>fetch(url,{headers:{Authorization:'Bearer '+provided}});
  const before=outbox.length;
  assert.equal((await fetch(url)).status,401);
  assert.equal((await check('0'.repeat(64))).status,401);
  assert.equal(verified,0);
  const now=Date.now;
  try{
    offline=true;
    let response=await check();
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{status:'degraded',smtp:'unavailable',queue:'ok'});
    assert.equal((await check()).status,503);
    assert.equal(verified,1);
    offline=false;
    Date.now=()=>now()+61000;
    db.prepare('INSERT INTO leads(id,created,version,phone,name,report) VALUES(?,?,?,?,?,?)')
      .run('health-test',Date.now()-400000,'test','+79000000000','test','private test body');
    response=await check();
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{status:'degraded',smtp:'ok',queue:'delayed'});
    db.prepare('DELETE FROM leads WHERE id=?').run('health-test');
    response=await check();
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{status:'ok',smtp:'ok',queue:'ok'});
    assert.equal(outbox.length,before);
  }finally{Date.now=now;}
});
