'use strict';
function isPairingCode(value) {
  if(value.length>512 || !/^http:\/\/\d+\.\d+\.\d+\.\d+:8765\/#pair=[a-f0-9]{64}$/.test(value))return false;
  const octets=value.slice(7).split(':')[0].split('.');
  if(!octets.every(o=>String(Number(o))===o && Number(o)<=255))return false;
  const [a,b]=octets.map(Number);
  return a===10 || (a===192 && b===168) || (a===172 && b>=16 && b<=31);
}

async function openPairScanner() {
  dialog('<div class="headrow"><h2>扫码配对</h2>'+btn('close','关闭','tiny')+'</div>'+
    '<p id="cameraHint" role="status">请将后置相机对准电脑「连接手机」里的二维码。</p>'+
    '<video id="pairPreview" class="pair-preview" muted playsinline autoplay></video>'+
    '<div class="actions">'+btn('manualPair','手动粘贴链接','ghost')+'</div>');
  const modal=$('dialog'),video=$('pairPreview'),hint=$('cameraHint');
  let stream,timer,stopped=false;
  const live=()=>!stopped && modal.open && video.isConnected;
  function stop(){
    stopped=true;
    clearTimeout(timer);
    if(stream)for(const t of stream.getTracks())t.stop();
    video.srcObject=null;
    document.removeEventListener('visibilitychange',onVisibility);
    modal.removeEventListener('close',stop);
  }
  function onVisibility(){if(document.hidden && stream && live())modal.close()}
  document.addEventListener('visibilitychange',onVisibility);
  modal.addEventListener('close',stop);
  try {
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
      facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}
    }});
    if(!live()){stop();return}
    video.srcObject=stream;
    await video.play();
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    function frame(){
      if(!live()){stop();return}
      if(video.readyState>=2 && video.videoWidth){
        const scale=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight));
        const w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale);
        if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h}
        ctx.drawImage(video,0,0,w,h);
        const pixels=ctx.getImageData(0,0,w,h);
        const code=jsQR(pixels.data,w,h,{inversionAttempts:'dontInvert'});
        if(code){
          if(isPairingCode(code.data)){
            stop();modal.close();TrainingHost.scanned(code.data);return;
          }
          hint.textContent='请扫描训练电脑「连接手机」中的配对码。';
        }
      }
      timer=setTimeout(()=>{try{frame()}catch(error){cameraError(error)}},180);
    }
    frame();
  }catch(error){cameraError(error)}
  function cameraError(error){
    if(!live()){stop();return}
    stop();video.hidden=true;
    if(error.name==='NotAllowedError'){
      hint.textContent='相机权限未开启。请在系统设置的「训练手记 → 权限」中允许使用相机，或粘贴配对链接。';
    }else{
      hint.textContent='当前无法读取相机画面。请关闭其他相机应用后重试，或粘贴配对链接。';
    }
  }
}
actions.scanNative=()=>{openPairScanner().catch(error=>showError(error.message))};
actions.manualPair=()=>{$('dialog').close();TrainingHost.pair()};

