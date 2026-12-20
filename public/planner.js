'use strict';

function shiftDate(date,days){
  const d=new Date(date+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
function scheduleFor(raw,sessions,asOf){
  const history=sessions.filter(s=>s.date<=asOf).slice().sort((a,b)=>a.date.localeCompare(b.date));
  const fixed=raw.slice().sort((a,b)=>a.id.localeCompare(b.id));
  const used=new Set(),result=[];
  let delay=0;
  function place(source){
    let due=source.scheduledFor || shiftDate(source.id,delay);
    const previous=result.at(-1);
    if(previous && due<=previous.id)due=shiftDate(previous.id,1);
    const match=history.find(s=>!used.has(s.id) && s.planId===source.planId &&
      s.date>=due && (s.scheduleKey?s.scheduleKey===source.id:true) &&
      (source.planId!=='rest'||s.date===due));
    const done=!!match || (source.planId==='rest' && due<asOf);
    const date=match?match.date:done||due>=asOf?due:asOf;
    if(match)used.add(match.id);
    delay=(Date.parse(date)-Date.parse(source.id))/86400000;
    result.push({...source,id:date,sourceId:source.id,done,...(match?{sessionId:match.id}:{})});
  }
  fixed.forEach(place);
  return result;
}

function movementName(name){return name==='辅助引体向上'?'辅助引体':name}
function exerciseTotals(exercise){
  return exercise.sets.reduce((sum,s)=>{
    sum.reps+=Number(s.reps);
    if(s.load!==''&&s.load!=null)sum.volume+=Number(s.load)*Number(s.reps);
    else sum.complete=false;
    return sum;
  },{reps:0,volume:0,complete:true});
}
function lastSessionFor(sessions,id,day){
  return sessions.reduce((last,s)=>s.planId===id && s.date<=day && (!last||last.date<=s.date)?s:last,null);
}
function targetMinimum(value){
  const match=String(value??'').trim().match(/^(\d+(?:\.\d+)?)(?:\s*[-–—~～至]\s*\d+(?:\.\d+)?)?$/);
  return match?Number(match[1]):null;
}
function keepStrongerSet(planned,completed,assisted){
  if(!planned)return completed;
  const before=targetMinimum(planned.load),after=targetMinimum(completed.load);
  // Keep load and repetitions together. A heavier set may have fewer reps.
  if(before!==null && after!==null && before!==after){
    const harder=assisted?after<before:after>before;
    return harder?completed:planned;
  }
  if(before!==null && after===null)return planned;
  const load=completed.load || planned.load;
  const reps=targetMinimum(completed.reps)>=targetMinimum(planned.reps)?completed.reps:planned.reps;
  return {load,reps};
}
function mergeExercises(base,entries){
  const result=base.slice(),used=new Set();
  for(const entry of entries){
    const matches=e=>e && e.unit===entry.unit && (e.countUnit||'次')===(entry.countUnit||'次') && movementName(e.name)===movementName(entry.name);
    let index=entry.targetIndex;
    if(!Number.isInteger(index) || used.has(index) || !matches(base[index])){
      index=base.findIndex((e,i)=>!used.has(i) && matches(e));
    }
    const planned=base[index];
    // A workout started offline before a substitution can still contain the retired exercise.
    if(!planned && base.some(e=>e.replaces===entry.name))continue;
    if(planned){
      used.add(index);
      if(planned.name.includes('热身'))continue;
    }
    const targets=planned?.targets.slice()||[];
    const assisted=movementName(entry.name)==='辅助引体';
    const sets=entry.sets || entry.targets;
    for(const [position,set] of sets.entries()){
      if(entry.sets && !(Number(set.reps)>0))continue;
      const i=(set.index??position+1)-1;
      const target={load:String(set.load??''),reps:String(set.reps)};
      targets[i]=keepStrongerSet(targets[i],target,assisted);
    }
    const merged=targets.filter(Boolean);
    if(planned)result[index]={...planned,targets:merged};
    else if(merged.length && result.length<40){
      const extra=entry.targets?entry:{name:entry.name,unit:entry.unit,...(entry.countUnit?{countUnit:entry.countUnit}:{}),rest:'',note:''};
      result.push({...extra,targets:merged});
    }
  }
  return result;
}
function ellipticalMinutes(plan,actual){
  const work=Number(actual.minutes)-Number(actual.warmupMin||0)-Number(actual.cooldownMin||0);
  return work+Number(plan.warmupMin||0)+Number(plan.cooldownMin||0);
}
function planForDate(template,sessions,day){
  const last=lastSessionFor(sessions,template.id,day);
  const plan=planFromLast(template,last);
  if(!/椭圆/.test(template.cardio?.name)||plan===template)return plan;
  // A skipped session or treadmill substitution must not reset the elliptical.
  const previous=lastSessionFor(sessions.filter(s=>s.cardio?.name===template.cardio.name),template.id,day);
  if(previous&&previous.target?.rev===template.rev){
    const c=previous.cardio,p=plan.cardio;
    p.minutes=Math.max(Number(p.minutes),ellipticalMinutes(p,c));
    if(c.resistance!=null&&c.resistance!=='')p.resistance=c.resistance;
    if(c.cadence!=null&&c.cadence!==''){
      p.cadence=c.cadence;p.cadenceUnit=c.cadenceUnit||'RPM';
    }
  }
  return plan;
}
function planFromLast(template,last){
  if(!last)return template;
  // Explicit changes, including removed movements and deloads, take priority.
  if(template.basedOn===last.id && template.basedOnRev===(last.rev||0))return template;
  // Editing feedback on a past phase must not raise the new phase's weights.
  if(template.phase && last.target?.phase!==template.phase)return template;
  const snapshot=last.target && (last.target.rev==null || last.target.rev===template.rev)?last.target:null;
  const previous=mergeExercises(template.exercises,snapshot?.exercises||[]);
  const plan={...template,exercises:mergeExercises(previous,last.exercises)};
  if(template.cardio){
    const cardio={...template.cardio};
    for(const prior of [snapshot?.cardio,last.cardio]){
      if(prior?.name!==cardio.name)continue;
      if(/椭圆/.test(cardio.name)){
        cardio.minutes=Math.max(Number(cardio.minutes),ellipticalMinutes(cardio,prior));
        continue;
      }
      cardio.minutes=Math.max(Number(cardio.minutes),Number(prior.minutes));
      // Keep the actual treadmill settings paired when speed and grade trade off.
      const settings=['inclinePct','speedKmh'].filter(key=>prior[key]!=null && prior[key]!=='');
      if(settings.some(key=>cardio[key]==null || Number(prior[key])>Number(cardio[key]))){
        for(const key of settings)cardio[key]=prior[key];
      }
    }
    plan.cardio=cardio;
  }
  return plan;
}
function currentProgram(state,asOf){
  const templates=state.planTemplates||state.plans,base=state.scheduleBase||state.schedule;
  return {...state,planTemplates:templates,scheduleBase:base,
    plans:templates.map(p=>planForDate(p,state.sessions,asOf)),
    schedule:scheduleFor(base,state.sessions,asOf)};
}
if(typeof module!=='undefined')module.exports={currentProgram,scheduleFor,planFromLast};
