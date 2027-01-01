'use strict';
const units=['kg','磅','档','自重'];
function persistDraft(){
 try{localStorage.setItem('training.draft.v1',JSON.stringify(draft))}catch{showError('浏览器无法保存草稿，请在离开前提交本次记录。')}
 syncRestReminder(draft);
}
function clearWorkoutDraft(){
 localStorage.removeItem('training.draft.v1');draft=null;syncRestReminder(null);
}
function draftAvailable(){return !readDraft() || confirm('本设备已有未提交的草稿。要用这次记录替换它吗？')}
function editRecord(id){if(S.sessions.find(s=>s.id===id)?.pending){toast('这条记录正在等待同步，连上电脑后即可编辑。');return}if(!draftAvailable())return;draft=clone(S.sessions.find(s=>s.id===id));if(draft.cardio)draft.cardio=cardioWithIncline(draft.cardio);persistDraft();move('record')}
function targetInput(e){return e.targets.map(t=>(t.load||'—')+' × '+t.reps).join('\n')}
function openEditor(id,switchPhase=false){
 let p=id?clone(planBy(id)):{id:'p-'+uuid(),rev:0,name:'',focus:'',note:'',exercises:[{name:'',unit:'kg',rest:'',note:'',targets:[{load:'',reps:'8'}]}]};
 if(switchPhase){
   if(!p.alternate)return;
   const {alternate,rev,basedOn,basedOnRev,id:planId,...current}=p;
   p={...alternate,id:planId,rev,alternate:current};
 }
 p.cardio=cardioWithIncline(p.cardio)??{name:'',minutes:'',details:''};
 p.exercises.forEach(e=>e.lines=targetInput(e));editPlan=p;move('editor');
}
function cardioMachineFields(c,prefix,path='cardio'){
  const actual=prefix==='实际',elliptical=isElliptical(c);
  const numeric=(key,label,max,min=0,step='any',placeholder='选填')=>field(label,input(path+'.'+key,c[key]??'','number','min="'+min+'" max="'+max+'" step="'+step+'" inputmode="decimal" placeholder="'+placeholder+'"'));
  const duration=numeric('minutes',prefix+'总时长（MIN）',600,1,1,'含热身、放松');
  if(!elliptical)return duration+numeric('inclinePct',prefix+'坡度（%）',100)+numeric('speedKmh',prefix+'速度（KM/H）',100);
  return duration+numeric('warmupMin','热身（MIN）',600,0,1)+numeric('cooldownMin','放松（MIN）',600,0,1)+
    '<div class="field cardio-main" data-duration="'+path+'">'+esc(cardioPhase(c))+'</div>'+
    numeric('resistance',prefix+'阻力（档）',999,0,'any','按本机显示')+numeric('rpe',prefix+'体感 RPE（0–10）',10)+
    numeric('cadence','平均踏频',500)+field('踏频单位',select(path+'.cadenceUnit',c.cadenceUnit||'RPM',[['RPM','RPM · 转/分'],['SPM','SPM · 步/分']]))+
    (actual?numeric('avgHr','平均心率（次/分）',250,1,1):'');
}
function cardioEditor(c,path='cardio'){
  const alt=path!=='cardio';
  const buttons=alt?btn('removeAlternative','移除备选','tiny danger'):
    btn('editorElliptical','椭圆机','tiny')+btn('editorWalk','爬坡走','tiny')+btn('editorNoCardio','不安排有氧','tiny');
  return '<div class="wide field"><div class="headrow"><strong>'+(alt?'备选有氧':'有氧计划')+'</strong><div class="cardio-picks">'+buttons+'</div></div></div>'+
    field(alt?'备选项目':'有氧项目（可选）',input(path+'.name',c.name,'text','maxlength="90"'))+cardioMachineFields(c,'目标',path)+
    field('强度或体感备注','<textarea data-bind="'+path+'.details" maxlength="300">'+esc(c.details)+'</textarea>',true)+
    (alt?'':c.alternative?cardioEditor(c.alternative,path+'.alternative'):isElliptical(c)?btn('addAlternative','＋ 添加备选爬坡走','ghost'):'');
}
function chooseEditorCardio(name){
  const c=editPlan.cardio;
  if(c.name===name)return;
  const next={name,minutes:name?c.minutes||15:'',details:''};
  if(name==='椭圆机'){
    if(/爬坡|跑步机/.test(c.name))next.alternative=c;
    else if(c.alternative)next.alternative=c.alternative;
  }
  editPlan.cardio=name==='跑步机爬坡走'&&c.alternative?c.alternative:next;
  render();
}
Object.assign(actions,{
  editorElliptical:()=>chooseEditorCardio('椭圆机'),editorWalk:()=>chooseEditorCardio('跑步机爬坡走'),editorNoCardio:()=>chooseEditorCardio(''),
  addAlternative:()=>{editPlan.cardio.alternative={name:'跑步机爬坡走',minutes:editPlan.cardio.minutes||15,details:''};render()},
  removeAlternative:()=>{delete editPlan.cardio.alternative;render()}
});
function normalizeCardioSettings(c){
  if(!c)return;
  const ell=isElliptical(c);
  for(const key of ell?['speedKmh','inclinePct']:['warmupMin','cooldownMin','resistance','rpe','cadence','cadenceUnit','avgHr'])delete c[key];
  for(const [key,max] of Object.entries({inclinePct:100,speedKmh:100,resistance:999,rpe:10,cadence:500,avgHr:250,warmupMin:600,cooldownMin:600})){
    if(c[key]==null || c[key]===''){delete c[key];continue}
    const value=Number(c[key]);
    if(!Number.isFinite(value)||value<0||value>max)throw Error('请核对有氧参数。');
    c[key]=value;
  }
  if(c.cadence!=null)c.cadenceUnit=c.cadenceUnit||'RPM';
  else delete c.cadenceUnit;
  if(ell && (c.warmupMin||0)+(c.cooldownMin||0)>Number(c.minutes))throw Error('热身和放松合计不能超过总时长。');
  if(c.alternative){
    const a=c.alternative;
    if(!ell||!a.name.trim()||isElliptical(a)||!Number.isInteger(+a.minutes)||+a.minutes<1||+a.minutes>600)throw Error('请检查备选有氧项目与时长。');
    normalizeCardioSettings(a);
  }
}
function adaptiveSelector(p,e,k){
 const o=TrainingRules.option(p,e);
 if(!o)return '';
 const step=o.key==='chin'?'辅助每次变化 10 档':'重量每次变化 5 kg';
 return field('逐组调整 · '+o.label,select(k+'adaptive',e.adaptive||'',[['','按自己的计划记录'],[o.key,'动态调整 · '+o.groups+' 组＋1 组可选']])+
 '<small>开启时请填 '+o.groups+' 行重量和次数，末组可自动补齐。'+step+'，请确认器械适用。</small>',true);
}
function editorView(){const p=editPlan;return heading('PLAN EDITOR',p.rev?'修改计划':'新建计划',btn('nav','返回计划','ghost','plan'))+
 '<section class="card"><div class="fields">'+field('计划名称',input('name',p.name,'text','maxlength="90"'))+field('本次重点',input('focus',p.focus,'text','maxlength="120"'))+
 field('进阶条件或备注',area('note',p.note),true)+cardioEditor(p.cardio)+'</div></section>'+
 p.exercises.map((e,i)=>{const k='exercises.'+i+'.';return '<section class="card"><div class="headrow"><h2>动作 '+(i+1)+'</h2>'+btn('removeEx','移除动作','tiny danger',String(i))+'</div><div class="fields">'+
 field('动作名称',input(k+'name',e.name,'text','maxlength="90"'))+field('重量单位',select(k+'unit',e.unit,units.map(s=>[s,s])))+
 adaptiveSelector(p,e,k)+field('逐组目标（每行一组，格式为 重量 × '+(countUnit(e)==='秒'?'秒数':countLabel(e))+'）',area(k+'lines',e.lines),true)+
 field('组间休息',input(k+'rest',e.rest,'text','maxlength="100"'))+field('动作提示',input(k+'note',e.note,'text','maxlength="4000"'))+'</div></section>'}).join('')+
 '<div class="actions">'+(p.id==='rest'?'':btn('openLibrary','＋ 从动作库添加','ghost'))+btn('savePlan','保存计划','btn')+'</div>';
}
function bind(e){const path=e.target.dataset.bind;if(!path)return;const obj=page==='record'?draft:page==='editor'?editPlan:null;if(!obj)return;
 const keys=path.split('.');let target=obj;for(const k of keys.slice(0,-1))target=target[k];const value=e.target.value;
 const updated=e.target.hasAttribute('data-rest-minutes') && value!==''?String(Math.round(Number(value)*60)):value;
 // Blurring a number field fires change before the next button click. Keep the button in place.
 if(e.type==='change' && e.target.closest('.quick-sheet') && target[keys.at(-1)]===updated)return;
 target[keys.at(-1)]=updated;
 if(path.startsWith('cardio.')){
   if(path==='cardio.name' && e.type==='change' && page==='editor'){
     if(isElliptical(obj.cardio)!==!!document.querySelector('[data-bind="cardio.resistance"]'))render();
   }
   for(const el of document.querySelectorAll('[data-duration]')){
     const entry=el.dataset.duration.split('.').reduce((o,k)=>o?.[k],obj);
     if(entry)el.textContent=cardioPhase(entry);
   }
 }
 if(page==='record'){
   if(path.startsWith('exercises.') && draft.exercises[detail]){
     const ex=draft.exercises[detail];
     if(path.endsWith('.restSeconds'))target.manualRest=true;
     if(path.includes('.pending.')){
       updatePending(ex);persistDraft();return;
     }
     if(path.endsWith('.rir')||path.endsWith('.reps')||path.endsWith('.load'))delete ex.keep;
     refreshSuggestion(ex);
   }
   persistDraft();
 }
}
document.addEventListener('input',bind);document.addEventListener('change',bind);
function validInputs(){for(const el of $('view').querySelectorAll('input,select,textarea'))if(!el.reportValidity())return false;return true}
Object.assign(actions,{
 start:id=>startRecord(id),editSession:editRecord,
 discard:()=>{if(confirm('丢弃这台设备上的未提交草稿？')){clearWorkoutDraft();move('home')}},
 finishPartial:()=>{$('dialog').close();return saveTraining(true)},
 saveSession:()=>saveTraining(false),
});
async function saveTraining(confirmed){
   if(!validInputs())return;
   if(!confirmed && !draft.rev && draft.target){
     const missing=draft.exercises.some(e=>targetFor(e) && !finishedExercise(e));
     if(missing || (draft.target.cardio && !draft.cardio)){
       dialog('<div class="headrow"><h2>还有未记录的训练</h2>'+btn('close','返回','tiny')+'</div><p>暂停会保留组数和日程。按实际结束会保存已做内容，进入下一练。</p><div class="actions">'+btn('pauseWorkout','暂停并保留进度','btn')+btn('finishPartial','按实际结束','ghost')+'</div>');
       return;
     }
   }
   const v=clone(draft);
   if(v.date>today())throw Error('实际训练日期不能晚于今天。未来训练请在计划页安排。');
   delete v.useAlternative;delete v.continueOnReturn;delete v.activeExercise;delete v.expandedSet;delete v.restTimer;
   v.feedback=resolvedFeedback(v);
   normalizeCardioSettings(v.cardio);
   if(v.cardio && (!Number.isInteger(+v.cardio.minutes)||+v.cardio.minutes<1||+v.cardio.minutes>600))throw Error('请填写有氧实际时长（1–600 MIN）。');
   for(const [i,e] of v.exercises.entries()){
     delete e.keep;delete e.ended;delete e.pending;delete e.manualIndex;
     e.sets.sort((a,b)=>a.index-b.index);
     for(const s of e.sets){
       delete s.manualRest;
       const optional=(x,max,integer=false)=>x==='' || x==null || (Number.isFinite(Number(x)) && +x>=0 && +x<=max && (!integer||Number.isInteger(+x)));
       if(s.reps==null || s.reps==='' || !optional(s.reps,1000,true) || !optional(s.load,2000) || !optional(s.rir,20) || !optional(s.restSeconds,3600,true)){
         openExercise(i);draft.expandedSet=s.index;persistDraft();render();throw Error('请核对「'+e.name+'」第 '+s.index+' 组的数字，或删除这组。');
       }
       s.reps=Number(s.reps);
       if(s.restSeconds!=null && s.restSeconds!=='')s.restSeconds=Number(s.restSeconds);
     }
   }
   v.exercises=v.exercises.filter(e=>e.sets.length);
   if(v.planId!=='rest' && !v.exercises.length && !v.cardio)throw Error('请至少填写一组实际次数。');
   await api('save',{kind:'session',value:v,rev:v.rev});syncRestReminder(null);await getState();clearWorkoutDraft();move('history',v.id);toast(isAndroidApp && S.sessions.find(s=>s.id===v.id)?.pending?'已保存在手机，连接电脑后同步':'训练记录已同步到电脑');
}
Object.assign(actions,{
 edit:openEditor,editAlternate:id=>openEditor(id,true),newPlan:()=>openEditor(),
 removeEx:i=>{editPlan.exercises.splice(Number(i),1);render()},
 savePlan:async()=>{if(!validInputs())return;const v=clone(editPlan);if(!v.name.trim())throw Error('请填写计划名称。');if(!v.exercises.length && v.id!=='rest' && !v.cardio?.name.trim())throw Error('请添加至少一个动作。');
   normalizeCardioSettings(v.cardio);
   if(!v.cardio.name.trim()){if(v.cardio.minutes||v.cardio.details.trim()||v.cardio.inclinePct!=null||v.cardio.speedKmh!=null||v.cardio.alternative)throw Error('请填写有氧项目名称。');delete v.cardio}
   else if(!Number.isInteger(+v.cardio.minutes)||+v.cardio.minutes<1||+v.cardio.minutes>600)throw Error('请填写有氧目标时长（1–600 MIN）。');
   for(const e of v.exercises){if(!e.name.trim())throw Error('请填写动作名称。');const lines=e.lines.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);if(!lines.length)throw Error('请填写「'+e.name+'」的逐组目标。');
   e.targets=lines.map(l=>{const m=l.match(/^(.*?)\s*[×xX*]\s*(.+)$/);if(!m)throw Error('「'+e.name+'」的目标请写成 50 × 8，每行一组。');return {load:['—','-'].includes(m[1].trim())?'':m[1].trim(),reps:m[2].trim()}});delete e.lines;delete e.review;
   const option=TrainingRules.option(v,e);
   if(!e.adaptive)delete e.adaptive;
   if(e.adaptive&&e.adaptive===option?.key&&e.targets.length===option.groups)e.targets.push({...e.targets.at(-1)});
   if(e.adaptive&&!TrainingRules.mode(v,e)){
     if(!confirm('「'+e.name+'」的名称、单位、组数或目标格式已变化。保存后这个动作会改用普通记录，继续吗？'))return;
     delete e.adaptive;
   }}
   const last=lastSessionFor(S.sessions,v.id,today());
   if(last){v.basedOn=last.id;v.basedOnRev=last.rev||0}
   await api('save',{kind:'plan',value:v,rev:v.rev});await getState();editPlan=null;move('plan',v.id);toast('训练计划已保存');
 }
});
