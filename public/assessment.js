'use strict';
function reportView(){const n=S.sessions.filter(s=>s.date>=reportFrom&&s.date<=reportTo&&(s.planId!=='rest'||s.cardio)).length;
 return heading('TRAINING REVIEW','评估反馈')+'<section class="card"><h2>生成训练报告</h2><p class="sub">选择训练日期范围，把当时目标、逐组实绩和身体反馈整理给 Codex。</p><div class="fields">'+
 field('开始日期','<input id="reportFrom" type="date" value="'+reportFrom+'">')+field('结束日期','<input id="reportTo" type="date" value="'+reportTo+'">')+'</div><label><input type="checkbox" id="includeRef" '+(includeRef?'checked':'')+'> 附上补充背景（如有）</label>'+
 '<div class="actions">'+btn('writeReport','保存到电脑供评估','btn')+btn('download',isAndroidApp?'分享报告':'下载文本','ghost')+btn('copy','复制报告','ghost')+'</div></section>'+
 '<section class="card"><div class="headrow"><h2>报告预览</h2><span class="tag">'+n+' 次训练</span></div><textarea id="reportText" readonly class="result" aria-label="报告预览">'+esc(buildReport(S,reportFrom,reportTo,includeRef))+'</textarea></section>';
}
document.addEventListener('change',e=>{if(!['reportFrom','reportTo','includeRef'].includes(e.target.id))return;if(!$('reportFrom').value||!$('reportTo').value)return;
 reportFrom=$('reportFrom').value;reportTo=$('reportTo').value;includeRef=$('includeRef').checked;render()});
