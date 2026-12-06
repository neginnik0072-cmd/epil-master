import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import { recommend, consentVersion, questions } from '../src/quiz-model.js';
const origin='http://127.0.0.1';
Object.assign(process.env, { QUIZ_DB:':memory:', SMTP_FILE:'/dev/null', SITE_ORIGIN:origin, PORT:'0', BIND:'127.0.0.1' });
const outbox=[];
let offline=true;
nodemailer.createTransport=options=>({sendMail:async message=>{
  outbox.options=options;
  if(offline) throw Error('Simulated outage');
  outbox.push(message);
}});
const { server, db, prune, deliver } = await import('./app.js');
if (!server.listening) await once(server,'listening');
test.after(()=>{server.close();db.close();});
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
