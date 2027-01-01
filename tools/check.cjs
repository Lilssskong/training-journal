'use strict';
// Launch our own instance only. Do not query or modify the user's installed database.
const assert=require('node:assert/strict');
const fs=require('node:fs'), net=require('node:net'), path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:sleep}=require('node:timers/promises');
const {createHash}=require('node:crypto');
const home=path.resolve(__dirname,'..');
const fresh=fs.mkdtempSync(path.join(home,'.check-'));
let server;
async function test(){
  const tcp=net.createServer();
  tcp.listen(0,'127.0.0.1');await once(tcp,'listening');
  const port=String(tcp.address().port);await new Promise(resolve=>tcp.close(resolve));
  const base='http://127.0.0.1:'+port;
  const request=async(route,body)=>{
    const res=await fetch(base+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    if(!res.ok)throw Error(route+' returned '+res.status);
    return res.json();
  };
  const state=()=>request('/api/state');
  const save=(kind,value)=>request('/api/save',{kind,value,rev:0});
  const launch=async()=>{
    server=spawn(process.execPath,['server.js'],{cwd:home,env:{...process.env,TRAIN_PORT:port,TRAIN_DATA:fresh,TRAIN_REPORTS:fresh},windowsHide:true,stdio:['ignore','ignore','inherit']});
    for(let i=0;i<70;i++){
      if(server.exitCode!==null)throw Error('Server exited unexpectedly');
      if(fs.existsSync(path.join(fresh,'service.pid')) && Number(fs.readFileSync(path.join(fresh,'service.pid'),'utf8'))===server.pid){
        assert.equal((await request('/api/health')).app,'training-log');return;
      }
      await sleep(100);
    }
    throw Error('Timed out starting the isolated test server');
  };
  await launch();
  const s=await state();
  assert.deepEqual(s.sessions,[]);assert.deepEqual(s.weights,[]);assert.deepEqual(s.schedule,[]);assert.equal(s.nextChoice,null);
  assert.deepEqual(s.plans.map(x=>x.id).sort(),['back','chest','legs','legs-b','rest']);
  assert.deepEqual(s.plans.map(({rev,...p})=>p),require('../seed').plans);
  assert.ok(!s.reference.history.length && !s.reference.body);
  const js=await (await fetch(base+'/planner.js')).text();assert.match(js,/planFromLast/);
  const example=(date,load,planId='back')=>({
    date,planId,name:'背部',note:'private',feedback:{note:'private'},
    exercises:['辅助引体热身','辅助引体向上'].map(name=>({
      name,unit:'档',machine:'private',sets:[{load,reps:5,rir:0}]
    }))
  });
  const records=[example('2025-01-03',4),example('2025-01-02',3,'other'),example('2025-01-01',5)];
  records.push({date:'2025-01-03',cardio:{name:'爬坡',minutes:10,inclinePct:6,speedKmh:4.5,details:'private'}});
  const sandbox={actions:{},document:{addEventListener(){}},boot(){},allSessions:()=>records};
  for(const file of ['planner','report','assessment']){
    const source=await (await fetch(base+'/'+file+'.js')).text();
    require('node:vm').runInNewContext(source,sandbox);
  }
  const card=sandbox.dailyCardData('2025-01-03');
  assert.equal(card.stats[0][0],1);assert.equal(card.stats[2][0],1);
  assert.match(card.insights[0],/末组余力 0 次/);
  assert.match(card.insights[1],/最低辅助量减少 1 档/);
  assert.match(card.rows[1][1].join(" "),/坡度 6%.*4\.5 KM\/H/);
  assert.ok(!JSON.stringify(card).includes('private'));
  assert.throws(()=>sandbox.dailyCardData('2025-01-04'),/已保存/);
  console.log('PASS daily card, previous matching plan, assisted load, cardio, privacy and empty day');
  const {TrainingRules:rules}=require('../public/planner');
  for(const p of s.plans){
    const ex=p.exercises.find(e=>rules.option(p,e));
    if(!ex)continue;
    const {key,groups}=rules.option(p,ex);
    assert.equal(rules.mode(p,ex),null);
    const t={...ex,adaptive:key,targets:Array.from({length:groups+1},()=>({load:'40',reps:'6'}))};
    assert.equal(rules.mode(p,t),key);
    const set={index:1,load:'40',reps:6,quality:'正常',rir:''};
    const next=changes=>rules.next(p,t,{...ex,sets:[{...set,...changes}]},2);
    assert.equal(rules.rir(set),null);
    assert.equal(next({}).load,'40');
    assert.ok(next({quality:'动作变形'}).hard&&next({quality:'疼痛'}).hard);
    if(key==='press')assert.equal(next({rir:0}).load,'35');
    if(key==='chin')assert.equal(next({rir:0}).load,'50');
    if(key==='speed')assert.ok(next({quality:'明显减速'}).stop);
    if(key==='squat')assert.ok(next({rir:0}).stop);
  }
  const info=await request('/api/android-update');
  const apk=Buffer.from(await (await fetch(base+'/download/training-journal.apk')).arrayBuffer());
  assert.equal(apk.length,info.size);
  assert.equal(createHash('sha256').update(apk).digest('hex'),info.sha256);
  const elliptical={name:'椭圆机',minutes:20,warmupMin:3,cooldownMin:2,rpe:5,details:''};
  const climb={name:'跑步机爬坡走',minutes:15,inclinePct:2,speedKmh:3,details:''};
  const template={...s.plans.find(p=>p.id==='rest'),cardio:{...elliptical,alternative:climb}};
  const actual={...elliptical,resistance:4,cadence:108,cadenceUnit:'SPM',minutes:28,rpe:6,avgHr:135};
  const log={planId:'rest',date:'2025-01-05',name:'有氧',target:template,cardio:actual,exercises:[]};
  records.push(log,{...log,date:'2025-01-06',cardio:climb});
  const next=sandbox.planForDate(template,records,'2025-01-07').cardio;
  assert.equal(next.resistance,4);assert.equal(next.minutes,28);assert.equal(next.rpe,5);
  assert.equal(next.alternative.inclinePct,2);assert.equal(next.avgHr,undefined);
  assert.match(sandbox.cardioText(actual),/正式段 23 MIN.*108 SPM.*135/);
  const shared=JSON.stringify(sandbox.dailyCardData(log.date));
  assert.match(shared,/108 SPM/);assert(!shared.includes('135'));
  const bad={...template,id:'bad',cardio:{...elliptical,warmupMin:40}};
  await assert.rejects(save('plan',bad),/400/);
  console.log('PASS elliptical duration, prefill, treadmill alternative and heart rate privacy');
  const {links}=await request('/api/connect');
  if(links.length){
    const link=links[0];assert.ok(link.qr.startsWith('data:image/png;base64,'));
    const u=new URL(link.url),key=u.hash.slice(6);
    assert.ok(/^[0-9a-f]{64}$/.test(key));assert.equal(u.port,port);
    const req=(route,key)=>new Promise((resolve,reject)=>{
      const r=require('node:http').request(base+route,{method:'GET',headers:{Host:u.host,...(key?{Cookie:'training='+key}:{})}},res=>{res.resume();resolve(res.statusCode)});
      r.on('error',reject);r.end();
    });
    assert.equal(await req('/api/state'),401);
    assert.equal(await req('/api/state',key),200);
    assert.equal(await req('/api/connect',key),403);
    console.log('PASS QR generation and LAN authorization via loopback');
  }else console.log('SKIP LAN interface unavailable. Check on home Wi-Fi.');
  const d='2020-01-01';
  await save('weight',{id:d,kg:60,waistCm:80});
  await save('choice',{id:'next',planId:'legs-b',token:'test-choice'});
  await save('schedule',{id:d,planId:'legs-b'});
  const target=s.plans.find(x=>x.id==='legs-b');
  const e=target.exercises[0];
  await save('session',{id:'demo',date:d,planId:target.id,name:target.name,choiceToken:'test-choice',scheduleKey:d,target,
    note:'',feedback:{},exercises:[{name:e.name,unit:e.unit,countUnit:e.countUnit,machine:'',targetIndex:0,
    sets:[{index:1,load:'',reps:3,rir:'',restSeconds:60}]}]});
  await request('/api/report',{from:d,to:d,background:false});
  const report=fs.readFileSync(path.join(fresh,'最新训练反馈.txt'),'utf8');
  assert.ok(report.includes('3 轮') && report.includes('60 kg') && report.includes('80 cm') && report.includes('反馈：未填写'));
  await stop();await launch();
  const saved=await state();
  assert.equal(saved.sessions.length,1);assert.equal(saved.weights.length,1);assert.equal(saved.plans.length,5);
  assert.equal(saved.schedule[0].done,true);assert.equal(saved.nextChoice.token,saved.sessions[0].choiceToken);
  console.log('PASS empty installation, templates, logging, report, restart, calendar and APK '+info.versionName);
}
async function stop(){
  if(server && server.exitCode===null && server.signalCode===null){const done=once(server,'exit');server.kill();await done;}
}
test().finally(async()=>{
  await stop();
  if(path.dirname(fresh)===home && /^\.check-[a-z0-9]{6}$/i.test(path.basename(fresh)))fs.rmSync(fresh,{recursive:true,force:true,maxRetries:4});
}).catch(err=>{console.error(err);process.exitCode=1});
