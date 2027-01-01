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
function staticPreset(exercise,index) {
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
  draft.expandedSet=0;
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
  draft.expandedSet=0;
  const active=draft.exercises[draft.activeExercise],target=active&&targetFor(active);
  if(!draft.rev && target && finishedExercise(active) && !active.manualIndex && !suggestion(active)?.hard){
    const unfinished=draft.exercises.findIndex(e=>!finishedExercise(e));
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
  const p=planForDate(template,S.sessions,day,S.weights);
  const slot=S.schedule.find(s=>s.id===day && s.planId===id && !s.done);
  draft={id:uuid(),planId:id,name:p.name,date:day,continueOnReturn:day===today(),...(slot?{scheduleKey:slot.sourceId}:{}),rev:0,target:clone(p),note:'',feedback:{},
    exercises:p.exercises.map((e,targetIndex)=>({targetIndex,name:e.name,unit:e.unit,...(e.countUnit?{countUnit:e.countUnit}:{}),machine:e.machine||'',...(e.adaptive==='chin'?{grip:'反手'}:{}),sets:[]}))};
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
      return '<button type="button" class="listrow historyrow" data-act="workExercise" data-id="'+i+'">'+exerciseMark(e.name)+exerciseListCopy(e,t)+'<span class="tag">'+e.sets.length+(t?' / '+(t.adaptive?(t.targets.length-1)+'＋1':t.targets.length):'')+' 组</span><span>›</span></button>';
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
  if(s.index!==draft.expandedSet){
    return '<button type="button" class="listrow historyrow" data-act="expandSet" data-id="'+s.index+'"><b>第 '+s.index+' 组</b><span class="grow">'+esc(presetText(e,s))+'<small class="set-recovery">'+esc(setRecoveryText(s))+'</small></span><small>修改 ›</small></button>';
  }
  return quickSheet(e,s,position);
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
function activeRule(e){
  return TrainingRules.mode(draft.target,targetFor(e));
}
function suggestion(e,index=nextIndex(e)){
  if(draft.rev)return null;
  if(!activeRule(e)){
    if(e.sets.some(s=>s.quality==='疼痛'||s.quality==='动作变形'))return {stop:true,hard:true,why:'已记录本组，请停止这个动作。'};
    return null;
  }
  return TrainingRules.next(draft.target,targetFor(e),e,index);
}
function finishedExercise(e){
  if(e.ended)return true;
  if(!e.sets.length)return false;
  const i=nextIndex(e),t=targetFor(e);
  return !t||i>t.targets.length||!!suggestion(e,i)?.stop;
}
function setPreset(e,index){
  const s=staticPreset(e,index),a=suggestion(e,index);
  if(!a||a.stop)return s;
  const last=e.sets.find(x=>x.index===index-1);
  s.load=e.keep===index&&last?last.load:a.load;
  s.reps=a.reps;
  if(e.keep===index&&last)s.reps=String(Math.max(1,Math.min(+a.reps,+last.reps-1)));
  if(e.keep==='ease/'+index){
    const adjusted=lighterLoad(e,a);
    if(adjusted!=null)s.load=String(adjusted);
  }
  if(e.keep==='less/'+index)s.reps=String(Math.max(1,+a.reps-1));
  s.restSeconds=String(a.rest);
  s.quality='正常';
  return s;
}
function quickField(base,key,label,value,max,step,attrs=''){
  const adjust=(sign,dir)=>'<button type="button" aria-label="'+esc(label+(dir>0?'增加':'减少')+step)+'" data-act="setStep" data-id="'+key+'/'+(dir*step)+'">'+sign+'</button>';
  return '<div class="q-field"><label for="q-'+key+'">'+esc(label)+'</label><div class="q-step">'+adjust('−',-1)+
    input(base+key,value,'number','id="q-'+key+'" min="0" max="'+max+'" step="'+(key==='reps'?'1':'any')+'" inputmode="'+(key==='reps'?'numeric':'decimal')+'" '+attrs)+adjust('＋',1)+'</div></div>';
}
// Only explicit edits live in the draft. A pending set is never part of the workout history.
function pendingEdits(e,index=nextIndex(e)){
  if(e.pending?.index!==index)e.pending={index};
  return e.pending;
}
function pendingSet(e,index){
  const s={quality:'正常',...setPreset(e,index),...pendingEdits(e,index)};
  const k=activeRule(e),r=TrainingRules.rir(s);
  if(k&&!draft.rev&&!s.manualRest&&(r!==null&&r<=1||s.quality==='明显减速')){
    s.restSeconds=String(k==='chin'||k==='speed'?240:300);
  }
  return s;
}
function highlightChoice(button,on){
  button.classList.toggle('on',on);
  button.setAttribute('aria-pressed',String(on));
}
function updatePending(e){
  const s=pendingSet(e,nextIndex(e)),r=TrainingRules.rir(s);
  for(const b of document.querySelectorAll('[data-act="liftRir"]'))highlightChoice(b,+b.dataset.id.split('/')[1]===r);
  for(const b of document.querySelectorAll('[data-act="liftQuality"]'))highlightChoice(b,TrainingRules.qualities[+b.dataset.id.split('/')[1]]===s.quality);
  if(!s.manualRest&&$('q-restSeconds'))$('q-restSeconds').value=restMinutes(s.restSeconds);
  if($('qualityAlert'))$('qualityAlert').hidden=!['疼痛','动作变形'].includes(s.quality);
}
function setFields(e,s,base){
  const k=activeRule(e);
  const chin=k==='chin',step=chin?10:k?5:1;
  const loads=usesBand(e)&&!s.load?'':quickField(base,'load',chin?'实际辅助（档）':'实际重量（'+e.unit+'）',s.load,2000,step,'placeholder="'+(e.unit==='自重'?'自重':'—')+'"');
  const pick=(action,v,id,active)=>'<button type="button" class="lift-pill'+(active?' on':'')+'" aria-pressed="'+!!active+'" data-act="'+action+'" data-id="'+s.index+'/'+id+'">'+v+'</button>';
  const rir=[0,1,2,3,4].map(v=>pick('liftRir',v+' 次',v,TrainingRules.rir(s)===v)).join('');
  const quality=TrainingRules.qualities.map((v,i)=>pick('liftQuality',v,i,(s.quality||'正常')===v)).join('');
  return '<div class="quick-grid">'+loads+
    quickField(base,'reps',countUnit(e)==='次'?'实际次数':'实际'+countLabel(e)+'（'+countUnit(e)+'）',s.reps,1000,1,'required')+
    quickField(base,'restSeconds','组后休息（MIN）',restMinutes(s.restSeconds),60,0.5,'data-rest-minutes placeholder="—"')+
    '<div class="q-field q-rir"><label for="q-rir">余力（次）</label>'+input(base+'rir',s.rir,'number','id="q-rir" min="0" max="20" step="any" inputmode="decimal" placeholder="未评估"')+'</div></div>'+
    '<div class="q-picks"><small>余力快选</small><div class="lift-picks">'+rir+'</div></div>'+
    '<div class="q-picks"><small>动作质量</small><div class="lift-picks">'+quality+'</div></div>';
}
function quickSheet(e,s,position){
  const base='exercises.'+detail+'.sets.'+position+'.';
  return '<article class="card set-sheet quick-sheet"><header><h2>修改第 '+s.index+' 组</h2>'+
    '<span id="restClock" class="rest-clock">'+timeRemaining()+'</span></header>'+setFields(e,s,base)+
    '<footer><span>'+(draft.rev?'修改后请保存训练':'已存草稿 · 可随时修改')+'</span>'+btn('removeLoggedSet','删除这组','tiny danger',String(s.index))+'</footer><div class="actions">'+btn('closeSetEdit','完成修改','btn')+'</div></article>';
}
function setStep(id){
  const [key,step]=id.split('/'),box=$('q-'+key);
  if(!box||!step)return;
  const value=Number(box.value)||0;
  box.value=String(Math.max(0,Math.min(+box.max,Number((value+Number(step)).toFixed(3)))));
  box.dispatchEvent(new Event('input',{bubbles:true}));
}
function showQuickSheet(){
  const sheet=$('view').querySelector('.set-workspace');
  if(sheet)sheet.scrollIntoView({block:'start',behavior:'instant'});
}
function lighterLoad(e,a){
  if(!(+a.load>0))return null;
  if(activeRule(e)==='chin')return +a.load<=1990?+a.load+10:null;
  return +a.load>=25?+a.load-5:null;
}
function nextAction(){
  const remaining=draft.exercises.map((other,i)=>({other,i})).filter(({other,i})=>i!==Number(detail)&&!finishedExercise(other));
  const i=(remaining.find(item=>item.i>Number(detail))??remaining[0])?.i??-1;
  return i<0?(draft.target?.cardio?btn('openCardio','下一项 · '+esc(cardioTarget(draft).name),'btn'):btn('recordOverview','查看训练汇总','btn')):btn('workExercise','下一个动作 · '+esc(draft.exercises[i].name),'btn',String(i));
}
function setPanel(e){
  const t=targetFor(e),index=nextIndex(e),count=t?.targets.length??0,a=suggestion(e,index);
  const preset=setPreset(e,index),done=count>0&&index>count,stop=a?.stop||done;
  const prior=e.sets.find(s=>s.index===index-1),keep=e.keep===index;
  const ease=e.keep==='ease/'+index,less=e.keep==='less/'+index;
  const skip=a?.stop&&!done;
  const waiting=skip&&!a.hard&&!e.ended&&index===count&&prior&&TrainingRules.rir(prior)===null&&+prior.reps>0&&(!e.grip||e.grip==='反手')&&!prior.quality?.includes('减速');
  const manual=e.manualIndex===index&&!a?.hard;
  const canLog=index<=60&&(!stop||manual);
  const complete=canLog?btn('completeSet','✓ '+(manual?'补记':'完成')+'第 '+index+' 组','btn',detail+'/'+index):'';
  let controls='',body='';
  if(!stop){
    body='<div class="target-line"><strong>'+esc(presetText(e,preset))+'</strong>'+(a?'<span>目标余力 '+a.goal+' 次</span>':'')+'</div>';
    if(a&&prior){
      const lighter=lighterLoad(e,a),assisted=activeRule(e)==='chin';
      controls=btn('liftAuto',keep||ease||less?'采用推荐':'✓ 已采用推荐','lift-pill'+(keep||ease||less?'':' on'));
      if(+a.reps>1)controls+=btn('liftLess','少做 1 次','lift-pill'+(less?' on':''));
      if(lighter!==null)controls+=btn('liftEase',assisted?'辅助 '+lighter+' 档':'降至 '+lighter+' kg','lift-pill'+(ease?' on':''));
      if(+prior.load!==+a.load&&Number(prior.load)>0&&TrainingRules.rir(prior)!==0&&prior.quality!=='明显减速')controls+=btn('liftKeep','维持 '+esc(prior.load)+' '+esc(e.unit),'lift-pill'+(keep?' on':''));
      controls+=btn('liftEnd','结束动作','lift-pill');
    }
  }
  if(stop&&!a?.hard&&index<=60)controls=e.ended?btn('liftContinue','撤销结束','tiny'):btn('liftManual',done?'＋ 补记额外一组':'补记实际完成的组','tiny');
  if(waiting)controls=btn('expandSet','补填第 '+prior.index+' 组余力','tiny',String(prior.index))+controls;
  if(manual)controls=btn('cancelExtra','取消补记','tiny');
  const s=canLog?pendingSet(e,index):null;
  const fields=s?'<div class="pending-fields">'+setFields(e,s,'exercises.'+detail+'.pending.')+
    '<p id="qualityAlert" class="lift-why danger" role="status"'+(['疼痛','动作变形'].includes(s.quality)?'':' hidden')+'>请停止这个动作，只记录实际完成的次数。</p></div>':'';
  const tips=[index===1&&t?.review,t?.note].filter(Boolean).map(x=>'<p>'+esc(x)+'</p>').join('');
  const heading=manual?'补记第 '+index+' 组':waiting?'补填余力后判断末组':stop?(done?'计划组已完成':e.ended?'动作已结束':'建议结束动作'):(a&&prior?'下一组建议 · ':'')+'第 '+index+' 组';
  return '<div class="headrow"><h2 class="exercise-heading">'+exerciseMark(e.name)+heading+'</h2><span class="tag">已记 '+e.sets.length+(count?' / '+count:'')+' 组</span></div>'+
    body+(a?'<div class="lift-why'+(a.hard?' danger':'')+'">'+esc(keep?'已手动维持重量，次数可按实际情况修改。':ease||less?'已调整下一组，原推荐为 '+a.load+' '+e.unit+' × '+a.reps+' 次。':a.why)+'</div>':'')+
    (controls?'<div class="lift-switch">'+controls+'</div>':'')+
    fields+'<div class="actions">'+(canLog?complete:nextAction())+'</div>'+
    (tips?'<details class="lift-note"><summary>训练提示与计划依据</summary>'+tips+'</details>':'');
}
function refreshSuggestion(e){
  for(const b of document.querySelectorAll('[data-act="liftRir"]')){
    const [i,v]=b.dataset.id.split('/').map(Number);
    highlightChoice(b,TrainingRules.rir(e.sets.find(x=>x.index===i))===v);
  }
  if(suggestion(e)?.hard&&String(draft.restTimer?.exercise)===detail)delete draft.restTimer;
  if(!activeRule(e)||draft.rev)return;
  const last=e.sets.find(s=>s.index===nextIndex(e)-1);
  if(last&&!last.manualRest){
    const k=activeRule(e),r=TrainingRules.rir(last);
    const normal=TrainingRules.next(draft.target,targetFor(e),{...e,ended:false},last.index);
    if(normal?.rest){
      let seconds=normal.rest;
      if(r!==null&&r<=1||last.quality==='明显减速')seconds=k==='chin'||k==='speed'?240:300;
      last.restSeconds=String(seconds);
      const restInput=document.querySelector('[data-bind="exercises.'+detail+'.sets.'+e.sets.indexOf(last)+'.restSeconds"]');
      if(restInput)restInput.value=restMinutes(seconds);
    }
  }
  const panel=$('liftPanel');
  if(panel)panel.innerHTML=setPanel(e);
  if($('restClock'))$('restClock').textContent=timeRemaining();
}
function pickLift(id,quality){
  const [i,v]=id.split('/').map(Number),e=draft.exercises[detail],s=e.sets.find(t=>t.index===i);
  if(!s){
    if(i!==nextIndex(e))return;
    const pending=pendingEdits(e,i);
    if(quality)pending.quality=TrainingRules.qualities[v];
    else{
      pending.rir=TrainingRules.rir(pending)===v?'':String(v);
      $('q-rir').value=pending.rir;
    }
    updatePending(e);persistDraft();return;
  }
  if(quality)s.quality=TrainingRules.qualities[v];
  else s.rir=TrainingRules.rir(s)===v?'':String(v);
  delete e.keep;refreshSuggestion(e);persistDraft();render();
}
function liftChange(action){
  const e=draft.exercises[detail],i=nextIndex(e);
  delete e.keep;
  if(['keep','auto','less','ease'].includes(action)&&e.pending){
    delete e.pending.load;delete e.pending.reps;
  }
  if(action==='keep')e.keep=i;
  if(action==='less'||action==='ease')e.keep=action+'/'+i;
  if(action==='end')e.ended=true;
  if(action==='resume')delete e.ended;
  if(action==='manual'&&validInputs()&&!suggestion(e)?.hard){
    e.manualIndex=i;
    e.pending={index:i,load:'',reps:''};
  }
  persistDraft();render();
  if(action==='manual')showQuickSheet();
}
Object.assign(actions,{
 closeSetEdit:()=>{if(validInputs()){draft.expandedSet=0;persistDraft();render();showQuickSheet()}},
 cancelExtra:()=>{const e=draft.exercises[detail];delete e.manualIndex;delete e.pending;persistDraft();render()},
 setStep,liftLess:()=>liftChange('less'),liftEase:()=>liftChange('ease'),
 liftRir:id=>pickLift(id,false),liftQuality:id=>pickLift(id,true),liftKeep:()=>liftChange('keep'),
 liftAuto:()=>liftChange('auto'),liftEnd:()=>liftChange('end'),liftContinue:()=>liftChange('resume'),liftManual:()=>liftChange('manual')
});
function recordView() {
  if(detail==='' || !draft.exercises[detail])return overviewRecords();
  const e=draft.exercises[detail],target=targetFor(e),plannedDone=finishedExercise(e);
  const sorted=e.sets.map((s,i)=>({s,i})).sort((a,b)=>b.s.index-a.s.index);
  const open=sorted.find(({s})=>s.index===draft.expandedSet);
  const saved=sorted.filter(row=>row!==open);
  const next=draft.exercises.findIndex((x,i)=>i>+detail&&!finishedExercise(x));
  return heading(draft.name+(e.name.includes('热身')?' · 热身组':target?' · 正式组':''),e.name.replace(/^热身 · /,''),btn('recordOverview','计划总览','ghost'))+
    '<div class="set-workspace editing">'+
    (open?setCard(e,open.s,open.i):
    '<section class="card current-set quick-sheet"><div class="headrow set-context"><small>'+esc(e.name.replace(/^热身 · /,''))+'</small><span id="restClock" class="rest-clock">'+timeRemaining()+'</span></div>'+
    '<div id="liftPanel">'+setPanel(e)+'</div>'+
    (restHost && !draft.rev && draft.date===today()?'<details id="restControls">'+restControls()+'</details>':'')+'</section>')+
    '</div>'+
    (saved.length?'<section class="card section"><div class="headrow"><h2>已完成组</h2><small>点开修改</small></div>'+
    saved.map(({s,i})=>setCard(e,s,i)).join('')+'</section>':'')+
    '<div class="actions">'+(!plannedDone && next>=0?btn('workExercise','切换到下一动作','ghost',String(next)):'')+btn('recordOverview','训练汇总','ghost')+(draft.rev?'':btn('pauseWorkout','暂停，稍后继续','ghost'))+'</div>'+
    (activeRule(e)==='chin'?'<div class="card section fields">'+field('实际握法',select('exercises.'+detail+'.grip',e.grip||'反手',['反手','正手','对握','混合'].map(x=>[x,x])))+'</div>':'')+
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
    if(!e || String(ex)!==detail || nextIndex(e)!==group || group>60 || draft.expandedSet || !validInputs())return;
    const now=Date.now();
    if(now-lastCompletion<400)return;
    lastCompletion=now;
    const advice=suggestion(e,group);
    if(advice?.hard||advice?.stop&&e.manualIndex!==group)return;
    const s=pendingSet(e,group);
    e.sets.push(s);
    delete e.pending;delete e.manualIndex;delete e.keep;
    draft.expandedSet=0;
    if(!draft.rev){
      if(['疼痛','动作变形'].includes(s.quality)||suggestion(e)?.hard)delete draft.restTimer;
      else draft.restTimer={exercise:ex,index:group,start:now};
    }
    persistDraft();render();
    showQuickSheet();
  },
  expandSet:id=>{draft.expandedSet=Number(id);persistDraft();render();showQuickSheet()},
  removeLoggedSet:id=>{
    const e=draft.exercises[detail],index=Number(id);
    delete e.ended;delete e.keep;e.sets=e.sets.filter(s=>s.index!==index);
    if(String(draft.restTimer?.exercise)===detail && draft.restTimer.index===index)delete draft.restTimer;
    draft.expandedSet=0;delete e.pending;delete e.manualIndex;persistDraft();render();
  }
});
