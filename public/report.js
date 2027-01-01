'use strict';
const reportRules=typeof module!=='undefined'?require('./planner').TrainingRules:TrainingRules;
function restMinutes(seconds){
  if(seconds==null || seconds==='')return '';
  return String(Number((Number(seconds)/60).toFixed(2)));
}
function setRecoveryText(set){
  const rir=set.rir==null || set.rir===''?'未评估':set.rir+' 次';
  const minutes=restMinutes(set.restSeconds);
  return '余力 '+rir+' · 休息 '+(minutes===''?'未记录':minutes+' MIN')+(set.quality?' · '+set.quality:'');
}
// Band exercises share the no-added-weight storage format with bodyweight exercises.
function usesBand(e){return e.unit==='自重' && e.name.includes('弹力带')}
function loadUnit(e){return usesBand(e)?'弹力带':e.unit}
function blankLoad(e,fallback='自选重量'){return e.unit==='自重'?loadUnit(e):fallback}
function countUnit(e){return ['秒','步','轮'].includes(e.countUnit)?e.countUnit:'次'}
function countLabel(e){return {次:'次数',秒:'时长',步:'步数',轮:'轮数'}[countUnit(e)]}
function bodyAreas(session){
  const areas=['shoulder','knee','back'];
  // Earlier records had no hip field. Never infer a response for those sessions.
  if(session.feedback?.hip!=null)areas.push('hip');
  return areas;
}
const feedbackLabels={weight:'训练记录体重（kg）',minutes:'时长（分钟）',condition:'当天状态',shoulder:'肩部感受',knee:'膝部感受',back:'腰背感受',hip:'训练时髋部感受',hipNext:'次晨髋部感受'};
function resolvedFeedback(session){return {...session.feedback}}
function feedbackText(session){
  const f=resolvedFeedback(session);
  return Object.entries(feedbackLabels).filter(([k])=>String(f[k]??'').trim()).map(([k,label])=>label+'：'+f[k]).join('；');
}
function cardioWithIncline(c){
  // Older treadmill logs sometimes stored only a percentage in the notes field.
  if(c && /爬坡|跑步机/.test(c.name) && c.inclinePct==null){
    const grade=String(c.details||'').trim().match(/^(\d+(?:\.\d+)?)\s*[%％]$/);
    if(grade && Number(grade[1])<=100)return {...c,inclinePct:Number(grade[1]),details:''};
  }
  return c;
}
function isElliptical(c){return /椭圆/.test(c?.name||'')}
function cardioPhase(c){
  if(!c.minutes)return '填写总时长后计算正式段';
  const work=Number(c.minutes)-Number(c.warmupMin||0)-Number(c.cooldownMin||0);
  return work>=0?'正式段 '+work+' MIN':'请检查总时长';
}
function cardioMetrics(c){
  const metrics=[];
  const add=(key,label,unit)=>{if(c[key]!=null&&c[key]!=='')metrics.push(label+c[key]+unit)};
  if(isElliptical(c)){
    add('resistance','阻力 ',' 档');add('rpe','RPE ','/10');
    add('cadence','',' '+(c.cadenceUnit||'RPM'));add('avgHr','平均心率 ',' 次/分');
  }else{
    add('inclinePct','坡度 ','%');add('speedKmh','速度 ',' KM/H');
  }
  return metrics;
}
function cardioText(cardio){
  const c=cardioWithIncline(cardio);
  const parts=[c.name,'共 '+c.minutes+' MIN'];
  if(isElliptical(c)&&(c.warmupMin!=null||c.cooldownMin!=null)){
    parts.push('热身 '+(c.warmupMin||0)+' MIN',cardioPhase(c),'放松 '+(c.cooldownMin||0)+' MIN');
  }
  parts.push(...cardioMetrics(c));
  if(c.details)parts.push(c.details);
  if(c.alternative)parts.push('备选 '+cardioText(c.alternative));
  return parts.join(' · ');
}
const weightProtocol='晨起空腹、排便后，裸体称重。腰围每次量同一位置。';
function morningText(w){
  return [w?.kg!=null?'体重 '+w.kg+' kg':'',w?.waistCm!=null?'腰围 '+w.waistCm+' cm':''].filter(Boolean).join(' · ');
}
function buildReport(state,from,to,background){
 const sessions=state.sessions.filter(s=>s.date>=from&&s.date<=to).sort((a,b)=>a.date.localeCompare(b.date));
 const out=['# 力量训练评估资料','',from+' 至 '+to,'共 '+sessions.filter(s=>s.planId!=='rest'||s.cardio).length+' 次训练，'+sessions.filter(s=>s.planId==='rest'&&!s.cardio).length+' 次休息记录。','',
 '请结合逐组实绩、当时目标、余力和身体感受，评估进展，并提出下一轮可执行的训练调整。未填写的身体感受按未知处理。','',
 '## 逐次训练（按训练日期）'];
 const targets=e=>e.targets.map(t=>(t.load?t.load+' '+e.unit:blankLoad(e))+' × '+t.reps+' '+countUnit(e)).join(' / ');
 for(const s of sessions){
   out.push('',s.date+'　'+s.name);
   const review=reportRules.sessionReview(s,state.sessions);if(review)out.push('动态进度 '+review);
   if(s.target){out.push('当次计划：'+s.target.focus);for(const e of s.target.exercises)out.push('  目标 '+e.name+'：'+targets(e)+(e.rest?'；休息 '+e.rest:''));}
   else out.push('当次计划快照未记录。');
   for(const e of s.exercises){out.push('实绩 '+e.name+(e.grip?' · '+e.grip:'')+(e.machine?'（器械：'+e.machine+'）':'')+'：'+e.sets.map(g=>'第'+g.index+'组 '+(g.load!==''?g.load+' '+e.unit:blankLoad(e,'重量未记'))+' × '+g.reps+' '+countUnit(e)+'，'+setRecoveryText(g)).join(' / ')+'，合计 '+e.sets.reduce((n,g)=>n+g.reps,0)+' '+countUnit(e)+'。')}
   if(s.target?.cardio)out.push('计划有氧：'+cardioText(s.target.cardio));
   if(s.cardio)out.push('实绩有氧：'+cardioText(s.cardio));
   const feedback=feedbackText(s);
   out.push('反馈：'+(feedback||'未填写'));if(s.note)out.push('备注：'+s.note);
 }
 if(!sessions.length)out.push('所选期间没有已保存的记录。');
 const weights=(state.weights||[]).filter(w=>w.id>=from && w.id<=to).sort((a,b)=>a.id.localeCompare(b.id));
 if(weights.length){
   out.push('','## 空腹体重与腰围',weightProtocol,...weights.map(w=>w.id+'　'+morningText(w)+(w.pending?'（待同步）':'')));
 }
 out.push('','## 当前计划库（供下一轮调整参考）');
 for(const p of state.plans){out.push('',p.name+'　'+p.focus);for(const e of p.exercises)out.push('  '+e.name+'：'+targets(e)+'；'+[e.rest,e.note].filter(Boolean).join('；'));if(p.cardio)out.push('  有氧：'+cardioText(p.cardio));if(p.note)out.push(p.note)}
 const schedule=state.schedule.filter(v=>v.id>=from && v.id<=to);
 if(schedule.length){out.push('','## 期间指定的训练安排');for(const v of schedule.sort((a,b)=>a.id.localeCompare(b.id)))out.push(v.id+' '+(state.sessions.find(s=>s.id===v.sessionId)?.name||state.plans.find(p=>p.id===v.planId)?.name||v.planId))}
 if(background){const r=state.reference,lines=[r.goal,r.body,r.equipment,r.reminder,...r.history].filter(Boolean);if(lines.length)out.push('','## 补充背景',...lines)}
 return out.join('\n');
}
if(typeof module!=='undefined')module.exports=buildReport;
