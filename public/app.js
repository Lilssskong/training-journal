'use strict';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=v=>JSON.parse(JSON.stringify(v));
const dateStr=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const today=()=>dateStr(new Date());
const offset=(date,n)=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+n);return dateStr(d)};
const uuid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const paths={calendar:'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18m-12 4h2m3 3h2',library:'M3 5h8v15H3z M13 5h8v15h-8z M6 9h2m8 0h2',home:'M3 11 12 3l9 8 M5 10v10h5v-6h4v6h5V10',plan:'M4 6h16v15H4z M8 3v6m8-6v6M4 11h16',history:'M3 12a9 9 0 1 0 2-6 M3 4v5h5 M12 7v6l4 2',report:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7m-7 4h6',arrow:'M5 12h14m-6-6 6 6-6 6',phone:'M7 2h10v20H7z M11 18h2',plus:'M12 5v14M5 12h14',lift:'M3 10v4m3-7v10m12-10v10m3-7v4M6 12h12',close:'M5 5l14 14M19 5 5 19'};
const icon=k=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
const btn=(action,label,cls='ghost',id='')=>'<button type="button" class="'+cls+'" data-act="'+action+'" data-id="'+esc(id)+'">'+label+'</button>';
const field=(label,input,wide=false)=>'<label class="field '+(wide?'wide':'')+'">'+label+input+'</label>';
const input=(bind,value,type='text',attrs='')=>'<input type="'+type+'" data-bind="'+bind+'" value="'+esc(value)+'" '+attrs+'>';
const area=(bind,value)=>'<textarea data-bind="'+bind+'" maxlength="4000">'+esc(value)+'</textarea>';
const select=(bind,value,options)=>'<select data-bind="'+bind+'">'+options.map(([v,s])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select>';
const names={home:'训练总览',plan:'训练计划',calendar:'训练日历',library:'动作库',history:'训练历史',report:'评估反馈'};
let S=null,page='home',detail='',draft=null,editPlan=null,filter='all',chosenDate=today(),reportFrom=offset(today(),-29),reportTo=today(),includeRef=true;
let displayedScheduleRev=0, displayedSlot=null, scheduleDirty=false;
let connected=false,busy=false,refreshing=false,toastTimer;
const actions={};
function toast(t){$('toast').textContent=t;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').textContent='',3600)}
function showError(t){$('status').textContent=t;toast(t)}
async function api(url,body){
  if(isAndroidApp)return mobileApi(url,body);
  const res=await fetch('/api/'+url,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store'});
  const data=await res.json();if(!res.ok)throw Object.assign(new Error(data.error),{status:res.status});return data;
}
function allSessions(){return [...S.sessions].reverse().sort((a,b)=>b.date.localeCompare(a.date))}
const planBy=id=>S.plans.find(p=>p.id===id);
const disc=id=>dayMark(id);
const labelTarget=(e,t)=>[t.load?esc(t.load)+' '+esc(e.unit):esc(blankLoad(e)),esc(t.reps)+' '+countUnit(e)].join(' × ');
function exerciseListCopy(e,t){
  const side=t && e.name.endsWith('（每侧）') && e.unit==='自重' && t.targets.every(x=>!x.load);
  const name=side?e.name.slice(0,-4):e.name;
  let summary=t?targetSummary(t):'自由记录';
  if(side){
    const counts=t.targets.map(x=>esc(x.reps));
    summary='每侧 '+(new Set(counts).size===1?counts[0]:counts.join(' / '))+' '+countUnit(t);
  }
  return '<span class="grow"><strong>'+esc(name)+'</strong><small>'+summary+'</small></span>';
}
function targetSummary(e){
  if(e.adaptive&&e.targets.length>1)return targetSummary({...e,adaptive:null,targets:e.targets.slice(0,-1)})+' · 末组动态';
  return e.targets.every(t=>t.load===e.targets[0].load)?(e.targets[0].load?esc(e.targets[0].load)+' '+esc(e.unit):blankLoad(e))+' · '+e.targets.map(t=>esc(t.reps)).join(' / ')+' '+countUnit(e):e.targets.map(t=>labelTarget(e,t)).join('，')}
const heading=(tag,title,right='')=>'<div class="heading"><div><span class="kicker">'+esc(tag)+'</span><h1>'+esc(title)+'</h1></div>'+right+'</div>';
function scheduleSelect(slot){
  return '<select id="schedulePlan"><option value="">请选择方案</option>'+S.plans.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===slot?.planId?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select>';
}
function nextChoice(){
  const choice=S.nextChoice;
  return choice && !S.sessions.some(s=>s.choiceToken===choice.token) ? choice : null;
}
function choiceButtons(){
  return S.plans.map(p=>btn('chooseNext',disc(p.id)+esc(p.name),'ghost',p.id)).join('');
}
function move(p,id=''){page=p;detail=id;$('status').textContent='';render();window.scrollTo(0,0)}
function chrome(){
  renderAppUpdate();
  $('nav').innerHTML=Object.entries(names).map(([id,name])=>btn('nav',icon(id)+name,'nav '+((page===id||(['record','weights'].includes(page)&&id==='home')||(page==='editor'&&id==='plan'))?'active':''),id)).join('');
  $('connection').innerHTML='<div class="sync"><i class="dot '+(connected?'':'offline')+'"></i>'+(connected?'本地已连接':(isAndroidApp?'离线':'连接中断'))+'</div>'+(S.local?btn('connect',icon('phone')+'连接手机','tiny'):isAndroidApp?btn('syncNow',pendingCount()+' 待同步','tiny')+btn('scanNative','扫码配对','tiny'):(/Android/i.test(navigator.userAgent)?btn('androidInstall','安卓 App','tiny'):''));
}
function readDraft(){try{return JSON.parse(localStorage.getItem('training.draft.v1'))}catch{return null}}
function sessionRow(s){const sets=s.exercises.reduce((n,e)=>n+e.sets.length,0);return '<button class="listrow historyrow" data-act="session" data-id="'+esc(s.id)+'">'+disc(s.planId)+'<span class="grow"><strong>'+esc(s.name)+'</strong><small>'+s.exercises.length+' 个动作 · '+sets+' 组'+(s.cardio?' · 有氧 '+esc(s.cardio.minutes)+' MIN':'')+(s.pending?' · 待同步':'')+'</small></span><span class="date">'+esc(s.date.slice(5))+'</span><span class="arrow">›</span></button>'}
function reviewLine(p){const msg=p?.exercises?.find(e=>e.adaptive)?.review;return msg?'<p class="lift-why">'+esc(msg)+'</p>':''}
function lastWorkoutPanel(p,day=today()){
  const last=lastSessionFor(S.sessions,p.id,day);
  if(!last)return '';
  const work=last.exercises.filter(e=>!e.name.includes('热身'));
  const sets=work.reduce((n,e)=>n+e.sets.length,0);
  const counts=new Map();
  for(const e of work)counts.set(countUnit(e),(counts.get(countUnit(e))||0)+exerciseTotals(e).reps);
  const totalsText=Array.from(counts,([unit,n])=>n+' '+unit).join(' · ');
  const rows=last.exercises.map(e=>{
    const totals=exerciseTotals(e);
    const volume=totals.complete && ['kg','磅'].includes(e.unit)?' · '+Number(totals.volume.toFixed(2))+' '+esc(e.unit)+' 总负荷':'';
    const lines=e.sets.map(s=>(s.load===''?'—':esc(s.load))+'×'+esc(s.reps)).join(' / ');
    return '<div class="target-line">'+exerciseMark(e.name)+'<div><strong>'+esc(e.name)+'</strong><small>'+esc(loadUnit(e))+' · '+lines+'</small><small>'+e.sets.length+' 组 · '+totals.reps+' '+countUnit(e)+volume+'</small></div></div>';
  }).join('');
  return '<details class="last-workout"><summary>上次实绩 · '+last.date+(sets?' · 正式组 '+sets+' 组 / '+totalsText:'')+'</summary>'+(last.name!==p.name?'<p>'+esc(last.name)+'</p>':'')+rows+cardioSummary(last.cardio,'上次有氧')+'</details>';
}
function homeWorkout(){
  const day=today(),saved=readDraft();
  if(saved && !saved.rev && !S.sessions.some(s=>s.id===saved.id)){
    const p=saved.target||{id:saved.planId,name:saved.name,focus:'继续未完成的训练',exercises:[]};
    return {p,saved,day};
  }
  return {p:planBy(nextChoice()?.planId),day};
}
function home(){
  const {day,p,saved}=homeWorkout(),sessions=allSessions();
  const d=readDraft();
  const transition=!saved && p?.alternate?.phase==='build-up'?btn('editAlternate','查看过渡版 →','link phase-link',p.id):'';
  return heading('TRAINING JOURNAL','计划总览','<span class="date">'+new Date(day+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})+'</span>')+
  (p?'<section class="hero"><div class="copy"><span class="kicker">'+(saved?'训练已暂停':'下次训练')+' &nbsp; / &nbsp; '+p.exercises.length+' 个动作</span><h2>'+esc(p.name)+'</h2><p>'+esc(p.focus)+'</p>'+transition+'<div class="actions">'+(saved?btn('resume','继续训练','btn lime'):btn('start',icon('plus')+(p.id==='rest'?'记录休息':'开始训练'),'btn lime',p.id)+btn('switchNext','更换方案','ghost'))+'</div></div><div class="art" aria-hidden="true"><div class="shaft"></div><div class="plate rear"></div><div class="plate"><b>20 KG</b></div></div></section>':
    '<section class="card"><div class="headrow"><h2>选择下次训练方案</h2></div><div class="choices">'+choiceButtons()+'</div></section>')+
  (d&&!saved?'<div class="note row"><span>本设备有未提交的记录 · '+esc(d.name)+'</span>'+btn('resume','继续填写 →','link')+'</div>':'')+
  dailyShareEntry()+morningWeightCard()+
  (p?'<div class="dashboard"><section class="card"><div class="headrow"><h2>本次训练目标</h2>'+(saved&&!saved.target?btn('resume','继续填写','tiny'):btn('planDetail','查看计划 →','tiny',p.id))+'</div>'+
    (p.exercises.map((e,i)=>'<button type="button" class="listrow historyrow" data-act="homeExercise" data-id="'+i+'">'+exerciseMark(e.name)+exerciseListCopy(e,e)+'<span class="tag">'+(e.adaptive?(e.targets.length-1)+'＋1':e.targets.length)+' 组</span><span>›</span></button>').join('')+cardioSummary(p.cardio)||'<p class="empty">记录恢复情况和身体感受。</p>')+
  lastWorkoutPanel(p)+'</section>'+monthCalendar(true)+'</div>':monthCalendar(true))+
  '<section class="card section"><div class="headrow"><h2>最近记录</h2>'+btn('nav','全部历史 →','tiny','history')+'</div>'+(sessions.length?monthEntries(sessions.slice(0,3)):'<p class="empty">还没有训练记录。</p>')+'</section>';
}
function morningWeightCard(){
  const day=today(),entry=(S.weights||[]).find(w=>w.id===day);
  const conflict=(S.weights||[]).some(w=>w.conflict);
  const action=!entry?'记录今天':entry.kg==null?'补记体重':entry.waistCm==null?'补记腰围':'修改今日记录';
  return '<section class="card section morning-card"><div><h2>空腹体重与腰围</h2><small>'+weightProtocol+'</small>'+
    (entry?'<div class="morning-today">'+esc(morningText(entry))+(entry.pending?' · 待同步':'')+'</div>':'')+'</div>'+
    '<div class="weight-controls">'+btn('weightEdit',action,'btn',day)+btn('nav',conflict?'查看冲突记录':'历史与曲线','tiny','weights')+'</div></section>';
}
let weightRange='30',weightMetric='kg',measurementEditor=null;
const weightRanges=[['7','7 天'],['30','30 天'],['90','90 天'],['all','全部']];
const weightDay=id=>Date.parse(id+'T00:00:00Z')/86400000;
const measures={kg:{label:'体重',unit:'kg'},waistCm:{label:'腰围',unit:'cm'}};
function weightChart(rows){
  const {label:metric,unit}=measures[weightMetric];
  const all=rows.filter(w=>Number.isFinite(w[weightMetric]));
  const end=weightDay(today()),start=weightRange==='all'?-Infinity:end-Number(weightRange)+1;
  const points=[];
  let left=0,sum=0;
  for(const [i,w] of all.entries()){
    const day=weightDay(w.id);
    sum+=w[weightMetric];
    while(weightDay(all[left].id)<day-6)sum-=all[left++][weightMetric];
    if(day>=start && day<=end)points.push({day,id:w.id,value:w[weightMetric],mean:sum/(i-left+1)});
  }
  const tabs='<div class="measurement-tabs" role="group" aria-label="趋势指标">'+Object.entries(measures).map(([key,m])=>
    '<button type="button" data-act="weightMetric" data-id="'+key+'" aria-pressed="'+(weightMetric===key)+'">'+m.label+' <span>'+m.unit+'</span></button>').join('')+'</div>';
  const controls='<div class="weight-range" role="group" aria-label="曲线时间范围">'+weightRanges.map(([id,label])=>
    '<button type="button" class="pill" data-act="weightRange" data-id="'+id+'" aria-pressed="'+(weightRange===id)+'">'+label+'</button>').join('')+'</div>';
  const heading='<div class="headrow weight-chart-heading">'+tabs+controls+'</div>';
  if(!points.length)return heading+'<p class="empty">'+(all.length?'这个时段没有'+metric+'记录。':'记录第一笔'+metric+'后，这里会显示趋势。')+'</p>';
  const first=points[0],last=points.at(-1);
  const minDay=Number.isFinite(start)?start:first.day;
  const maxDay=Number.isFinite(start)?end:last.day;
  let low=Infinity,high=-Infinity;
  for(const p of points){low=Math.min(low,p.value,p.mean);high=Math.max(high,p.value,p.mean)}
  const step=Math.max(0.25,Math.ceil((high-low)/2*4)/4);
  const mid=Math.round((high+low)/2*4)/4;
  const radius=Math.max(step,high-mid,mid-low)+0.05;
  const top=mid+radius,bottom=mid-radius;
  const x=day=>minDay===maxDay?187:43+(day-minDay)/(maxDay-minDay)*291;
  const y=val=>15+(top-val)/(top-bottom)*128;
  const line=key=>points.map((p,i)=>(i?'L':'M')+x(p.day).toFixed(2)+' '+y(p[key]).toFixed(2)).join(' ');
  const ticks=[top,mid,bottom].map(val=>'<path class="weight-grid" d="M43 '+y(val)+'H334"/><text x="38" y="'+(y(val)+4)+'" text-anchor="end">'+Number(val.toFixed(2))+'</text>').join('');
  const label=d=>new Date(d*86400000).toISOString().slice(5,10);
  const dates=minDay===maxDay?'<text x="187" y="163" text-anchor="middle">'+label(minDay)+'</text>':
    '<text x="43" y="163">'+label(minDay)+'</text><text x="334" y="163" text-anchor="end">'+label(maxDay)+'</text>';
  const delta=last.value-first.value,change=points.length>1?(delta>0?'+':'')+Number(delta.toFixed(2))+' '+unit:'—';
  return heading+'<div class="weight-metrics"><span>最近'+metric+'<strong>'+last.value+' '+unit+'</strong></span><span>区间变化<strong>'+change+'</strong></span><span>7 日均值<strong>'+Number(last.mean.toFixed(2))+' '+unit+'</strong></span></div>'+
    '<svg class="weight-plot" viewBox="0 0 350 170" role="img" aria-label="'+metric+'和七日移动平均曲线，单位 '+unit+'。'+first.id+' 至 '+last.id+'，共 '+points.length+' 条。">'+ticks+dates+
    '<path class="weight-raw" d="'+line('value')+'"/><path class="weight-mean" d="'+line('mean')+'"/>'+
    points.map(p=>'<circle cx="'+x(p.day)+'" cy="'+y(p.value)+'" r="2.5"><title>'+p.id+' · '+p.value+' '+unit+'</title></circle>').join('')+'</svg>'+
    '<div class="weight-legend"><span>空腹'+metric+'</span><span>7 日移动平均</span></div><small>最近测量 '+last.id+' · 未测日期不计入均值</small>';
}
function weightsView(){
  const rows=[...(S.weights||[])].sort((a,b)=>b.id.localeCompare(a.id));
  return heading('晨起空腹','体重与腰围',btn('nav','返回总览','ghost','home'))+
    '<section class="card">'+weightChart([...rows].reverse())+'</section>'+
    '<section class="card"><div class="headrow"><h2>测量历史</h2>'+btn('weightEdit','记录今天','btn',today())+'</div>'+
    '<div class="measurement-row measure-head"><span>日期</span><span>体重 (kg)</span><span>腰围 (cm)</span></div>'+
    (rows.map(w=>'<button type="button" class="measurement-row historyrow" data-act="weightEdit" data-id="'+esc(w.id)+'"><span>'+esc(w.id)+
      (w.conflict?'<small>与电脑记录不同，请核对</small>':w.pending?'<small>待同步</small>':'')+'</span><b>'+esc(w.kg??'—')+'</b><b>'+esc(w.waistCm??'—')+'</b><span>›</span></button>').join('')||'<p class="empty">还没有测量记录。</p>')+'</section>';
}
function openWeight(day=today(),override=null){
  const w=(S.weights||[]).find(row=>row.id===day),values=override||w;
  const base=w?.serverRecord||measurementValues(w);
  measurementEditor={id:day,rev:w?.rev||0,base};
  const conflict=w?.conflict||override;
  dialog('<div class="headrow"><h2>记录空腹体重与腰围</h2>'+btn('close','关闭','tiny')+'</div><p>'+weightProtocol+'</p>'+
    '<div class="fields measurement-inputs">'+field('测量日期','<input id="weightDate" type="date" value="'+esc(day)+'" max="'+today()+'" required>',true)+
    field('体重（kg）','<input id="weightKg" type="number" inputmode="decimal" min="1" max="500" step="0.01" placeholder="选填" value="'+esc(values?.kg??'')+'">')+
    field('腰围（cm）','<input id="waistCm" type="number" inputmode="decimal" min="1" max="300" step="0.01" placeholder="选填" value="'+esc(values?.waistCm??'')+'">')+'</div>'+
    '<small>两项可一起记录，也可先填一项，以后补记。</small>'+
    '<p id="weightConflict" role="status">'+(conflict?'电脑已有 '+esc(morningText(base))+'。请核对上方数值后保存。':'')+'</p>'+
    btn('saveWeight','保存记录','btn'));
}
async function saveWeight(){
  const date=$('weightDate'),kg=$('weightKg'),waist=$('waistCm');
  if(!date.reportValidity()||!kg.reportValidity()||!waist.reportValidity())return;
  if(!kg.value && !waist.value){$('weightConflict').textContent='请至少填写体重或腰围中的一项。';kg.focus();return}
  const {id,rev,base}=measurementEditor;
  if(id!==date.value){openWeight(date.value);return}
  const value={id,kg:kg.value===''?null:Number(kg.value),waistCm:waist.value===''?null:Number(waist.value)};
  const body={kind:'weight',rev,base,value};
  try{
    await api('save',body);
    await getState();
  }catch(e){
    if(e.status!==409){$('weightConflict').textContent=e.message;return}
    await getState();
    const current=(S.weights||[]).find(w=>w.id===id);
    openWeight(id,reconcileMeasurement(body,current).value);
    return;
  }
  const saved=(S.weights||[]).find(w=>w.id===id);
  if(saved?.conflict){openWeight(id);return}
  if(value.waistCm!==base.waistCm && value.waistCm!=null && value.kg===base.kg)weightMetric='waistCm';
  else if(value.kg!=null && value.kg!==base.kg)weightMetric='kg';
  $('dialog').close();render();toast(saved?.pending?'已存到手机，连接电脑后同步':'测量记录已保存');
}
Object.assign(actions,{weightEdit:id=>openWeight(id),saveWeight,weightRange:id=>{weightRange=id;render()},weightMetric:id=>{weightMetric=id;render()}});
document.addEventListener('change',e=>{if(e.target.id==='weightDate' && e.target.value && e.target.validity.valid)openWeight(e.target.value)});
function referenceView(){const r=S.reference,items=[r.goal,r.equipment,r.body,r.reminder,...r.history].filter(Boolean);return items.length?'<details class="card section"><summary>补充背景</summary><ul class="rules">'+items.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></details>':''}
function alternatePlanCard(p){
 const alt=p.alternate;
 if(!alt)return '';
 return '<section class="card section"><h2>'+esc(alt.name)+'</h2><p class="sub">'+esc(alt.focus)+'</p>'+
   '<p>可先查看并调整各组目标。保存后才会切换，当前版本会保留。</p>'+
   btn('editAlternate','查看并切换版本','ghost',p.id)+'</section>';
}
function plansView(){
 if(detail){const p=planBy(detail);return heading('TRAINING PLAN',p.name,btn('nav','返回计划','ghost','plan'))+
 '<section class="card"><h2>'+esc(p.focus)+'</h2>'+reviewLine(p)+'<p class="note">'+esc(p.note)+'</p>'+lastWorkoutPanel(p)+p.exercises.map((e,i)=>'<div class="planrow">'+exerciseMark(e.name)+'<div><h3>'+esc(e.name)+'</h3><p>'+targetSummary(e)+'</p><small>'+esc([e.rest?'组间休息 '+e.rest:'',e.note].filter(Boolean).join(' · '))+'</small></div></div>').join('')+cardioSummary(p.cardio)+'<div class="actions">'+btn('start','记录这次训练','btn',p.id)+btn('edit','修改计划','ghost',p.id)+'</div></section>'+alternatePlanCard(p)}
 const assigned=S.schedule.find(v=>v.id===chosenDate);displayedSlot=assigned;displayedScheduleRev=assigned?.rev||0;scheduleDirty=false;
 return heading('PROGRAM','训练计划',btn('newPlan',icon('plus')+'新建计划','btn'))+
 '<section class="card"><div class="headrow"><h2>按日期安排</h2><span class="tag">'+(assigned?'已安排':'待选择')+'</span></div><div class="toolbar">'+field('训练日期','<input id="scheduleDate" type="date" value="'+chosenDate+'">')+field('当天计划',scheduleSelect(assigned))+btn('schedule','保存安排','btn')+(chosenDate<=today()?btn('startDate','按此记录','ghost'):'')+'</div>'+
 (S.schedule.filter(s=>s.id>=today()).length?'<small>即将到来 · '+S.schedule.filter(s=>s.id>=today()).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,5).map(s=>esc(s.id+' '+planBy(s.planId).name)).join('　')+'</small>':'')+'</section>'+
 '<div class="headrow section"><h2>计划库</h2></div><div class="planlist">'+S.plans.map(p=>'<section class="card"><div class="headrow">'+disc(p.id)+'<small>'+p.exercises.length+' 个动作</small></div><h2>'+esc(p.name)+'</h2><p class="sub">'+esc(p.focus)+'</p><div class="actions">'+btn('planDetail','查看计划 →','tiny',p.id)+'</div></section>').join('')+'</div>'+referenceView();
}
function sessionFacts(s){
  const facts=[];
  if(s.exercises.length){
    const sets=s.exercises.reduce((total,e)=>total+e.sets.length,0);
    facts.push(s.exercises.length+' 个动作',sets+' 组');
  }
  if(s.cardio)facts.push('有氧 '+s.cardio.minutes+' MIN');
  if(!facts.length)facts.push(s.planId==='rest'?'休息记录':'训练记录');
  if(s.pending)facts.push('待同步');
  return facts.join(' · ');
}
function historyEntry(s){
  const date=new Date(s.date+'T12:00:00');
  const preview=[...s.exercises.map(e=>e.name),...(s.cardio?[s.cardio.name]:[])].join('、');
  return `<button type="button" class="journal-entry" data-act="session" data-id="${esc(s.id)}">
    <time datetime="${esc(s.date)}"><b>${date.getDate()}</b><small>周${'日一二三四五六'[date.getDay()]}</small></time>
    ${disc(s.planId)}<span class="entry-copy"><strong>${esc(s.name)}</strong><small>${esc(sessionFacts(s))}</small>
    ${preview?'<span class="entry-preview">'+esc(preview)+'</span>':''}</span><span aria-hidden="true">›</span></button>`;
}
function monthEntries(rows){
  const months=new Map();
  for(const s of rows){
    const key=s.date.slice(0,7);
    if(!months.has(key))months.set(key,[]);
    months.get(key).push(s);
  }
  return Array.from(months,([month,sessions])=>{
    const [year,number]=month.split('-');
    return `<section class="journal-month"><header><h2>${year} 年 ${Number(number)} 月</h2><small>${sessions.length} 条记录</small></header>
      <div class="entry-list">${sessions.map(historyEntry).join('')}</div></section>`;
  }).join('');
}
function recordedExercise(e,open){
  const rows=e.sets.map(set=>{
    const load=set.load==null||set.load===''?(blankLoad(e,'—')):set.load;
    return `<tr><th scope="row">${esc(set.index)}${set.quality?'<small>'+esc(set.quality)+'</small>':''}</th><td>${esc(load)}</td><td>${esc(set.reps??'—')}</td>
      <td>${esc(set.rir==null||set.rir===''?'—':set.rir)}</td><td>${esc(restMinutes(set.restSeconds)||'—')}</td></tr>`;
  }).join('');
  return `<details class="exercise-log" ${open?'open':''}><summary>${exerciseMark(e.name)}
    <span class="entry-copy"><strong>${esc(e.name)}${e.grip?' · '+esc(e.grip):''}</strong>${e.machine?'<small>'+esc(e.machine)+'</small>':''}</span>
    <small>${e.sets.length} 组</small><span class="expander" aria-hidden="true">⌄</span></summary>
    ${rows?`<table class="set-table" aria-label="${esc(e.name)}逐组实绩"><thead><tr><th scope="col">组</th><th scope="col">重量<small>${esc(loadUnit(e))}</small></th><th scope="col">${countLabel(e)}<small>${countUnit(e)}</small></th><th scope="col">余力<small>次</small></th><th scope="col">休息<small>MIN</small></th></tr></thead><tbody>${rows}</tbody></table>`:'<p class="empty">没有逐组记录</p>'}</details>`;
}
function sessionDetail(s){
  const feedback=resolvedFeedback(s);
  const fields=Object.entries(feedbackLabels).filter(([key])=>String(feedback[key]??'').trim());
  const first=s.exercises.findIndex(e=>e.sets.length>0&&!e.name.includes('热身'));
  const target=s.target;
  const pastReview=TrainingRules.sessionReview(s,S.sessions);
  return heading(s.date,s.name,btn('nav','返回历史','ghost','history'))+
    dailyShareEntry(s.date)+
    (lastSessionFor(S.sessions,s.planId,today())?.id===s.id&&planBy(s.planId)?.exercises.some(e=>e.adaptive)?
    '<section class="card section"><h3>下一练建议</h3><p>'+esc(planBy(s.planId).focus)+'</p>'+reviewLine(planBy(s.planId))+btn('planDetail','查看下次计划','tiny',s.planId)+'</section>':'')+
    `<section class="card journal-detail">${pastReview&&lastSessionFor(S.sessions,s.planId,today())?.id!==s.id?'<p class="lift-why">'+esc(pastReview)+'</p>':''}<div class="session-bar">${disc(s.planId)}<strong>${esc(sessionFacts(s))}</strong>${btn('editSession','编辑记录','tiny',s.id)}</div>
    ${s.exercises.map((e,i)=>recordedExercise(e,i===(first>=0?first:0))).join('')}
    ${cardioSummary(s.cardio,'已记录有氧')}</section>
    <section class="card section"><h2>训练反馈</h2>${fields.length?`<dl class="feedback-grid">${fields.map(([key,label])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(feedback[key])+'</dd></div>').join('')}</dl>`:'<p class="empty">未记录身体反馈</p>'}
    ${s.note?'<p class="note">'+esc(s.note)+'</p>':''}</section>`+
    (target?'<details class="card section"><summary>当时的训练目标</summary>'+target.exercises.map(e=>'<div class="target-line">'+exerciseMark(e.name)+'<div><strong>'+esc(e.name)+'</strong><small>'+targetSummary(e)+'</small></div></div>').join('')+cardioSummary(target.cardio)+'</details>':'');
}
function historyView(){
  if(detail){
    const s=S.sessions.find(v=>v.id===detail);
    if(s)return sessionDetail(s);
  }
  const sessions=allSessions();
  const rows=sessions.filter(s=>filter==='all'||s.planId===filter);
  const filters=[['all','全部'],...S.plans.map(p=>[p.id,({chest:'胸日',back:'背日',legs:planBy('legs-b')?'腿 A':'腿日','legs-b':'腿 B',rest:'休息日'})[p.id]||p.name])];
  if(sessions.some(s=>s.planId==='free'))filters.push(['free','自由训练']);
  return heading('SESSION LOG','训练历史',btn('pick',icon('plus')+'补记训练','btn'))+
    '<div class="journal-filters" role="group" aria-label="按训练日筛选">'+filters.map(([key,label])=>
      `<button type="button" class="pill" data-act="filter" data-id="${esc(key)}" aria-pressed="${filter===key}">${key==='all'?'':dayMark(key)}${esc(label)}</button>`).join('')+'</div>'+
    (rows.length?monthEntries(rows):'<p class="card section empty">这个分类还没有训练记录。</p>')+referenceView();
}
function render(){if(!S)return;chrome();$('view').innerHTML=({home,weights:weightsView,calendar:calendarView,library:libraryView,plan:plansView,history:historyView,report:reportView,record:recordView,editor:editorView}[page])()}
async function getState(){const next=currentProgram(unpackMeasurements(await api('state')),today());connected=isAndroidApp?mobileOnline:true;const changed=JSON.stringify(S)!==JSON.stringify(next);S=next;return changed}
async function refresh(){
 if(!S||refreshing||busy||document.hidden)return;refreshing=true;
 try{const changed=await getState();if(changed && (['home','weights','history','report'].includes(page)||(['plan','calendar'].includes(page)&&!scheduleDirty)) && !$('dialog').open)render();else chrome()}
 catch{connected=false;chrome()}finally{refreshing=false}
}
function dialog(html){$('dialog-content').innerHTML=html;if(!$('dialog').open)$('dialog').showModal()}
Object.assign(actions,{
 nav:id=>move(id),filter:id=>{filter=id;render()},session:id=>move('history',id),planDetail:id=>move('plan',id),close:()=>$('dialog').close(),
 pick:()=>dialog('<div class="headrow"><h2>选择训练计划</h2>'+btn('close','关闭','tiny')+'</div><div class="choices">'+S.plans.map(p=>btn('start',esc(p.name),'ghost',p.id)).join('')+'</div>'),
 switchNext:()=>dialog('<div class="headrow"><h2>更换下次训练方案</h2>'+btn('close','关闭','tiny')+'</div><div class="choices">'+choiceButtons()+'</div>'),
 chooseNext:async id=>{
   if(!planBy(id))return;
   try{await api('save',{kind:'choice',rev:S.nextChoice?.rev||0,value:{id:'next',planId:id,token:uuid()}})}
   catch(e){if(e.status===409){$('dialog').close();await getState();render()}throw e}
   $('dialog').close();await getState();move('home');
 },
 connect:async()=>{const {links,configured}=await api('connect');dialog('<div class="headrow"><h2>连接手机</h2>'+btn('close','关闭','tiny')+'</div>'+(configured?'':'<p class="note">如果扫码后页面打不开，请先确认手机和电脑在同一局域网。若 Windows 仍拦截连接，可在电脑的「训练手记」文件夹运行「首次部署.cmd」。</p>')+'<p class="sub">安卓 App 里点「扫码配对」，对准下面的二维码。首次安装也可以用系统相机扫描。二维码和链接可访问你的训练数据，请仅在自己的设备上使用。</p>'+ (links.map(l=>'<details class="space" '+(l===links[0]?'open':'')+'><summary>'+esc(l.address)+'</summary><img class="qr" src="'+l.qr+'" alt="手机配对二维码"><p class="url">'+esc(l.url)+'</p></details>').join('')||'<p>未检测到局域网地址，请检查电脑网络。</p>')+'</div>')},
 schedule:async()=>{const planId=$('schedulePlan').value;if(!planId)return toast('请先选择训练方案');await api('save',{kind:'schedule',rev:displayedScheduleRev,value:{id:displayedSlot?.sourceId||chosenDate,planId,...(displayedSlot?displayedSlot.scheduledFor?{scheduledFor:displayedSlot.scheduledFor}:{}:{scheduledFor:chosenDate})}});await getState();render();toast('训练安排已保存')},
 startDate:()=>{const id=$('schedulePlan').value;if(id)startRecord(id,chosenDate);else toast('请先选择训练方案')}
});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-act]');if(!b||busy)return;const fn=actions[b.dataset.act];if(!fn)return;busy=true;try{await fn(b.dataset.id)}catch(err){showError(err.message||'操作失败，请重试。')}finally{busy=false}});
document.addEventListener('change',e=>{if(e.target.id==='schedulePlan')scheduleDirty=true;if(e.target.id==='scheduleDate'&&e.target.value){chosenDate=e.target.value;render()}});
async function boot(){
 try{const pair=new URLSearchParams(location.hash.slice(1)).get('pair');if(pair){pairingLink=location.href;await api('pair',{key:pair});history.replaceState(null,'',location.pathname)}await getState();render();initRestReminder()}
 catch(e){$('view').innerHTML='<section class="card"><h1>连接训练手记</h1><p class="sub">'+esc(e.message)+'</p>'+(isAndroidApp?btn('scanNative','扫码配对','btn'):'')+'</section>'}
}
window.addEventListener('focus',refresh);setInterval(refresh,12000);
