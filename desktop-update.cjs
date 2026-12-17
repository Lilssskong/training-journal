'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn,execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const base='https://github.com/Lilssskong/training-journal/releases/';
const key=crypto.createPublicKey({type:'spki',format:'der',key:Buffer.from('MCowBQYDK2VwAyEA1dyseh9gplPbzOq/Ra+3b41BdUxWzNMPC4jQ0F1Xi6Q=','base64')});
// Explicitly exclude seed.js, presets.json, data, reports, the runtime and signing files.
const files=['server.js','desktop-update.cjs','package.json','package-lock.json','tools/check.cjs',
  ...'app.js assessment.js calendar.js catalog.js desktop.js forms.js guided.js icon.png index.html mobile.js planner.js report.js style.css'.split(' ').map(x=>'public/'+x),
  ...'AndroidManifest.xml JournalActivity.java JournalUpdates.java RestReminder.java UpdateFileProvider.java UpdateJob.java build.ps1 ic_rest.xml scanner.js release/android-update.json release/training-journal.apk'.split(' ').map(x=>'android/'+x)];
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=p=>fs.readFileSync(p);
const json=p=>JSON.parse(read(p).toString('utf8').replace(/^\uFEFF/,''));
function write(p,b){
  fs.mkdirSync(path.dirname(p),{recursive:true});
  const temp=p+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(temp,b,{flag:'wx'});fs.renameSync(temp,p);
}
function version(s){
  assert(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(s));
  return s.split('.').reduce((n,x)=>n*10000+Number(x),0);
}
function verify(raw){
  const envelope=JSON.parse(raw),data=Buffer.from(envelope.body,'base64');
  assert(crypto.verify(null,data,key,Buffer.from(envelope.signature,'base64')),'Invalid desktop signature');
  const m=JSON.parse(data);
  assert.equal(m.app,'training-journal-win-v1');
  version(m.version);assert(m.tag==='v'+m.version.replace(/\.0$/,''));
  assert(Number.isSafeInteger(m.size)&&m.size>0&&m.size<=16000000);
  assert(/^[0-9a-f]{64}$/.test(m.sha256));return m;
}
function unpack(meta,raw){
  assert.equal(raw.length,meta.size);assert.equal(hash(raw),meta.sha256);
  const {content,previous}=JSON.parse(raw);
  assert.deepEqual(Object.keys(content).sort(),files.slice().sort());
  const data=Object.fromEntries(files.map(f=>[f,Buffer.from(content[f],'base64')]));
  assert.equal(JSON.parse(data['package.json']).version,meta.version);
  const apk=JSON.parse(data['android/release/android-update.json']);
  assert.equal(hash(data['android/release/training-journal.apk']),apk.sha256);
  return {data,previous};
}
function download(url,dest,max){
  // Windows PowerShell uses the user's system proxy. Only fixed HTTPS release URLs are requested.
  const script=[
    "$ErrorActionPreference='Stop'",
    '[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12',
    '$r=[Net.HttpWebRequest]::Create($env:TJ_URL)',
    "$r.UserAgent='TrainingJournal-Updater'",
    '$r.Timeout=45000','$r.ReadWriteTimeout=45000','$r.MaximumAutomaticRedirections=6',
    '$res=$r.GetResponse()', "if($res.ResponseUri.Scheme -ne 'https'){throw 'HTTPS required'}",
    '$inputStream=$res.GetResponseStream()','$out=[IO.File]::Create($env:TJ_DEST)',
    'try{$buf=New-Object byte[] 65536;while(($n=$inputStream.Read($buf,0,$buf.Length)) -gt 0){if(($out.Length+$n) -gt [int]$env:TJ_LIMIT){throw "too large"};$out.Write($buf,0,$n)}}finally{$out.Dispose();$res.Close()}'
  ].join(';');
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,timeout:120000,stdio:'pipe',env:{...process.env,TJ_URL:url,TJ_DEST:dest,TJ_LIMIT:String(max)}});
  return read(dest);
}
function createController(dir,port){
  const root=__dirname;
  const enabled=process.platform==='win32' && process.execPath.toLowerCase()===path.join(root,'runtime','TrainingJournal.exe').toLowerCase()
    && path.resolve(dir)===path.join(root,'data') && process.env.TRAIN_DISABLE_UPDATES!=='1';
  const current=require('./package.json').version;
  let lastWrite=0,lastCheck=0;
  const status=()=>{
    let s={phase:'idle'};
    if(enabled)try{s=json(path.join(root,'.desktop-update','status.json'))}catch{}
    return {...s,enabled,version:current};
  };
  function check(){
    if(!enabled||Date.now()-lastCheck<30000)return;
    lastCheck=Date.now();
    const child=spawn(process.execPath,[__filename,'--check',String(process.pid)],{
      cwd:root,windowsHide:true,detached:true,stdio:'ignore',env:{...process.env,TRAIN_PORT:String(port)}});
    child.on('error',()=>console.warn('无法启动自动更新检查'));child.unref();
  }
  return {check,status,activity(){lastWrite=Date.now()},
    health:()=>({desktopVersion:current,servicePid:process.pid,idleMs:Date.now()-lastWrite}),
    start(){
      if(!enabled)return;
      setTimeout(check,60000).unref();
      setInterval(check,6*60*60*1000).unref();
    }};
}

