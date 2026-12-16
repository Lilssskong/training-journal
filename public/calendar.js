'use strict';
function monthStart(date){return date.slice(0,7)+'-01'}
function changeMonth(n){
  const d=new Date(monthStart(chosenDate)+'T12:00:00');
  d.setMonth(d.getMonth()+n);
  chosenDate=dateStr(d);
  render();
}

function calendarBadge(id,logged,count=1,phase=null){
  const leg=id==='legs-b'?'B':id==='legs'&&phase?'A':'';
  return `<span class="cal-badge ${logged?'cal-log':'cal-plan'}" aria-hidden="true">${dayMark(id)}${leg?'<span class="leg-letter">'+leg+'</span>':''}${logged?'<i>✓</i>':''}${count>1?'<em>+'+(count-1)+'</em>':''}</span>`;
}
function scheduledPlan(slot){
  if(!slot)return null;
  const entry=slot.sessionId && S.sessions.find(s=>s.id===slot.sessionId);
  return entry?.target || planBy(slot.planId);
}
function slotAction(slot){
  return slot.sessionId && scheduledPlan(slot)?.name!==planBy(slot.planId)?.name
    ? ['session',slot.sessionId] : ['planDetail',slot.planId];
}
function monthCalendar(overview=false){
  const first=monthStart(chosenDate),firstDay=new Date(first+'T12:00:00');
  const title=firstDay.getFullYear()+' 年 '+(firstDay.getMonth()+1)+' 月';
  const before=(firstDay.getDay()+6)%7, gridStart=offset(first,-before);
  const monthLength=new Date(firstDay.getFullYear(),firstDay.getMonth()+1,0).getDate();
  const numCells=Math.ceil((before+monthLength)/7)*7;
  const byDate=new Map(), slots=new Map(S.schedule.map(s=>[s.id,s]));
  for(const s of allSessions()){
    if(!byDate.has(s.date))byDate.set(s.date,[]);
    byDate.get(s.date).push(s);
  }
  const cells=Array.from({length:numCells},(_,i)=>{
    const day=offset(gridStart,i),records=byDate.get(day)||[],slot=slots.get(day);
    const flags=[day.slice(0,7)!==first.slice(0,7)?'outside':'',day===chosenDate?'selected':'',day===today()?'istoday':''].join(' ');
    const label=[day,...records.map(s=>'已记 '+s.name),slot?'计划 '+scheduledPlan(slot).name:''].filter(Boolean).join('，');
    const badges=(records.length?calendarBadge(records[0].planId,true,records.length,records[0].target?.phase):'')+(slot?calendarBadge(slot.planId,false,1,scheduledPlan(slot)?.phase):'');
    return `<button type="button" class="cal-cell ${flags}" data-act="calDay" data-id="${day}" aria-label="${esc(label)}" aria-pressed="${chosenDate===day}"><b>${Number(day.slice(-2))}</b><span class="cal-events">${badges}</span></button>`;
  }).join('');
  const controls='<div class="cal-controls"><button type="button" data-act="calMonth" data-id="-1" aria-label="上月">‹</button>'+btn('calToday','今天','tiny')+'<button type="button" data-act="calMonth" data-id="1" aria-label="下月">›</button></div>';
  const types=[['chest','胸'],['back','背'],['legs','腿'],['rest','休']].map(([id,label])=>'<span>'+dayMark(id)+label+'</span>').join('');
  const legend='<div class="cal-legend"><div class="cal-types">'+types+'</div><div class="cal-key"><span><i class="key-plan"></i>计划</span><span><i class="key-log">✓</i>已记</span></div></div>';
  const grid='<div class="cal-grid">'+[...'一二三四五六日'].map(v=>'<span class="cal-weekday">'+v+'</span>').join('')+cells+'</div>';
  const slot=slots.get(chosenDate),records=byDate.get(chosenDate)||[];
  if(overview){
    const selected=scheduledPlan(slot);
    const [act,key]=slot?slotAction(slot):[];
    const summary=(selected?'<button class="listrow historyrow" data-act="'+act+'" data-id="'+esc(key)+'">'+disc(selected.id)+'<span class="grow"><small>当天计划</small><strong>'+esc(selected.name)+'</strong></span>›</button>':'')+records.map(sessionRow).join('');
    return '<section class="card calendar-card home-calendar"><div class="headrow"><h2>训练日历</h2>'+btn('nav','管理日程 →','tiny','calendar')+'</div><div class="cal-month"><strong>'+title+'</strong>'+controls+'</div>'+grid+legend+
      '<div class="cal-summary"><h3>'+chosenDate+'</h3>'+(summary||'<p class="empty">当天没有计划或记录。</p>')+'</div></section>';
  }
  return heading('训练日历',title,controls)+'<section class="card calendar-card">'+grid+legend+'</section>';
}
function calendarView(){
  const slot=S.schedule.find(s=>s.id===chosenDate),records=allSessions().filter(s=>s.date===chosenDate),selected=scheduledPlan(slot);
  const [act,key]=slot?slotAction(slot):[];
  displayedSlot=slot;displayedScheduleRev=slot?.rev||0;scheduleDirty=false;
  return monthCalendar()+
    '<section class="card section"><div class="headrow"><h2>'+chosenDate+'</h2><span class="tag">'+(chosenDate>today()?'未来安排':records.length?'已有记录':'当天安排')+'</span></div>'+
    '<h3>训练记录</h3>'+(records.map(sessionRow).join('')||'<p class="empty">'+(chosenDate>today()?'完成训练后，实绩会出现在这里。':'这一天没有已保存的记录。')+'</p>')+
    '<h3 class="space">当天计划</h3>'+(slot?'<div class="listrow">'+disc(slot.planId)+'<div class="grow"><strong>'+esc(selected.name)+'</strong><small>'+esc(selected.focus)+'</small></div>'+btn(act,act==='session'?'查看记录':'查看计划','tiny',key)+'</div>':'<p class="empty">尚未安排。</p>')+
    '<div class="toolbar">'+field('安排训练',scheduleSelect(slot))+btn('schedule','保存安排','btn')+
    (chosenDate<=today()?btn('startDate',records.length?'再记一次':'按此记录','ghost'):'')+'</div></section>';
}
Object.assign(actions,{
 calMonth:id=>changeMonth(Number(id)),calDay:day=>{chosenDate=day;render()},calToday:()=>{chosenDate=today();render()}
});