function checkReport(){if(reportFrom>reportTo)throw Error('开始日期须早于或等于结束日期。')}
Object.assign(actions,{
 writeReport:async()=>{checkReport();await api('report',{from:reportFrom,to:reportTo,background:includeRef});await getState();render();dialog('<div class="headrow"><h2>报告已存到电脑</h2>'+btn('close','关闭','tiny')+'</div><p>在这个健身项目的聊天里发一句：</p><p class="note">请读取当前项目「评估报告/最新训练反馈.txt」，评估我的训练，给出下一轮调整建议。</p><small>文件位置：训练手记 / 评估报告 / 最新训练反馈.txt</small>')},
 download:()=>{checkReport();if(isAndroidApp){TrainingHost.share($('reportText').value);return}const url=URL.createObjectURL(new Blob(['\uFEFF',$('reportText').value],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='训练评估_'+reportFrom+'_'+reportTo+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)},
 copy:async()=>{checkReport();if(isAndroidApp){TrainingHost.copy($('reportText').value);toast('报告已复制');return}const t=$('reportText');t.select();let copied=false;try{await navigator.clipboard.writeText(t.value);copied=true}catch{copied=document.execCommand('copy')}toast(copied?'报告已复制':'已选中报告，请使用系统复制')}
});
// The share card reads saved results only. Keep all drawing and export on this device.
function dailyShareEntry(date){
  const day=date||allSessions().find(s=>s.date<=today()&&cardHasResults(s))?.date;
  if(!day||!S.sessions.some(s=>s.date===day&&cardHasResults(s)))return '';
  const label=date?'分享当日训练':day===today()?'分享今日训练':'分享最近训练';
  const mark='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="5" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8 10.5l7-4M8 13.5l7 4"/></svg>';
  return btn('dailyCard',mark+'<strong>'+label+'</strong><span>'+esc(day)+'　›</span>','card-entry',day);
}
function cardHasResults(s){
  return s.cardio?.minutes>0||s.exercises?.some(e=>e.sets.some(t=>t.reps>0));
}
function cardNumber(n){
  return n!=null&&String(n).trim()!==''&&Number.isFinite(+n)?+n:null;
}
function cardWork(s){
  return (s.exercises||[]).map(e=>({
    name:movementName(e.name),unit:e.unit||'',count:countUnit(e),warm:e.name.includes('热身'),
    sets:e.sets.filter(t=>t.reps>0).map(t=>({load:cardNumber(t.load),reps:+t.reps,rir:cardNumber(t.rir)}))
  })).filter(e=>e.sets.length);
}
function cardLoad(e,n){
  if(usesBand(e)&&!n)return '弹力带';
  if(e.unit==='自重')return n?'自重 + '+n+' kg':'自重';
  return n==null?'':n+' '+e.unit;
}
function cardResults(e){
  const groups=[];
  for(const t of e.sets){
    let g=groups[groups.length-1];
    if(!g||g.load!==t.load||g.reps.length>=8){
      g={load:t.load,reps:[]};groups.push(g);
    }
    g.reps.push(t.reps);
  }
  return groups.map(({load,reps})=>{
    const weight=cardLoad(e,load);
    const same=reps.length>1&&reps.every(v=>v===reps[0]);
    return (weight?weight+' × ':'')+(same?reps[0]+' '+e.count+' × '+reps.length+' 组':reps.join(' / ')+' '+e.count);
  });
}
function cardInsight(e,prev,day){
  const sum=a=>a.sets.reduce((n,t)=>n+t.reps,0);
  const rir=e.sets[e.sets.length-1].rir;
  const label=e.name.replace(/正式组$/,'');
  const total=sum(e)+' '+e.count;
  const about=label+'  ·  '+e.sets.length+' 组共 '+total+(rir==null?'':'  ·  末组余力 '+rir+' 次');
  if(!prev){
    const same=e.sets.every(t=>t.load===e.sets[0].load&&t.reps===e.sets[0].reps);
    return [about,same&&e.sets.length>1?'各组完成量一致，可作为下次对照。':'首次记录这个动作，下次可对比表现。'];
  }
  const assisted=label.includes('辅助');
  const peak=a=>a.sets.some(t=>t.load==null)?null:(assisted?Math.min:Math.max)(...a.sets.map(t=>t.load));
  const now=peak(e),old=peak(prev),d=sum(e)-sum(prev);
  const base='对比 '+day.slice(5).replace('-','/')+'  ·  ';
  let note;
  if(now!=null&&old!=null&&now!==old){
    note=(assisted?'最低辅助量':'最高负重')+(now>old?'增加 ':'减少 ')+(+Math.abs(now-old).toFixed(2))+' '+(e.unit==='自重'?'kg':e.unit);
  }else if(e.sets.length===prev.sets.length&&e.sets.every((t,i)=>t.load===prev.sets[i].load&&(t.load!=null||e.unit==='自重'))){
    note='同负重、同组数，'+(d?'总计'+(d>0?'多 ':'少 ')+Math.abs(d)+' '+e.count:'总量持平');
    return [about,base+note];
  }else note='上次 '+prev.sets.length+' 组';
  return [about,base+note+'，'+(d?'共'+(d>0?'多 ':'少 ')+Math.abs(d)+' '+e.count:'完成量持平')];
}
function dailyCardData(day){
  const all=allSessions(),sessions=all.filter(s=>s.date===day&&cardHasResults(s)).reverse();
  if(!sessions.length)throw Error('当天还没有已保存的训练');
  const work=sessions.flatMap(s=>cardWork(s).map(e=>({...e,plan:s.planId})));
  const exercises=work.filter(e=>!e.warm),cardio=sessions.map(s=>s.cardio).filter(c=>c?.minutes>0);
  const minutes=+cardio.reduce((n,c)=>n+Number(c.minutes),0).toFixed(1);
  const sets=a=>a.reduce((n,e)=>n+e.sets.length,0);
  const warm=sets(work)-sets(exercises);
  const main=exercises.find(e=>/^(深蹲正式组|深蹲|平板杠铃卧推|卧推|辅助引体|引体向上)$/.test(e.name))||exercises[0];
  let insights;
  if(main){
    let previous,when;
    for(const s of all){
      if(s.date>=day||s.planId!==main.plan)continue;
      previous=cardWork(s).find(e=>e.name===main.name&&e.unit===main.unit&&e.count===main.count);
      if(previous){when=s.date;break}
    }
    insights=cardInsight(main,previous,when);
  }else if(cardio.length){
    const prev=all.find(s=>s.date<day&&s.cardio?.minutes>0&&s.cardio.name===cardio[0].name);
    insights=['有氧训练  ·  共 '+minutes+' 分钟',prev?'上次'+cardio[0].name+'完成 '+Number(prev.cardio.minutes)+' 分钟':'已记录 '+cardio.length+' 段有氧训练。'];
  }else insights=['热身  ·  共 '+warm+' 组','本日仅记录了热身，未计入正式组。'];
  const rows=(exercises.length||cardio.length?exercises:work).map(e=>[e.name.replace(/正式组$/,''),cardResults(e)]);
  for(const c of cardio){
    const info=[Number(c.minutes)+' 分钟'];
    if(isElliptical(c)&&(c.warmupMin||c.cooldownMin))info[0]+=' · '+cardioPhase(c);
    const metrics=cardioMetrics({...c,avgHr:null});
    for(let i=0;i<metrics.length;i+=2)info.push(metrics.slice(i,i+2).join('  ·  '));
    rows.push([c.name||'有氧',info]);
  }
  const stats=work.length?[[sets(exercises),'正式组'],[exercises.length,'力量动作'],[warm,'热身组']]:[[cardio.length,'有氧段数']];
  if(minutes)stats.push([minutes,'有氧 / 分钟']);
  return {day,title:sessions.length===1?sessions[0].name:'全天训练  ·  '+sessions.length+' 场',stats,insights,rows};
}
function drawDailyCard(canvas,data,page){
  const ctx=canvas.getContext('2d');
  const ink='#153e34',muted='#546e65',lime='#d5f687',ivory='#f8faf3';
  const font=(size,bold)=>{ctx.font=(bold?'700 ':'400 ')+size+'px "Segoe UI","Microsoft YaHei UI","PingFang SC",sans-serif'};
  const pages=[[]];
  let used=0;
  for(const [name,results] of data.rows){
    results.forEach((result,i)=>{
      const height=i&&used?66:102;
      if(used+height>940){pages.push([]);used=0}
      const continuation=i>0&&used>0;
      pages[pages.length-1].push({name:continuation?'':name,result,height:continuation?66:102});
      used+=continuation?66:102;
    });
  }
  const rows=pages[page],bottom=738+rows.reduce((n,row)=>n+row.height,0);
  canvas.width=1080;canvas.height=bottom+122;
  const box=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
  function line(str,x,y,size,color,bold=false,max=950,align='left'){
    font(size,bold);ctx.fillStyle=color;ctx.textAlign=align;
    let t=String(str);
    while(ctx.measureText(t).width>max&&size>28)font(--size,bold);
    if(ctx.measureText(t).width>max){
      while(t.length&&ctx.measureText(t+'…').width>max)t=t.slice(0,-1);
      t+='…';
    }
    ctx.fillText(t,x,y);
  }
  box(0,0,1080,canvas.height,ivory);
  box(0,0,1080,428,ink);
  ctx.save();ctx.beginPath();ctx.rect(0,0,1080,428);ctx.clip();ctx.translate(901,162);ctx.rotate(-.48);
  for(let k=-3;k<=3;k++)box(k*66-21,-300,42,600,'#1c493e');
  ctx.restore();
  box(64,62,44,9,lime);box(72,51,7,31,lime);box(94,51,7,31,lime);
  line('训练手记',128,79,33,lime,true);
  line(data.day.replaceAll('-','  /  '),1016,79,33,'#fff',true,480,'right');
  line(data.title,60,204,76,'#fff',true);
  box(64,250,952,2,'#417062');
  data.stats.forEach(([v,label],i)=>{
    const x=64+i*980/data.stats.length;
    line(v,x,342,70,lime,true,220);line(label,x,392,30,'#e4eee8');
  });
  box(56,475,968,170,'#e5f1d3');box(56,475,9,170,'#759b3c');
  line(data.insights[0],96,545,39,ink,true,902);
  line(data.insights[1],96,606,34,ink,false,902);
  line('动作明细',64,722,32,muted,true);
  line('完成记录',1016,722,32,muted,true,500,'right');
  let y=738;
  for(const row of rows){
    if(row.name)box(64,y,952,2,'#d7e1d5');
    y+=row.height;
    line(row.name,64,y-32,38,ink,true,395);
    line(row.result,1016,y-32,37,ink,false,row.name?541:950,'right');
  }
  box(64,bottom+6,952,3,ink);
  line('TRAINING  JOURNAL',64,bottom+79,28,muted,true);
  line(pages.length>1?'第 '+(page+1)+' / '+pages.length+' 张':'已完成训练',1016,bottom+79,29,muted,false,450,'right');
  return pages.length;
}
const nativeCardShare=()=>typeof window.TrainingHost?.shareWorkoutImage==='function';
function shareCardPage(page){
  const canvas=$('daily-image'),data=dailyCardData(canvas.dataset.day);
  const count=drawDailyCard(canvas,data,page);
  canvas.dataset.page=page;
  $('daily-pages').innerHTML=count===1?'':(page?btn('cardPage','上一张','tiny',page-1):'')+' <span>'+(page+1)+' / '+count+'</span> '+(page<count-1?btn('cardPage','下一张','tiny',page+1):'');
  $('daily-hint').textContent=(count>1?'每次分享当前一张。':'')+'图片不含体重、腰围、心率、不适反馈和备注。';
}
Object.assign(actions,{
  dailyCard(day){
    const controls=nativeCardShare()?btn('exportCard','分享到微信','btn','wechat')+btn('exportCard','更多','ghost','share'):
      (navigator.clipboard?.write&&window.ClipboardItem?btn('exportCard','复制图片','btn','copy'):'')+(navigator.canShare?.({files:[new File([''],'image.png',{type:'image/png'})]})?btn('exportCard','系统分享','ghost','share'):'');
    dialog('<div class="daily-preview"><div class="headrow"><h2>训练分享图</h2>'+btn('close','关闭','tiny')+'</div><div class="daily-scroll"><canvas id="daily-image" data-day="'+esc(day)+'" aria-label="当日训练分析预览"></canvas></div><div id="daily-pages"></div><div class="daily-buttons">'+controls+btn('exportCard','保存图片','ghost','save')+'</div><small id="daily-hint" role="status"></small></div>');
    shareCardPage(0);
  },
  cardPage(page){shareCardPage(+page);$('daily-image').parentElement.scrollTop=0},
  async exportCard(action){
    const canvas=$('daily-image'),hint=$('daily-hint');
    const filename='训练手记-'+canvas.dataset.day+'-'+(+canvas.dataset.page+1)+'.png';
    if(nativeCardShare()){
      window.TrainingHost.shareWorkoutImage(canvas.toDataURL('image/png').split(',')[1],action);return;
    }
    if(action==='save'){
      const a=document.createElement('a');a.download=filename;a.href=canvas.toDataURL('image/png');a.click();return;
    }
    try{
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(action==='copy'){
        await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
        hint.textContent='图片已复制，可以在微信聊天框粘贴。';
      }else await navigator.share({files:[new File([blob],filename,{type:'image/png'})]});
    }catch(e){
      if(e.name!=='AbortError')hint.textContent='当前浏览器无法完成操作，请保存图片后用微信发送。';
    }
  }
});
boot();

