'use strict';
const isAndroidApp=typeof window.TrainingHost!=='undefined';
let pairingLink='';
let mobileOnline=false;
const awaitingNative=new Map();
const cacheSlot='training.android.snapshot.1',outboxSlot='training.android.outbox.1';
const queuedSessions=()=>JSON.parse(localStorage.getItem(outboxSlot)||'[]');
const weightOutbox='training.android.weights.1';
const queuedWeights=()=>JSON.parse(localStorage.getItem(weightOutbox)||'[]');
const choiceOutbox='training.android.next-choice.1';
const queuedChoice=()=>JSON.parse(localStorage.getItem(choiceOutbox)||'null');
const pendingCount=()=>queuedSessions().length+queuedWeights().length+(queuedChoice()?1:0);
async function syncChoice(state){
  const body=queuedChoice();
  if(!body)return state;
  if(state.nextChoice?.token!==body.value.token){
    try{
      const saved=await nativeRequest('save',body);
      state.nextChoice={...body.value,rev:saved.rev};
    }catch(e){
      if(e.status!==409)throw e;
      state=await nativeRequest('state');
      toast('另一台设备已更换下次方案，请核对总览');
    }
  }
  localStorage.setItem(cacheSlot,JSON.stringify(state));
  localStorage.removeItem(choiceOutbox);
  return state;
}
function unpackMeasurements(state){
  if(!state.waistOnly)return state;
  const {waistOnly,...rest}=state;
  return {...rest,weights:[...(rest.weights||[]),...waistOnly]};
}
function measurementValues(row){
  return {kg:row?.kg??null,waistCm:row?.waistCm??null};
}
// Reconcile a date field by field, including legacy queued entries with only kg.
function reconcileMeasurement(body,current){
  const value={id:body.value.id},rev=current?.rev||0;
  let conflict=false,changed=false;
  for(const key of ['kg','waistCm']){
    const remote=current?.[key]??null,local=body.value[key]??null;
    const edited=Object.hasOwn(body.value,key) && (!body.base || local!==body.base[key]);
    value[key]=edited?local:remote;
    if(value[key]!==remote){
      changed=true;
      if(rev!==body.rev && (!body.base || remote!==body.base[key]))conflict=true;
    }
  }
  if(value.kg==null && value.waistCm==null){
    Object.assign(value,measurementValues(body.value));conflict=true;
  }
  return {value,rev,conflict,changed};
}
function queueWeight(body){
  const others=queuedWeights().filter(b=>b.value.id!==body.value.id);
  localStorage.setItem(weightOutbox,JSON.stringify([...others,body]));
}
async function syncWeights(state){
  for(const body of queuedWeights()){
    const current=state.weights?.find(w=>w.id===body.value.id);
    const {value,rev,changed,conflict}=reconcileMeasurement(body,current);
    if(conflict)continue;
    if(changed){
      try{
        const saved=await nativeRequest('save',{kind:'weight',value,rev});
        state.weights=[...(state.weights||[]).filter(w=>w.id!==value.id),{...value,rev:saved.rev}];
      }catch(e){
        if(e.status!==409)throw e;
        state=await nativeRequest('state');
        continue;
      }
    }
    localStorage.setItem(cacheSlot,JSON.stringify(state));
    localStorage.setItem(weightOutbox,JSON.stringify(queuedWeights().filter(b=>b.value.id!==body.value.id)));
  }
  return state;
}
function nativeRequest(route,body){
  return new Promise((resolve,reject)=>{
    const id=uuid();awaitingNative.set(id,{resolve:route==='state'?data=>resolve(unpackMeasurements(data)):resolve,reject});
    try{TrainingHost.request(id,route,body?JSON.stringify(body):'')}catch(e){awaitingNative.delete(id);reject(e)}
  });
}
window.trainingResponse=(id,status,value)=>{
  const p=awaitingNative.get(id);if(!p)return;awaitingNative.delete(id);
  if(status>=200 && status<300)p.resolve(value);
  else p.reject(Object.assign(new Error(value.error||'无法连接电脑'),{status}));
};
function overlayQueued(state){
  const choice=queuedChoice();
  if(choice)state={...state,nextChoice:{...choice.value,rev:choice.rev}};
  const pending=queuedSessions(),ids=new Set(pending.map(b=>b.value.id));
  const weights=new Map((state.weights||[]).map(w=>[w.id,w]));
  for(const b of queuedWeights()){
    const current=weights.get(b.value.id);
    const {value,conflict,rev}=reconcileMeasurement(b,current);
    weights.set(value.id,{...value,rev,pending:true,conflict,serverRecord:measurementValues(current)});
  }
  return {...state,weights:[...weights.values()],local:false,sessions:[...state.sessions.filter(s=>!ids.has(s.id)),...pending.map(b=>({...b.value,rev:0,pending:true}))]};
}
async function mobileState(){
  try{
    let state=await nativeRequest('state');
    const pending=queuedSessions();
    for(const body of pending){
      await nativeRequest('save',body);
      state=await nativeRequest('state');
      localStorage.setItem(cacheSlot,JSON.stringify(state));
      localStorage.setItem(outboxSlot,JSON.stringify(queuedSessions().filter(b=>b.value.id!==body.value.id)));
    }
    state=await syncWeights(state);
    state=await syncChoice(state);
    localStorage.setItem(cacheSlot,JSON.stringify(state));mobileOnline=true;return overlayQueued(state);
  }catch(e){
    mobileOnline=false;
    const last=localStorage.getItem(cacheSlot);
    if(!last || e.status!==0)throw e;
    return overlayQueued(unpackMeasurements(JSON.parse(last)));
  }
}
let mobileSequence=Promise.resolve();
function mobileApi(route,body){
  const work=async()=>{
    if(route==='state')return mobileState();
    if(route==='save' && body.kind==='choice'){
      localStorage.setItem(choiceOutbox,JSON.stringify(body));
      return {queued:true};
    }
    if(route==='save' && body.kind==='weight'){queueWeight(body);return {queued:true}}
    if(route==='save' && body.kind==='session' && body.rev===0){
      // Persist before transmission so an interrupted response can be retried by ID.
      const entries=queuedSessions().filter(b=>b.value.id!==body.value.id);
      localStorage.setItem(outboxSlot,JSON.stringify([...entries,body]));
      return {queued:true};
    }
    if(route==='report'){await mobileState();if(!mobileOnline || pendingCount())throw Error('请连接电脑并完成同步后，再将报告保存到电脑。')}
    return nativeRequest(route,body);
  };
  const task=mobileSequence.then(work);mobileSequence=task.catch(()=>{});return task;
}
function renderAppUpdate(){
  const box=$('appUpdate');
  if(!isAndroidApp || typeof TrainingHost.readyUpdate!=='function')return;
  const name=TrainingHost.readyUpdate();
  const downloading=!name && TrainingHost.downloadingUpdate();
  const status=name || (downloading?'downloading':'');
  if(box.dataset.status===status)return;
  box.dataset.status=status;
  box.hidden=!name && !downloading;
  box.innerHTML=name?'<strong>训练手记 '+esc(name)+' 已下载</strong>'+btn('installUpdate','安装更新','tiny'):
    downloading?'正在从训练电脑下载更新…':'';
}
actions.installUpdate=()=>TrainingHost.installUpdate();
function installActions(){
  const deep=pairingLink?'intent://pair#Intent;scheme=trainingjournal;package=cn.training.journal;S.link='+encodeURIComponent(pairingLink)+';end':'';
  return '<div class="headrow"><h2>安卓训练手记</h2>'+btn('close','关闭','tiny')+'</div>'+
    '<p>先下载并安装 APK，再回到此页连接训练数据。</p><div class="actions"><a class="btn" href="/download/training-journal.apk" download>下载安卓安装包</a>'+
    (deep?'<a class="ghost" href="'+esc(deep)+'">打开 App 并配对</a>':'')+'</div>'+
    '<p class="sub">'+(deep?'也可以复制下方配对链接，在 App 内打开「扫码配对 → 手动粘贴链接」。':'用手机重新扫电脑端的配对二维码，即可在此处把配对链接交给 App。')+'</p>'+
    (deep?'<input class="result pair-text" readonly aria-label="配对链接" value="'+esc(pairingLink)+'">':'');
}
Object.assign(actions,{
 androidInstall:()=>dialog(installActions()),
 syncNow:async()=>{await getState();render();toast(!mobileOnline?'当前离线，记录已保存在手机':pendingCount()?'请在体重与腰围历史中核对待同步记录':'训练数据已同步')}
});
window.trainingPaired=async()=>{if(S){try{await getState();render();toast('已连接电脑')}catch(e){showError(e.message)}}else boot()};

