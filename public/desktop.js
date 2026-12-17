'use strict';
(()=>{
  const panel=document.createElement('div'),info=document.createElement('small'),button=document.createElement('button');
  panel.className='desktop-updates';button.type='button';button.className='tiny';
  panel.append(info,document.createTextNode(' '),button);
  document.getElementById('connection').after(panel);
  const messages={idle:'自动更新已开启',checking:'正在检查',downloading:'下载并验证中',waiting:'等待空闲后更新',
    installing:'正在安装',current:'已是最新版',installed:'更新完成',offline:'网络暂不可用，稍后重试',
    rejected:'更新校验失败，已保留原版',conflict:'检测到本地修改，暂缓更新',failed:'更新失败，请查看本机日志'};
  let initial,fetching=false,timer;
  async function refresh(check=false){
    if(fetching)return;
    clearTimeout(timer);fetching=true;
    let delay=60000;
    try{
      const r=await fetch('/api/desktop-update',check?{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}:{cache:'no-store'});
      if(!r.ok)throw Error();
      const s=await r.json();
      initial??=s.version;
      const changed=initial!==s.version;
      const busy=['checking','downloading','waiting','installing'].includes(s.phase);
      info.textContent='电脑端 '+s.version+' · '+(changed?'已更新，保存输入后刷新':s.enabled?messages[s.phase]:'手动更新');
      info.title=s.time?'最近状态更新 '+new Date(s.time).toLocaleString():'';
      button.hidden=!s.enabled||changed;button.textContent=busy?'更新中':'检查更新';button.disabled=busy;
      if(busy||check)delay=3000;
    }catch{info.textContent='正在连接电脑服务…';button.hidden=true;delay=5000}
    finally{fetching=false;timer=setTimeout(refresh,delay)}
  }
  button.onclick=()=>refresh(true);
  refresh();
})();