const pause=ms=>new Promise(r=>setTimeout(r,ms));
function alive(pid){if(!Number.isInteger(pid)||pid<1)return false;try{process.kill(pid,0);return true}catch{return false}}
async function update(root,offline,owner){
  const at=f=>path.join(root,f),cache=at('.desktop-update'),local=f=>path.join(cache,f);
  const port=Number(process.env.TRAIN_PORT||8765);
  assert(Number.isInteger(port)&&port>0&&port<65536);
  assert.equal(json(at('package.json')).name,'personal-training-log');
  assert(fs.existsSync(at('data/training.sqlite'))&&fs.statSync(at('data/training.sqlite')).size>0,'请选择已有安装目录');
  assert(fs.existsSync(at('runtime/TrainingJournal.exe')));
  assert.equal(process.execPath.toLowerCase(),at('runtime/TrainingJournal.exe').toLowerCase());
  const status=(phase,extra={})=>write(local('status.json'),JSON.stringify({phase,time:Date.now(),...extra}));
  fs.mkdirSync(cache,{recursive:true});
  const lock=local('lock');
  if(fs.existsSync(lock)){
    if(alive(Number(read(lock))))return;
    fs.unlinkSync(lock);
  }
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'});
  const options={cwd:root,windowsHide:true,timeout:60000,stdio:'pipe',env:{...process.env,TRAIN_PORT:String(port),TMP:cache,TEMP:cache}};
  function control(action){
    // The restarted server must not keep the launcher's output pipes open.
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',at('start.ps1'),action],{...options,stdio:'ignore'});
  }
  const health=async()=>{
    try{
      const r=await fetch('http://127.0.0.1:'+port+'/api/health',{signal:AbortSignal.timeout(2500)});
      if(!r.ok)return null;
      return await r.json();
    }catch{return null}
  };
  let failure='rejected';
  try{
    const installed=json(at('package.json')).version;
    const get=(name,url,limit)=>{
      if(offline)return read(path.join(offline,name));
      failure='offline';
      const bytes=download(base+url+'/'+name,local(name),limit);
      failure='rejected';return bytes;
    };
    status('checking');
    const meta=verify(get('desktop-update.json','latest/download',8192));
    if(version(meta.version)<=version(installed)){
      status('current');console.log('已是当前版本或更高版本。');return;
    }
    status('downloading',{target:meta.version});
    const raw=get('desktop-files.json','download/'+meta.tag,meta.size);
    const {data,previous}=unpack(meta,raw);
    failure='conflict';
    const compatible=()=>{
      assert.equal(json(at('package.json')).version,installed);
      assert.deepEqual(JSON.parse(data['package.json']).dependencies,json(at('package.json')).dependencies,
        '依赖发生变化，需要单独升级运行环境');
      assert(JSON.parse(data['android/release/android-update.json']).versionCode>=json(at('android/release/android-update.json')).versionCode,
        '不能降低安卓客户端版本');
      assert.equal(hash(read(at('start.ps1'))),previous.launcher,'启动器有本地改动');
      for(const f of files){
        if(!fs.existsSync(at(f)))continue;
        assert.equal(fs.realpathSync(at(f)).toLowerCase(),at(f).toLowerCase());
        const actual=hash(read(at(f)));
        assert(actual===hash(data[f])||previous.files[f]?.includes(actual),'程序有本地修改，已跳过更新 '+f);
      }
    };
    compatible();
    failure='failed';
    const tmp=fs.mkdtempSync(local('stage-'));
    for(const f of files)write(path.join(tmp,f),data[f]);
    execFileSync(process.execPath,['--check',path.join(tmp,'server.js')],options);
    execFileSync(process.execPath,['--check',path.join(tmp,'desktop-update.cjs')],options);
    let state=await health();
    if(owner){
      for(let i=0;state && state.idleMs<120000 && i<60;i++){
        status('waiting',{target:meta.version});await pause(15000);state=await health();
      }
      if(!state || state.servicePid!==owner || state.idleMs<120000){status('idle');return}
    }
    if(state)assert.equal(state.app,'training-log');
    compatible();
    const original=files.filter(f=>fs.existsSync(at(f)));
    const bak=fs.mkdtempSync(local('backup-'+installed+'-'));
    for(const f of original)write(path.join(bak,f),read(at(f)));
    write(path.join(bak,'original.json'),JSON.stringify(original));
    status('installing',{target:meta.version});
    if(state)control('-Stop'); // The launcher verifies PID, executable path and port.
    let started=false;
    try{
      for(const f of files)write(at(f),data[f]);
      execFileSync(process.execPath,[at('tools/check.cjs')],options);
      control('-NoBrowser');started=true;
      const next=await health();
      assert(next?.ok && next.desktopVersion===meta.version,'新版启动检查失败');
    }catch(err){
      if(started || (await health())?.desktopVersion===meta.version)control('-Stop');
      for(const f of files){
        if(original.includes(f))write(at(f),read(path.join(bak,f)));
        else if(fs.existsSync(at(f)) && hash(read(at(f)))===hash(data[f]))fs.unlinkSync(at(f));
      }
      if(state)control('-NoBrowser');
      throw err;
    }
    status('installed',{from:installed});
    console.log('已升级到 '+meta.version);
  }catch(err){
    status(failure);
    fs.appendFileSync(local('update.log'),new Date().toISOString()+' '+failure+' '+String(err.message).split('\n')[0].slice(0,210)+'\n');
    throw err;
  }finally{fs.unlinkSync(lock)}
}
module.exports={createController,verify,unpack,files,hash,download,version};
if(require.main===module){
  const mode=process.argv[2];
  assert(['--check','--bootstrap'].includes(mode));
  if(mode==='--check')assert(Number.isSafeInteger(Number(process.argv[3])) && Number(process.argv[3])>0);
  update(fs.realpathSync(process.cwd()),mode==='--bootstrap'?__dirname:null,mode==='--check'?Number(process.argv[3]):0)
    .catch(e=>{console.error('升级未完成。'+e.message.split('\n')[0]);process.exitCode=1});
}
