'use strict';
// Pure rules: the LAN server, web, and offline WebView all use the same snapshots.
const TrainingRules=(()=>{
 const profiles={
   press:['chest','平板杠铃卧推','kg',4,'卧推'],
   squat:['legs','深蹲正式组','kg',3,'腿 A 深蹲'],
   speed:['legs-b','深蹲正式组','kg',2,'腿 B 深蹲'],
   chin:['back','辅助引体','档',5,'反手辅助引体']
 };
 const qualities=['正常','明显减速','动作变形','疼痛'];
 const number=x=>x==null||String(x).trim()===''||!Number.isFinite(+x)?null:+x;
 const rir=s=>number(s?.rir);
 const good=s=>!s.quality||s.quality===qualities[0];
 const unsafe=s=>['疼痛','动作变形'].includes(s.quality);
 const line=(load,reps)=>({load:String(load),reps:String(reps)});
 function option(plan,t){
   const key=Object.keys(profiles).find(k=>{
     const p=profiles[k];
     return p[0]===plan?.id?.replace(/^shared119-/,'')&&p[1]===t.name&&p[2]===t.unit;
   });
   if(key)return {key,label:profiles[key][4],groups:profiles[key][3]};
 }
 function mode(plan,t){
   const p=profiles[t?.adaptive];
   return Array.isArray(p)&&p[0]===plan?.id?.replace(/^shared119-/,'')&&p[1]===t.name&&p[2]===t.unit&&
     t.targets?.length===p[3]+1&&t.targets.every(x=>number(x.load)>0&&number(x.reps)>0)?t.adaptive:null;
 }
 function next(plan,t,e,index){
   const k=mode(plan,t);
   if(!k||e?.name!==t.name||e.unit!==t.unit)return null;
   const n=profiles[k][3],last=index===n+1,a=e.sets.filter(s=>s.index<index),s=a.find(s=>s.index===index-1);
   const r=rir(s),v=number(s?.reps),w=number(s?.load);
   const stop=(why,hard=false)=>({stop:true,hard,why});

   if(e.sets.some(unsafe))return stop(e.sets.some(x=>x.quality==='疼痛')?'出现疼痛，停止这个动作。':'动作已经变形，结束这个动作。',true);
   if(index>n+1)return stop('计划组已完成。');
   if(k==='chin'&&e.grip&&e.grip!=='反手')return stop('握法变化，暂停反手方案，可补记实际完成的组。');
   let {load,reps}=t.targets[index-1];
   let rest=k==='press'?[240,270,300,300,180][index-1]:k==='squat'?300:k==='speed'?210:240;
   let goal=k==='speed'?'2–4':k==='press'&&index===1?'2':'1–2';
   const make=(l,q,why)=>({...line(l,q),goal,rest,why,optional:last});
   if(e.ended)return stop('已手动结束这个动作。');
   if(!s)return make(load,reps,k==='chin'&&e.machine!==t.machine&&e.machine?'新器械先核对档位，首次记录不进阶。':k==='speed'?'主动快速起身，明显变慢就收组。':'按今天的计划开始，保持动作幅度。');
   if(v===0)return stop('上一组没有完成，先结束这个动作。');
   const slow=s.quality==='明显减速';
   if(k==='speed'&&(slow||r!==null&&r<2))return stop('速度或余力不足，保留体力做后续训练。');
   if(k!=='chin'&&w&&w<10)return stop('请核对上组重量，暂不递进。');
   if(k==='squat'&&r===0)return stop('上一组已无余力，结束深蹲。');
   if(k==='chin'&&last&&(r===null||r<2||slow))return stop('第 6 组仅在第 5 组动作稳定且余力至少 2 次时安排。');
   if(!w||v===null||r===null){
     if(last)return stop('动态组需要上一组的重量、次数和余力，未填时默认跳过。');
     if(slow)return stop('已明显减速，补填余力后再判断。');
     const safeLoad=w?(k==='chin'?Math.max(+load,w):Math.min(+load,w)):load;
     return make(safeLoad,v?Math.min(+reps,v):reps,'补填上组实绩与余力可调整建议，留空不加难度。');
   }
   const base=+t.targets[0].load;
   const reason='上组余力 '+r+' 次'+(slow?'，明显减速':'')+'。';
   if(k==='speed'){
     if(v<4)return stop('次数明显下降，结束速度训练。');
     return make(Math.min(+load,w),Math.min(+reps,r>=3?6:5),reason+'保持快速起身，不追加重量。');
   }
   if(k==='chin'){

     if(last)return make(w+10,7,reason+'可增加辅助补一组，也可以直接结束。');
     if((slow||r===0)&&v<=6){
       if(w>base&&w>=+load+10)return stop('增加辅助后仍然吃力，结束引体。');
       return make(Math.max(w+10,+load),6,reason+'增加辅助，保持完整幅度。');
     }
     if(v<5)return stop('未完成 5 次标准动作，先结束引体。');
     const easier=+load>w;
     const limit=slow||r===0?Math.max(5,v-1):easier?+reps:r<2?Math.min(7,v):v;
     return make(Math.max(w,+load),Math.min(+reps,limit),reason+(easier?'回到原辅助档。':'维持辅助，按余力控制次数。'));
   }
   if(v<4||w<=5)return stop('上一组完成量偏低，建议结束。');
   if(k==='squat'){
     if(last){
       if(w<base&&(r<2||slow))return stop('已减重且余力有限，结束深蹲。');
       if(+load===w&&w<base&&r>=2&&!slow)return make(w,+reps,reason+'按原重量完成这一组。');
       if(r>=2&&!slow&&w===base&&v>=5)return make(w,Math.min(v,+load===w?+reps:5),reason+'可再做一组同重量。');
       return make(Math.min(w,base-5),slow?5:6,reason+'减重收尾，动作变形就停。');
     }
     if(+load<w&&!slow&&r>=1&&v>=4)return make(+load,+reps,reason+'试重后回到原重量。');
     if(slow||r<2||v<5){
       if(w<base&&(+load>w||r<2))return stop('减重后仍然吃力，结束深蹲。');
       return make(Math.min(w-5,+load),5,reason+'提前减重，保持深度。');
     }
     return make(Math.min(+load,w),Math.min(+reps,v+Number(r>=3)),reason+'保持计划节奏。');
   }
   // Bench: back off only when warranted by performance, never re-escalate mid-session.
   if(last){
     if(r===0||slow){
       if(w<+load||v<5)return stop('减重后仍吃力，结束卧推。');
       return make(w-5,slow?6:7,reason+'充分恢复、有保护时再减重做，也可以结束。');
     }
     return make(w,Math.min(r>=2?7:6,r>=2?v:Math.max(4,v-1)),reason+'同重量收尾，至少留 1 次。');
   }
   if(r===0||slow){
     if(w<Math.min(base,+load))return stop('减重后仍然吃力，结束卧推。');
     return make(Math.min(w-5,+load),Math.min(6,+reps),reason+'提前减重，留足余力。');
   }
   return make(Math.min(w,+load),+load<w?+reps:Math.min(+reps,r<2?Math.min(6,v):v+Number(r>=3)),reason+'保持幅度，不强求次数。');
 }

 function historyPoint(session,k){
   const p=profiles[k], e=session.exercises.find(x=>x.name===p[1]&&x.unit===p[2]);
   if(!e?.sets?.length)return null;
   let sets=e.sets.slice().sort((a,b)=>a.index-b.index);
   const f=session.feedback||{};
   // Some older journals describe a change of grip in the notes instead of per-set metadata.
   if(k==='chin'&&!e.grip&&/第\s*1\s*组正手.*第\s*2.*改为反手/.test(session.note||'')){
     sets=sets.slice(1);
     if(!sets.length)return null;
   }
   const areas=k==='squat'||k==='speed'?['hip','hipNext','knee','back']:['shoulder'];
   const warning=areas.some(a=>f[a]?.trim()&&!/^(无不适|无痛|无|正常|都正常|没痛|0分?)$/.test(f[a].trim()));
   return {e,sets,session,warning:!!warning||sets.some(unsafe),target:session.target?.exercises?.find(x=>mode(session.target,x)===k)};
 }
 function progress(t,k,history,weights,day){
   const last=history[0], n=profiles[k][3], main=k==='squat'?4:n;
   let goal=t.targets.map(x=>({...x})),hint='';
   const work=last.sets.slice(0,main), w=+goal[0].load, tail=work.at(-1);
   const complete=(h,length)=>h&&h.sets.length>=length&&!h.warning&&h.sets.slice(0,length).every((s,i)=>
     s.index===i+1&&good(s)&&rir(s)!==null&&rir(s)>=1&&number(s.load)>0&&+s.reps>0);
   const full=(h,l,q,min)=>complete(h,main)&&h.sets.slice(0,main).every(s=>+s.load===l&&+s.reps>=q)&&rir(h.sets[main-1])>=min;
   const comparable=(a,b)=>a&&b&&a.sets.length>=n&&b.sets.length>=n&&
     (k!=='chin'||(a.e.grip===b.e.grip&&a.e.machine===b.e.machine))&&
     a.sets.slice(0,n).every((s,i)=>+s.load===+b.sets[i].load);
   const loss=(a,b)=>comparable(a,b)&&a.sets.slice(0,n).reduce((d,s,i)=>d+Number(b.sets[i].reps)-Number(s.reps),0)>=2;
   const decline=h=>h?.target&&h.sets.length>=n&&h.sets.slice(0,n).every((s,i)=>+s.load===+h.target.targets[i].load)&&
       h.sets.slice(0,n).reduce((a,s,i)=>a+(+s.reps)-Number(h.target.targets[i].reps),0)<=-2;
   const flat=(l,q,m)=>Array.from({length:m},()=>line(l,q));
   if(last.warning)return {goal,hint:'上次有不适或失稳记录，恢复后再练，暂不进阶。'};
   if((comparable(last,history[1])&&decline(last)&&decline(history[1]))||
      (loss(last,history[1])&&loss(history[1],history[2])))
     return {goal,hint:'连续两次明显下降，请检查恢复和训练量。'};
   if(k==='chin'){
     const current=weights.filter(x=>x.kg>0&&x.id<=day).sort((a,b)=>b.id.localeCompare(a.id))[0];
     const then=weights.filter(x=>x.kg>0&&x.id<=last.session.date).sort((a,b)=>b.id.localeCompare(a.id))[0];
     if(last.e.grip!=='反手'||(t.machine||'')!==(last.e.machine||''))return {goal,hint:'握法或器械变化，先建立同机反手记录。'};
     if(current&&then){
       hint='晨重 '+current.kg+' kg。';
       if(current.kg>then.kg*1.02)return {goal,hint:hint+'体重增加超过 2%，先维持辅助。'};
     }
   }
   const capRest=k==='chin'||k==='speed'?240:300;
   const longRest=h=>h?.sets.slice(0,(k==='speed'?3:main)-1).some(s=>number(s.restSeconds)>capRest+30);
   if(longRest(last))return {goal,hint:'组间休息比计划长，先按常规间歇复现。'};
   if(k==='chin'&&+goal[4].load>w&&(+work[0].load!==w||+work[0].reps<5||rir(work[0])===0))
     return {goal:[line(w+10,8),line(w+10,8),...flat(w+10,7,3),line(w+20,7)],hint:'先回原辅助档巩固。'};
   if(!complete(last,n))return {goal,hint:hint+'先稳定完成主力组并保留余力。'};
   if(k==='speed'){
     const ready=h=>complete(h,3)&&h.sets.slice(0,3).every(s=>+s.load===w&&+s.reps>=6&&rir(s)>=3);
     if(ready(last)&&ready(history[1])&&!longRest(history[1]))goal=flat(w+5,4,3);
     else if(complete(last,3)&&last.sets.slice(0,3).every((s,i)=>+s.load===w&&+s.reps>=+goal[i].reps&&rir(s)>=3))goal=flat(w,Math.min(6,+goal[0].reps+1),3);
     return {goal,hint:'优先速度，明显减速就结束。'};
   }
   const chin=k==='chin',press=k==='press';
   const q=press?7:6,cut=press?1:2;
   if(!chin&&!longRest(history[1])&&full(last,w,q,cut)&&full(history[1],w,q,cut)){
     goal=[line(w+5,4),...flat(w,6,3)];
     if(press)goal.push(line(w,5));
     return {goal,hint:'连续两练达标，首组试重，留足余力。'};
   }
   // Transition one set at a time. Compare against the original snapshot, not a lighter optional set.
   const old=goal.slice(0,main),level=old.filter(x=>+x.load===w).length;
   if(!chin&&full(last,w,q,cut)){
     goal.splice(0,4,...flat(w,q,4));
     return {goal,hint:'本次达标，按同样重量和次数再巩固一练。'};
   }
   if(k==='squat'&&level===3&&full(last,w,5,1)){
     goal=work.map(s=>line(w,Math.min(7,+s.reps)));
     return {goal,hint:'已完成四组同重量，先稳定次数。'};
   }
   if(chin&&level===main&&w>10&&work.every(s=>+s.load===w&&s.reps>=6)&&work.reduce((a,s)=>a+Number(s.reps),0)>=36){
     return {goal:[line(w-10,5),...flat(w,7,4),line(w+10,7)],hint:hint+'首组试少一档辅助，其余回原档。'};
   }
   if(!complete(last,main)||!work.every((s,i)=>+s.load===+old[i].load&&+s.reps>=(chin&&level<main&&i>=level?6:+old[i].reps))){
     return {goal,hint:hint+'保持目标，先保证动作质量。'};
   }
   if(level<main){
     const threshold=chin?6:5;
     const short=old.findIndex(x=>+x.load===w&&+x.reps<threshold);
     if(short>=0)goal[short]=line(w,+goal[short].reps+1);
     else if((k!=='squat'||rir(work[2])>=2)&&rir(tail)>=1)goal[level]=line(w,5);
     else if(k==='squat'&&+goal[0].reps<6&&rir(work[0])>=2)goal[0]=line(w,6);
   }else{
     const cap=chin?8:7;
     const i=old.findIndex((x,j)=>+x.reps<cap&&rir(work[j])>=2);
     if(i>=0)goal[i]=line(w,+goal[i].reps+1);
   }
   return {goal,hint};
 }
 function review(history,k){
   const n=profiles[k][3],a=history[0],b=history[1];
   if(!a)return '';
   const list=history.filter(h=>k!=='chin'||(h.e.machine===a.e.machine&&(h.e.grip||'反手')===(a.e.grip||'反手')));
   const values=list.map(h=>{
     const sets=h.sets.slice(0,n);
     const load=new Set(sets.map(x=>x.load)).size===1?sets[0]?.load+h.e.unit:'混合重量';
     return load+' · '+sets.reduce((s,x)=>s+Number(x.reps),0)+' 次';
   }).reverse();
   const reps='近 '+list.length+' 次训练（'+(k==='chin'?'主力':'前 ')+n+' 组） '+values.join(' → ');
   if(!b||!list.includes(b))return reps;
   const match=(k!=='chin'||(a.e.grip===b.e.grip))&&[a,b].every(h=>h.sets.length>=n&&h.sets.slice(0,n).every(s=>rir(s)!==null&&good(s))&&!h.warning)
     &&a.sets.slice(0,n).every((s,i)=>+s.load===+b.sets[i].load&&+s.reps===+b.sets[i].reps);
   const total=(h,key)=>h.sets.slice(0,n).reduce((sum,s)=>sum+Number(s[key]||0),0);
   if(match&&total(a,'rir')>total(b,'rir')&&total(a,'restSeconds')<=total(b,'restSeconds')+30)return reps+'。同重量同次数，余力增加，有进步。';
   return reps+'。结合重量、余力和休息判断。';
 }
 function sameTrack(plan,s){
   if(s.planId!==plan.id)return false;
   if(!plan.phase||plan.phase===s.target?.phase)return true;
   return plan.id==='legs'&&/^腿 A/.test(s.name)&&/^腿 A/.test(plan.name)&&s.target?.phase!=='build-up';
 }
 function plan(base,merged,sessions,day,weights=[]){
   let result=merged;
   for(const [i,t] of base.exercises.entries()){
     const k=mode(base,t);
     if(!k)continue;
     const hist=sessions.filter(s=>s.date<=day&&sameTrack(base,s))
       .slice().reverse().sort((a,b)=>b.date.localeCompare(a.date)).map(s=>historyPoint(s,k)).filter(Boolean).slice(0,3);
     const last=hist[0],same=last&&last.session.target?.rev===base.rev&&last.target;
     const prev=same?last.target:t;
     const {goal,hint}=same?progress(prev,k,hist,weights,day):{goal:t.targets,hint:''};
     const n=profiles[k][3];
     const ex={...t,targets:goal};
     if(k==='chin'&&last?.e.grip==='反手')ex.machine=last.e.machine||'';
     ex.review=review(hist,k);
     const summary=goal.slice(0,n).map(x=>x.load+'×'+x.reps).join(' / ');
     result={...result,focus:((k==='speed'?'纵跳、横移、启动优先。':'')+profiles[k][4]+' '+summary+'（'+t.unit+'），第 '+(n+1)+' 组动态调整。'+hint).slice(0,120),exercises:result.exercises.slice()};
     result.exercises[i]=ex;
   }
   return result;
 }
 function sessionReview(session,sessions){
   const target=session.target;
   const t=target?.exercises?.find(x=>mode(target,x));
   if(!t)return '';
   const rows=sessions.filter(s=>s.date<=session.date&&sameTrack(target,s));
   const todayIndex=rows.findIndex(s=>s.id===session.id);
   const before=rows.filter((s,i)=>s.date<session.date||i<todayIndex).reverse().sort((a,b)=>b.date.localeCompare(a.date));
   const point=historyPoint(session,t.adaptive);
   if(!point)return '';
   return review([point,...before.map(s=>historyPoint(s,t.adaptive)).filter(Boolean).slice(0,2)],t.adaptive);
 }
 return {option,mode,next,plan,qualities,rir,sessionReview};
})();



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

function planForDate(template,sessions,day,weights=[]){
  const last=lastSessionFor(sessions,template.id,day);
  const plan=TrainingRules.plan(template,planFromLast(template,last),sessions,day,weights);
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
    plans:templates.map(p=>planForDate(p,state.sessions,asOf,state.weights)),
    schedule:scheduleFor(base,state.sessions,asOf)};
}
if(typeof module!=='undefined')module.exports={TrainingRules,currentProgram,scheduleFor,planFromLast};
