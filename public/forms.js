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
function cardioMachineFields(c,prefix){
  const options='min="0" max="100" step="any" inputmode="decimal" placeholder="选填"';
  return field(prefix+'坡度（%）',input('cardio.inclinePct',c.inclinePct??'','number',options))+
    field(prefix+'速度（KM/H）',input('cardio.speedKmh',c.speedKmh??'','number',options));
}
function normalizeCardioSettings(c){
  if(!c)return;
  for(const [key,label] of [['inclinePct','坡度'],['speedKmh','速度']]){
    if(c[key]==null || c[key]===''){delete c[key];continue}
    const value=Number(c[key]);
    if(!Number.isFinite(value)||value<0||value>100)throw Error('请核对爬坡机'+label+'。');
    c[key]=value;
  }
}
function editorView(){const p=editPlan;return heading('PLAN EDITOR',p.rev?'修改计划':'新建计划',btn('nav','返回计划','ghost','plan'))+
 '<section class="card"><div class="fields">'+field('计划名称',input('name',p.name,'text','maxlength="90"'))+field('本次重点',input('focus',p.focus,'text','maxlength="120"'))+
 field('进阶条件或备注',area('note',p.note),true)+field('有氧项目（可选）',input('cardio.name',p.cardio.name,'text','maxlength="90"'))+field('目标时长（MIN）',input('cardio.minutes',p.cardio.minutes,'number','min="1" max="600" step="1"'))+cardioMachineFields(p.cardio,'目标')+field('强度或体感备注',input('cardio.details',p.cardio.details,'text','maxlength="300"'),true)+'</div></section>'+
 p.exercises.map((e,i)=>{const k='exercises.'+i+'.';return '<section class="card"><div class="headrow"><h2>动作 '+(i+1)+'</h2>'+btn('removeEx','移除动作','tiny danger',String(i))+'</div><div class="fields">'+
 field('动作名称',input(k+'name',e.name,'text','maxlength="90"'))+field('重量单位',select(k+'unit',e.unit,units.map(s=>[s,s])))+
 field('逐组目标（每行一组，格式为 重量 × '+(countUnit(e)==='秒'?'秒数':countLabel(e))+'）',area(k+'lines',e.lines),true)+
 field('组间休息',input(k+'rest',e.rest,'text','maxlength="100"'))+field('动作提示',input(k+'note',e.note,'text','maxlength="4000"'))+'</div></section>'}).join('')+
 '<div class="actions">'+(p.id==='rest'?'':btn('openLibrary','＋ 从动作库添加','ghost'))+btn('savePlan','保存计划','btn')+'</div>';
}
function bind(e){const path=e.target.dataset.bind;if(!path)return;const obj=page==='record'?draft:page==='editor'?editPlan:null;if(!obj)return;
 const keys=path.split('.');let target=obj;for(const k of keys.slice(0,-1))target=target[k];const value=e.target.value;
 target[keys.at(-1)]=e.target.hasAttribute('data-rest-minutes') && value!==''?String(Math.round(Number(value)*60)):value;
 if(page==='record')persistDraft();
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
     const missing=draft.exercises.some(e=>targetFor(e) && e.sets.length<targetFor(e).targets.length);
     if(missing || (draft.target.cardio && !draft.cardio)){
       dialog('<div class="headrow"><h2>还有未记录的训练</h2>'+btn('close','返回','tiny')+'</div><p>暂停会保留组数和日程。按实际结束会保存已做内容，进入下一练。</p><div class="actions">'+btn('pauseWorkout','暂停并保留进度','btn')+btn('finishPartial','按实际结束','ghost')+'</div>');
       return;
     }
   }
   const v=clone(draft);
   if(v.date>today())throw Error('实际训练日期不能晚于今天。未来训练请在计划页安排。');
   delete v.continueOnReturn;delete v.activeExercise;delete v.expandedSet;delete v.restTimer;
   v.feedback=resolvedFeedback(v);
   normalizeCardioSettings(v.cardio);
   if(v.cardio && (!Number.isInteger(+v.cardio.minutes)||+v.cardio.minutes<1||+v.cardio.minutes>600))throw Error('请填写有氧实际时长（1–600 MIN）。');
   for(const [i,e] of v.exercises.entries()){
     e.sets.sort((a,b)=>a.index-b.index);
     for(const s of e.sets){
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
   if(!v.cardio.name.trim()){if(v.cardio.minutes||v.cardio.details.trim()||v.cardio.inclinePct!=null||v.cardio.speedKmh!=null)throw Error('请填写有氧项目名称。');delete v.cardio}
   else if(!Number.isInteger(+v.cardio.minutes)||+v.cardio.minutes<1||+v.cardio.minutes>600)throw Error('请填写有氧目标时长（1–600 MIN）。');
   for(const e of v.exercises){if(!e.name.trim())throw Error('请填写动作名称。');const lines=e.lines.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);if(!lines.length)throw Error('请填写「'+e.name+'」的逐组目标。');
   e.targets=lines.map(l=>{const m=l.match(/^(.*?)\s*[×xX*]\s*(.+)$/);if(!m)throw Error('「'+e.name+'」的目标请写成 50 × 8，每行一组。');return {load:['—','-'].includes(m[1].trim())?'':m[1].trim(),reps:m[2].trim()}});delete e.lines}
   const last=lastSessionFor(S.sessions,v.id,today());
   if(last){v.basedOn=last.id;v.basedOnRev=last.rev||0}
   await api('save',{kind:'plan',value:v,rev:v.rev});await getState();editPlan=null;move('plan',v.id);toast('训练计划已保存');
 }
});

