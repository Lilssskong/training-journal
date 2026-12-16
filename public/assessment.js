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
boot();

