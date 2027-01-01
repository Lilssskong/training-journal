'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const {plans,reference} = require('./seed');
const port = Number(process.env.TRAIN_PORT || 8765);
const dir = process.env.TRAIN_DATA || path.join(__dirname,'data');
const updater = require('./desktop-update.cjs').createController(dir, port);
fs.mkdirSync(dir,{recursive:true});
const db = new DatabaseSync(path.join(dir,'training.sqlite'));
db.exec(`PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS entry(kind TEXT, id TEXT, rev INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY(kind,id));
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
const put = db.prepare('INSERT OR IGNORE INTO entry VALUES (?,?,1,?)');
db.exec('BEGIN IMMEDIATE');
try {
  if (!db.prepare("SELECT 1 FROM settings WHERE key='initialized'").get()) {
    for (const p of plans) put.run('plan',p.id,JSON.stringify(p));
    db.prepare('INSERT INTO settings VALUES (?,?)').run('initialized','1');
  }
  db.prepare('INSERT OR IGNORE INTO settings VALUES (?,?)').run('key',crypto.randomBytes(32).toString('hex'));
  db.exec('COMMIT');
} catch(e) { db.exec('ROLLBACK'); throw e; }
const key = db.prepare("SELECT value FROM settings WHERE key='key'").get().value;
const records = kind => db.prepare('SELECT rev,value FROM entry WHERE kind=? ORDER BY rowid').all(kind).map(r=>({...JSON.parse(r.value),rev:r.rev}));
const fail = (status,message) => {throw Object.assign(new Error(message),{status})};
const check = ok => {if (!ok) fail(400,'请检查输入的日期、动作、重量和次数。')};
const string = (v,n=4000) => typeof v==='string' && v.length<=n;
const named = v => string(v,90) && !!v.trim();
const idOK = v => typeof v==='string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);
const dateOK = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const range = (v,lo,hi) => (typeof v==='string'||typeof v==='number') && /^\d+(\.\d+)?$/.test(v) && Number(v)>=lo && Number(v)<=hi;
const optional = (v,lo,hi) => v==='' || range(v,lo,hi);
const units = ['kg','磅','档','自重'];
function validateCardio(c,allowAlternative){
  check(c&&named(c.name)&&range(c.minutes,1,600)&&Number.isInteger(Number(c.minutes))&&string(c.details,300));
  for(const [key,max] of Object.entries({inclinePct:100,speedKmh:100,resistance:999,cadence:500,rpe:10,avgHr:250,warmupMin:600,cooldownMin:600})){
    check(optional(c[key]??'',0,max));
  }
  for(const key of ['warmupMin','cooldownMin','avgHr'])if(c[key]!=null&&c[key]!=='')check(Number.isInteger(+c[key]));
  check((c.avgHr==null||c.avgHr===''||+c.avgHr>0)&&(!c.cadenceUnit||['RPM','SPM'].includes(c.cadenceUnit)));
  check(Number(c.warmupMin||0)+Number(c.cooldownMin||0)<=Number(c.minutes));
  if(c.alternative!=null){
    check(allowAlternative&&/椭圆/.test(c.name)&&!/椭圆/.test(c.alternative.name));
    validateCardio(c.alternative,false);
  }
}
function validate(kind,v) {
  check(v && idOK(v.id));
  if(kind==='choice'){
    check(v.id==='next' && idOK(v.token) && idOK(v.planId) && db.prepare("SELECT 1 FROM entry WHERE kind='plan' AND id=?").get(v.planId));
    return;
  }
  if(kind==='weight'){
    const now=new Date();
    const localDay=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    if(!dateOK(v.id) || new Date(v.id).toISOString().slice(0,10)!==v.id || v.id>localDay)fail(400,'请填写正确的测量日期，不能晚于今天。');
    if(v.kg==null && v.waistCm==null)fail(400,'请至少填写体重或腰围中的一项。');
    for(const [key,label,max] of [['kg','体重（kg）',500],['waistCm','腰围（cm）',300]]){
      const n=v[key];
      if(n!=null && (typeof n!=='number'||!range(n,1,max)||!/^\d+(\.\d{1,2})?$/.test(String(n))))fail(400,'请检查'+label+'，范围 1–'+max+'，最多两位小数。');
    }
    return;
  }
  if (kind==='schedule') {check(dateOK(v.id) && (v.scheduledFor==null || dateOK(v.scheduledFor)) && idOK(v.planId) && db.prepare("SELECT 1 FROM entry WHERE kind='plan' AND id=?").get(v.planId));return;}
  check(named(v.name) && string(v.note) && Array.isArray(v.exercises) && v.exercises.length<=40);
  for(const e of v.exercises)check(e && (e.countUnit==null || ['次','秒','步','轮'].includes(e.countUnit)));
  if(v.cardio!=null)validateCardio(v.cardio,kind==='plan');
  if(kind==='plan') {
    if(v.phase!=null)check(idOK(v.phase));
    if(v.alternate!=null){
      check(v.alternate.alternate==null && v.alternate.phase && v.alternate.phase!==v.phase);
      validate('plan',{...v.alternate,id:v.id});
    }
    check(string(v.focus,120) && (v.id==='rest'?v.exercises.length===0:(v.exercises.length>0||v.cardio)));
    for(const e of v.exercises){
      if(e.replaces!=null)check(named(e.replaces));
      check(named(e.name) && units.includes(e.unit) && string(e.rest,100) && string(e.note) && Array.isArray(e.targets) && e.targets.length>0 && e.targets.length<=60);
      for(const t of e.targets) check(string(t.load,30) && string(t.reps,30) && !!t.reps.trim());
    }
  } else {
    if(v.scheduleKey!=null)check(dateOK(v.scheduleKey));
    check(dateOK(v.date) && idOK(v.planId) && (v.planId==='rest'?v.exercises.length===0:(v.exercises.length>0||v.cardio)));
    for(const e of v.exercises){
      check(named(e.name) && units.includes(e.unit) && string(e.machine,100) && Array.isArray(e.sets) && e.sets.length>0 && e.sets.length<=60);
      for(const s of e.sets) check((s.quality==null||['正常','明显减速','动作变形','疼痛'].includes(s.quality)) && optional(s.load,0,2000) && Number.isInteger(s.reps) && s.reps>=0 && s.reps<=1000 && optional(s.rir,0,20) && optional(s.restSeconds??'',0,3600) && Number.isInteger(s.index) && s.index>=1 && s.index<=60);
    }
    const f=v.feedback;
    check(f && optional(f.weight??'',1,500) && optional(f.minutes??'',1,1440) && ['shoulder','knee','back','hip','hipNext','condition'].every(k=>string(f[k]??'',500)));
    if(v.target!==null){validate('plan',v.target);check(v.target.id===v.planId);}
  }
}
function interfaces(){
  return Object.values(os.networkInterfaces()).flat().filter(i=>i.family==='IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address));
}
const loopback = host => host==='127.0.0.1' || host==='localhost';
function sameSubnet(ip,interfaces){
  const allow = new net.BlockList();
  for(const i of interfaces) if(i.cidr) allow.addSubnet(i.address,Number(i.cidr.split('/')[1]),'ipv4');
  return net.isIPv4(ip) && allow.check(ip,'ipv4');
}
const matchKey = v => typeof v==='string' && /^[a-f0-9]{64}$/.test(v) && crypto.timingSafeEqual(Buffer.from(v),Buffer.from(key));
async function read(req) {
  let body='';let size=0;
  for await(const chunk of req) {size+=chunk.length;if(size>400000) fail(413,'单条记录过大。');body+=chunk.toString('latin1');}
  try{return JSON.parse(Buffer.from(body,'latin1').toString('utf8'));}catch{fail(400,'请求格式错误。')}
}
const files={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css'],'/icon.png':['icon.png','image/png']};
for (const file of ['planner','forms','report','assessment','catalog','mobile','guided','calendar']) files['/'+file+'.js']=[file+'.js','text/javascript'];
const {currentProgram}=require('./public/planner');
function trainingState(){
  const state={plans:records('plan'),sessions:records('session'),schedule:records('schedule'),weights:records('weight'),nextChoice:records('choice')[0]||null,reference};
  return currentProgram(state,new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date()));
}
const buildReport=require('./public/report');
const server=http.createServer(async(req,res)=>{
  const send=(status,v)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(v))};
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try{
    const adapters=interfaces();
    const host=req.headers.host||'';
    const local=loopback(host.split(':')[0]) && req.socket.remoteAddress==='127.0.0.1';
    if(!local && (!adapters.some(i=>i.address===host.split(':')[0]) || !(req.socket.remoteAddress==='127.0.0.1'||sameSubnet(req.socket.remoteAddress,adapters)))) fail(403,'仅限本机和同一局域网访问。');
    const route=req.url.split('?')[0];
    if(req.method!=='GET' && (req.headers.origin && req.headers.origin!=='http://'+host || req.headers['content-type']!=='application/json')) fail(403,'无效请求来源。');
    if(req.method==='GET' && route==='/api/android-update'){
      const metadata=path.join(__dirname,'android','release','android-update.json');
      if(!fs.existsSync(metadata))fail(404,'暂无安卓更新。');
      return send(200,JSON.parse(fs.readFileSync(metadata,'utf8')));
    }
    if(req.method==='GET' && route==='/download/training-journal.apk'){
      const apk=path.join(__dirname,'android','release','training-journal.apk');
      if(!fs.existsSync(apk))fail(404,'安卓安装包暂不可用。');
      res.setHeader('Content-Type','application/vnd.android.package-archive');
      res.setHeader('Content-Disposition','attachment; filename="training-journal.apk"');
      res.end(fs.readFileSync(apk));return;
    }
    if(local && req.method==='GET' && route==='/desktop.js'){
      res.setHeader('Content-Type','text/javascript; charset=utf-8');
      return res.end(fs.readFileSync(path.join(__dirname,'public','desktop.js')));
    }
    if(local && req.method==='GET' && route==='/'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      const html=fs.readFileSync(path.join(__dirname,'public','index.html'),'utf8');
      return res.end(html.replace('</body>','<script defer src="/desktop.js"></script></body>'));
    }
    if(req.method==='GET' && Object.hasOwn(files,route)){
      const [file,type]=files[route];res.setHeader('Content-Type',type+'; charset=utf-8');res.end(fs.readFileSync(path.join(__dirname,'public',file)));return;
    }
    if(route==='/api/health' && req.method==='GET')return send(200,{app:'training-log',ok:true,...(local?updater.health():{})});
    if(route==='/api/desktop-update' && local){
      if(req.method==='POST'){await read(req);updater.check()}
      if(req.method==='GET'||req.method==='POST')return send(200,updater.status());
    }
    if(route==='/api/pair' && req.method==='POST'){
      if(!matchKey((await read(req)).key))fail(401,'配对链接无效，请在电脑上重新打开「连接手机」。');
      res.setHeader('Set-Cookie','training='+key+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000');
      return send(200,{ok:true});
    }
    if(!local && !matchKey((req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('training='))?.slice(9)))fail(401,'请使用电脑端「连接手机」提供的二维码或配对链接。');
    if(req.method==='GET' && route==='/api/connect'){
      if(!local) fail(403,'请在电脑端打开。');
      const QR=require('qrcode');
      const links=await Promise.all(adapters.map(async i=>{const url='http://'+i.address+':'+port+'/#pair='+key;return {address:i.address,url,qr:await QR.toDataURL(url,{margin:2,width:224})}}));
      return send(200,{links,configured:path.basename(process.execPath).toLowerCase()==='trainingjournal.exe'});
    }
    if(req.method==='GET' && route==='/api/state'){
      // Older APKs assume every row in weights has a numeric kg value.
      const state=trainingState();
      const waistOnly=state.weights.filter(w=>w.kg==null);
      if(waistOnly.length)state.weights=state.weights.filter(w=>w.kg!=null);
      return send(200,{...state,waistOnly,local});
    }
    if(req.method==='POST' && route==='/api/report'){
      updater.activity();
      const {from,to,background}=await read(req);
      check(dateOK(from) && dateOK(to) && from<=to && typeof background==='boolean');
      const report=buildReport(trainingState(),from,to,background);
      const folder=process.env.TRAIN_REPORTS || path.join(__dirname,'评估报告');
      fs.mkdirSync(folder,{recursive:true});
      const tmp=path.join(folder,crypto.randomUUID()+'.tmp');
      fs.writeFileSync(tmp,'\uFEFF'+report);
      fs.renameSync(tmp,path.join(folder,'最新训练反馈.txt'));
      return send(200,{ok:true});
    }
    if(req.method==='POST' && route==='/api/save'){
      updater.activity();
      const {kind,value,rev}=await read(req);
      check(['plan','session','schedule','weight','choice'].includes(kind) && Number.isInteger(rev) && rev>=0);
      validate(kind,value);
      const prev=db.prepare('SELECT rev,value FROM entry WHERE kind=? AND id=?').get(kind,value.id);
      const clean=kind==='weight'?{id:value.id}:{...value};delete clean.rev;
      if(kind==='weight'){
        // Old devices only send kg. Omitted fields are retained, explicit null clears one field.
        const existing=prev?JSON.parse(prev.value):{};
        for(const field of ['kg','waistCm']){
          const n=Object.hasOwn(value,field)?value[field]:existing[field];
          if(n!=null)clean[field]=n;
        }
      }
      const data=JSON.stringify(clean);
      if(prev?.value===data) return send(200,{rev:prev.rev});
      if((prev?.rev||0)!==rev) fail(409,'另一台设备已更新这条内容。你的输入已保留，请返回列表核对最新版后再编辑。');
      if(prev) db.prepare('UPDATE entry SET rev=rev+1,value=? WHERE kind=? AND id=?').run(data,kind,clean.id);
      else put.run(kind,clean.id,data);
      return send(200,{rev:rev+1});
    }
    fail(404,'内容不存在。');
  }catch(e){if(!e.status) console.error(e);send(e.status||500,e.status?{error:e.message}:{error:'服务暂时无法完成操作。'});}
});
server.listen(port,'0.0.0.0',()=>{
  fs.writeFileSync(path.join(dir,'service.pid'),String(process.pid));
  console.log('Training log ready on port '+port);
  updater.start();
});
