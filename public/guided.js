'use strict';

function targetFor(exercise) {
  const targets=draft.target?.exercises || [];
  if(Number.isInteger(exercise.targetIndex))return targets[exercise.targetIndex];
  return targets.find(e=>e.name===exercise.name && e.unit===exercise.unit);
}
function nextIndex(exercise) {
  const used=new Set(exercise.sets.map(s=>s.index));
  let index=1;
  while(used.has(index))index++;
  return index;
}
function restPreset(text,index,count) {
  // A final warm-up rest does not prescribe the pauses between lighter warm-ups.
  if(text?.includes('末组后') && index<count)return 60;
  const m=String(text||'').match(/(\d+(?:\.\d+)?)\s*(?:[-–—~～至]\s*(\d+(?:\.\d+)?))?\s*(分钟|分|秒|MIN)/i);
  if(!m)return 90;
  return Math.min(3600,Math.round((+m[1]+Number(m[2]??m[1]))/2*(m[3]==='秒'?1:60)));
}
function numericPreset(text,previous,fallback,max) {
  const m=String(text??'').trim().match(/^(\d+(?:\.\d+)?)(?:\s*[-–—~～至]\s*(\d+(?:\.\d+)?))?$/);
  const last=previous!=='' && previous!=null?Number(previous):NaN;
  if(!m)return Number.isFinite(last)&&last>=0&&last<=max?String(last):fallback;
  const low=Number(m[1]),high=Number(m[2]??m[1]);
  if(low>max||high<low)return fallback;
  return String(last>=low && last<=Math.min(high,max)?last:low);
}
const canonicalName=name=>name==='辅助引体向上'?'辅助引体':name;
function previousExercise(exercise) {
  for(const session of allSessions()){
    if(session.date>draft.date || session.id===draft.id)continue;
    const found=session.exercises.find(e=>canonicalName(e.name)===canonicalName(exercise.name) && e.unit===exercise.unit && countUnit(e)===countUnit(exercise) &&
      (!exercise.machine || exercise.machine===e.machine) && e.sets.length);
    if(found)return found;
  }
}
function setPreset(exercise,index) {
  const target=targetFor(exercise);
  const line=target?.targets[index-1];
  const prior=exercise.sets.filter(s=>s.index<index).at(-1);
  const past=previousExercise(exercise);
  const old=past?.sets.find(s=>s.index===index)??past?.sets.at(-1);
  const load=numericPreset(line?.load,prior?.load??old?.load,'',2000);
  const reps=numericPreset(line?.reps,prior?.reps??old?.reps,'10',1000);
  const rest=restPreset(target?.rest,index,target?.targets.length??0);
  // Carry a rest adjustment across sets with the same planned rest.
  const priorRest=prior?.restSeconds;
  const sameRest=prior && rest===restPreset(target?.rest,prior.index,target?.targets.length??0);
  const restSeconds=sameRest && priorRest!=null && priorRest!==''?priorRest:rest;
  return {index,load,reps:String(Math.round(Number(reps))),rir:'',restSeconds:String(restSeconds)};
}
function presetText(e,s) {
  if(countUnit(e)==='轮' && e.name.includes('每侧') && s.load==='')return '每侧 '+(s.reps===''?'待填':s.reps)+' 轮';
  const weight=s.load!==''?s.load+' '+e.unit:blankLoad(e);
  return weight+' × '+(s.reps===''?'待填':s.reps)+' '+countUnit(e);
}
function openExercise(index) {
  if(!draft.exercises[index])return;
  draft.activeExercise=Number(index);
  draft.expandedSet=draft.exercises[index].sets.at(-1)?.index??0;
  persistDraft();move('record',String(index));
}
function openRecordOverview() {
  delete draft.activeExercise;delete draft.expandedSet;
  persistDraft();move('record');
}
function resumeGuided() {
  draft=readDraft();if(!draft)return;
  // Old drafts contained a blank row for every planned set, including partial hand entries.
  for(const e of draft.exercises)e.sets=e.sets.filter(s=>[s.load,s.reps,s.rir].some(x=>x!=='' && x!=null));
  if(!draft.rev && draft.continueOnReturn!==false && draft.date<today()){
    draft.date=today();
    delete draft.restTimer;
  }
  const active=draft.exercises[draft.activeExercise],target=active&&targetFor(active);
  if(!draft.rev && target && nextIndex(active)>target.targets.length){
    const unfinished=draft.exercises.findIndex(e=>!e.sets.length || nextIndex(e)<=(targetFor(e)?.targets.length||0));
    if(unfinished>=0)draft.activeExercise=unfinished;
    else delete draft.activeExercise;
  }
  persistDraft();
  move('record',draft.activeExercise!=null && draft.exercises[draft.activeExercise]?String(draft.activeExercise):'');
}
function startRecord(id,day=today(),index=null) {
  const previous=readDraft();
  if(previous?.planId===id && !previous.rev && (previous.date===day || (day===today() && previous.continueOnReturn!==false))){
    if($('dialog').open)$('dialog').close();
    resumeGuided();if(index!==null)openExercise(index);return;
  }
  if(!draftAvailable())return;
  const template=(S.planTemplates||S.plans).find(p=>p.id===id);if(!template)return;
  const p=planForDate(template,S.sessions,day);
  const slot=S.schedule.find(s=>s.id===day && s.planId===id && !s.done);
  draft={id:uuid(),planId:id,name:p.name,date:day,continueOnReturn:day===today(),...(slot?{scheduleKey:slot.sourceId}:{}),rev:0,target:clone(p),note:'',feedback:{},
    exercises:p.exercises.map((e,targetIndex)=>({targetIndex,name:e.name,unit:e.unit,...(e.countUnit?{countUnit:e.countUnit}:{}),machine:'',sets:[]}))};
  delete draft.target.alternate;
  if(['legs','legs-b','shared119-legs','shared119-legs-b'].includes(id))draft.feedback.hip='';
  const choice=nextChoice();
  if(day===today() && choice?.planId===id)draft.choiceToken=choice.token;
  if($('dialog').open)$('dialog').close();
  if(draft.exercises.length)openExercise(index??0);else openRecordOverview();
}
function cardioSummary(c,label='计划有氧'){
  return c?'<div class="note cardio-note">'+exerciseMark(c.name)+'<span><strong>'+label+'</strong>　'+esc(cardioText(c))+'</span></div>':'';
}
function cardioTarget(d){
  const c=d.target?.cardio;
  if(!c)return null;
  const {alternative,...primary}=c;
  return alternative&&(d.cardio?d.cardio.name===alternative.name:d.useAlternative)?alternative:primary;
}
function cardioRecord(d){
  const target=cardioTarget(d),c=d.cardio,plan=d.target?.cardio;
  if(!target && !c)return '';
  const choices=plan?.alternative?'<div class="cardio-picks">'+[plan,plan.alternative].map((option,i)=>btn('selectCardio',esc(option.name),option.name===target.name?'btn':'ghost',String(i))).join('')+'</div>':'';
  return '<section id="cardio-record" class="card section"><h2>有氧记录</h2>'+choices+cardioSummary(target)+
    (c?'<h3 class="space">已选 · '+esc(c.name)+'</h3><div class="fields">'+cardioMachineFields(c,'实际')+
      field('有氧备注（可选）',input('cardio.details',c.details,'text','maxlength="300" placeholder="如：中段能连续说话"'),true)+'</div>'+btn('clearCardio','移除本次有氧记录','tiny'):
      btn('logCardio','完成'+esc(target.name)+' · 记录 '+esc(target.minutes)+' MIN','btn'))+'</section>';
}
function logCardio(){
  const c=cardioWithIncline(cardioTarget(draft));
  draft.cardio={...c,details:''};
  delete draft.cardio.avgHr;
  persistDraft();render();
}
function selectCardio(index){
  const useAlternative=index==='1',plan=draft.target.cardio;
  const current=cardioTarget(draft),next=useAlternative?plan.alternative:plan;
  if(current.name===next.name)return;
  if(draft.cardio&&!confirm('切换项目会清除本次已填的有氧参数，继续吗？'))return;
  delete draft.cardio;draft.useAlternative=useAlternative;persistDraft();render();
}
function overviewRecords() {
  const d=draft,f=d.feedback;
  return heading('训练总览',d.name,btn('nav','返回首页','ghost','home'))+
    (d.planId==='rest'?'':'<section class="card"><div class="headrow"><h2>本次动作</h2><small>'+d.exercises.reduce((n,e)=>n+e.sets.length,0)+' 组已记录</small></div>'+
    d.exercises.map((e,i)=>{
      const t=targetFor(e);
      return '<button type="button" class="listrow historyrow" data-act="workExercise" data-id="'+i+'">'+exerciseMark(e.name)+exerciseListCopy(e,t)+'<span class="tag">'+e.sets.length+(t?' / '+t.targets.length:'')+' 组</span><span>›</span></button>';
    }).join('')+btn('openLibrary','＋ 追加动作','tiny')+'</section>')+cardioRecord(d)+
    '<section class="card section"><h2>训练反馈</h2><div class="fields">'+
    field('训练日期',input('date',d.date,'date','required'))+field('时长（分钟）',input('feedback.minutes',f.minutes,'number','min="1" max="1440"'))+
    (f.weight?field('原训练记录体重（kg）',input('feedback.weight',f.weight,'number','step="any" min="1" max="500"')):'')+
    field('当天状态',input('feedback.condition',f.condition,'text','maxlength="500"'))+
    bodyAreas(d).map(k=>field(feedbackLabels[k],input('feedback.'+k,f[k],'text','maxlength="500" placeholder="选填，留空表示未记录"'))).join('')+
    (f.hip!=null?field('次晨髋部感受（选填）',input('feedback.hipNext',f.hipNext,'text','maxlength="500" placeholder="次日可在训练历史中补记"')):'')+
    field('训练备注',area('note',d.note),true)+'</div><div class="actions">'+btn('saveSession','结束并保存训练','btn')+(d.rev?'':btn('pauseWorkout','暂停，稍后继续','ghost'))+btn('discard','丢弃本机草稿','tiny danger')+'</div></section>';
}
function setCard(e,s,position) {
  const base='exercises.'+detail+'.sets.'+position+'.';
  if(s.index!==draft.expandedSet){
    return '<button type="button" class="listrow historyrow" data-act="expandSet" data-id="'+s.index+'"><b>第 '+s.index+' 组</b><span class="grow">'+esc(presetText(e,s))+'<small class="set-recovery">'+esc(setRecoveryText(s))+'</small></span><small>修改 ›</small></button>';
  }
  return '<article class="set-sheet"><div class="headrow"><h3>第 '+s.index+' 组记录</h3>'+btn('removeLoggedSet','删除这组','tiny danger',String(s.index))+'</div><div class="fields">'+
    (usesBand(e)&&!s.load?'':field('实际重量（'+esc(e.unit)+'）',input(base+'load',s.load,'number','step="any" min="0" max="2000" placeholder="'+(e.unit==='自重'?'自重':'首次填写')+'"')))+
    field(countUnit(e)==='次'?'实际次数':'实际'+countLabel(e)+'（'+countUnit(e)+'）',input(base+'reps',s.reps,'number','step="1" min="0" max="1000" required'))+
    field('组后休息（MIN）',input(base+'restSeconds',restMinutes(s.restSeconds),'number','data-rest-minutes inputmode="decimal" step="any" min="0" max="60" placeholder="未记录"'))+
    field('余力（次）',input(base+'rir',s.rir,'number','min="0" max="20" step="any" placeholder="未评估"'))+'</div></article>';
}
const restHost=typeof window.TrainingHost?.setRestReminder==='function'?window.TrainingHost:null;
let restKey='',restEnd=0,webRestTimeout;
function syncRestReminder(d) {
  const t=d?.restTimer,e=d?.exercises?.[t?.exercise];
  const seconds=Number(e?.sets.find(s=>s.index===t?.index)?.restSeconds);
  const end=Number(t?.start)+seconds*1000;
  const valid=t && !d.rev && d.date===today() && seconds>0 && seconds<=3600 && Number.isFinite(end);
  const key=valid?[d.id,t.exercise,t.index,t.start,end].join('/'):'';
  if(key===restKey)return;
  const now=Date.now(),wasPending=restEnd>now;
  clearTimeout(webRestTimeout);
  restKey=key;restEnd=key?end:0;
  if(!key || end<=now){
    if(!key || wasPending)restHost?.cancelRestReminder();
    return;
  }
  if(restHost)restHost.setRestReminder(end,e.name,t.index);
  else webRestTimeout=setTimeout(()=>{
    if(restKey===key && Date.now()-end<120000)toast('休息时间到了 · '+e.name+' 第 '+t.index+' 组');
  },end-now);
}
function restControls(){
  const state=restHost.restStatus();
  const labels={off:'需允许通知',channel:'需开启横幅',approx:'可开启准时提醒',ready:'通知已开启'};
  return '<summary>组间提醒 <span>'+labels[state]+'</span></summary>'+
    '<p class="sub">'+({off:'允许通知后，切到其他应用也能收到休息结束提醒。',channel:'请将组间休息提醒设为响铃，并允许横幅或悬浮通知。',
      approx:'允许「闹钟和提醒」可减少后台延迟。',ready:'切到其他应用也能收到提醒。若没看到横幅，请检查系统的悬浮通知和勿扰设置。'})[state]+'</p>'+
    '<div class="actions">'+(state==='approx'?btn('restExact','开启准时提醒','ghost'):'')+
    btn('restPermissions',state==='off'?'允许通知':'通知设置','tiny')+
    (state==='off'||state==='channel'?'':btn('testRest','测试提醒 · 8 秒','tiny'))+'</div>';
}
window.trainingRestResume=()=>{
  if(!restHost || !S)return;
  const panel=$('restControls');
  if(panel)panel.innerHTML=restControls();
  if(!restHost.consumeRestOpen() || page==='record' || page==='editor' || $('dialog').open)return;
  const saved=readDraft();
  if(saved && !saved.rev && saved.date===today())resumeGuided();
};
function initRestReminder(){
  const saved=readDraft();
  if(saved?.restTimer)syncRestReminder(saved);
  window.trainingRestResume();
}
function timeRemaining() {
  const timer=draft?.restTimer;
  if(!timer || String(timer.exercise)!==detail || page!=='record')return '';
  const s=draft.exercises[timer.exercise]?.sets.find(s=>s.index===timer.index);
  if(!Number(s?.restSeconds))return '';
  const left=Math.max(0,Math.ceil((timer.start+Number(s.restSeconds)*1000-Date.now())/1000));
  return left?'休息倒计时　'+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'):'休息时间到了';
}
setInterval(()=>{const timer=$('restClock');if(timer)timer.textContent=timeRemaining()},500);
function recordView() {
  if(detail==='' || !draft.exercises[detail])return overviewRecords();
  const e=draft.exercises[detail],target=targetFor(e),index=nextIndex(e),count=target?.targets.length??0;
  const preset=setPreset(e,index);
  const plannedDone=count>0 && index>count;
  const remaining=draft.exercises.map((other,i)=>({other,i})).filter(({other,i})=>i!==Number(detail) && (!other.sets.length || nextIndex(other)<=(targetFor(other)?.targets.length??0)));
  const next=(remaining.find(item=>item.i>Number(detail))??remaining[0])?.i??-1;
  const advance=next<0?(draft.target?.cardio?btn('openCardio','下一项 · '+esc(cardioTarget(draft).name),'btn'):btn('saveSession','结束并保存训练','btn')):btn('workExercise','下一个动作 · '+esc(draft.exercises[next].name),'btn',String(next));
  const complete=index<=60?btn('completeSet',plannedDone?'＋ 完成额外第 '+index+' 组':'✓ 完成第 '+index+' 组',plannedDone?'ghost':'btn',detail+'/'+index):'';
  const sorted=e.sets.map((s,i)=>({s,i})).sort((a,b)=>b.s.index-a.s.index);
  return heading(draft.name+(e.name.includes('热身')?' · 热身组':target?' · 正式组':''),e.name.replace(/^热身 · /,''),btn('recordOverview','计划总览','ghost'))+
    '<section class="card current-set"><div class="headrow"><h2 class="exercise-heading">'+exerciseMark(e.name)+(plannedDone?'计划组已完成':'第 '+index+' 组')+'</h2><span class="tag">已记 '+e.sets.length+(count?' / '+count:'')+' 组</span></div>'+
    (!plannedDone?'<p class="set-target">'+esc(presetText(e,preset))+'</p><p class="sub">组后休息 '+restMinutes(preset.restSeconds)+' MIN</p>':'')+
    (target?.note?'<p class="sub">'+esc(target.note)+'</p>':'')+
    '<div class="actions">'+(plannedDone?advance+complete:complete)+'</div><p id="restClock" class="rest-clock">'+timeRemaining()+'</p>'+
    (restHost && !draft.rev && draft.date===today()?'<details id="restControls">'+restControls()+'</details>':'')+'</section>'+
    '<section class="card section"><div class="headrow"><h2>已完成的组</h2><small>修改会自动存入草稿</small></div>'+
    (sorted.map(({s,i})=>setCard(e,s,i)).join('')||'<p class="empty">做完一组后点上方按钮，该组的记录会在这里展开。</p>')+'</section>'+
    '<div class="actions">'+(!plannedDone && next>=0?btn('workExercise','切换到下一动作','ghost',String(next)):'')+btn('recordOverview','训练汇总','ghost')+(draft.rev?'':btn('pauseWorkout','暂停，稍后继续','ghost'))+'</div>'+
    '<details class="card section"><summary>器械标识'+(e.machine?' · '+esc(e.machine):'（可选）')+'</summary>'+field('器械名称',input('exercises.'+detail+'.machine',e.machine,'text','maxlength="100"'))+'</details>';
}
let lastCompletion=0;
Object.assign(actions,{
  logCardio,selectCardio,
  clearCardio:()=>{delete draft.cardio;persistDraft();render()},
  resume:resumeGuided,
  restPermissions:()=>restHost.restSettings(false),
  restExact:()=>restHost.restSettings(true),
  testRest:()=>toast(restHost.testRestReminder()?'现在切到其他应用，8 秒后查看顶部提醒':'已有倒计时，请在休息结束后测试'),
  pauseWorkout:()=>{if($('dialog').open)$('dialog').close();delete draft.restTimer;persistDraft();move('home');toast('进度已保存在本设备，可从总览继续训练')},
  homeExercise:id=>{const h=homeWorkout();if(h.saved){resumeGuided();openExercise(Number(id));return}if(h.p)startRecord(h.p.id,today(),Number(id))},
  workExercise:openExercise,
  recordOverview:openRecordOverview,
  openCardio:()=>{openRecordOverview();$('cardio-record')?.scrollIntoView({block:'start'})},
  completeSet:id=>{
    const [ex,group]=id.split('/').map(Number);
    const e=draft.exercises[ex];
    if(!e || String(ex)!==detail || nextIndex(e)!==group || group>60 || !validInputs())return;
    const now=Date.now();
    if(now-lastCompletion<400)return;
    lastCompletion=now;
    e.sets.push(setPreset(e,group));
    draft.expandedSet=group;draft.restTimer={exercise:ex,index:group,start:now};
    persistDraft();render();
    $('view').querySelector('.set-sheet')?.scrollIntoView({block:'nearest'});
  },
  expandSet:id=>{draft.expandedSet=Number(id);persistDraft();render()},
  removeLoggedSet:id=>{
    const e=draft.exercises[detail],index=Number(id);
    e.sets=e.sets.filter(s=>s.index!==index);
    if(String(draft.restTimer?.exercise)===detail && draft.restTimer.index===index)delete draft.restTimer;
    draft.expandedSet=e.sets.at(-1)?.index??0;persistDraft();render();
  }
});

