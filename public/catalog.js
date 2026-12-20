'use strict';
const exerciseLibrary = [
  ['辅助引体向上','背部','档'], ['胸托划船','背部','kg'],
  ['自由杠铃深蹲','腿部','kg'], ['坐姿腿弯举','腿部','磅'],
  ['臀推','臀部','kg'], ['提踵','小腿','kg'],
  ['器械髋外展','臀部','档'], ['器械髋内收','腿部','档'],
  ['热身 · 单腿三向点地（每侧）','腿部','自重',false,'轮'], ['自重提踵','小腿','自重'],
  ['弹力带侧向行走（每侧）','臀部','自重',false,'步'], ['扶持分腿蹲（每侧）','腿部','自重'],
  ['侧弓步（每侧）','腿部','自重'], ['单腿提踵（每侧）','小腿','自重'], ['山羊挺身','后侧链','自重'],
  ['鸟狗式（每侧）','核心','自重'],
  ['平板杠铃卧推','胸部','kg'], ['上斜器械推胸','胸部','kg'],
  ['热身 · 弹力带外旋','肩部','自重'], ['热身 · 弹力带拉开','背部','自重'],
  ['器械侧平举','肩部','kg'], ['后侧飞鸟','肩部','kg'], ['器械二头弯举','手臂','kg'],
  ['倒蹬（腿举机）','腿部','kg',true], ['肩上推举','肩部','kg',true]
].map(([name,group,unit,alternate=false,countUnit])=>({name,group,unit,alternate,countUnit}));

// Front and side views use the same 24-unit grid.
const trainingGlyphs = {
  elliptical:'M10 4a2 2 0 1 0 4 0 2 2 0 0 0-4 0 M11 7l-3 6 5 2-1 5 M10 9l6 2 2-4 M8 13l-4 5 M3 18h5 M10 20h6 M18 5l-2 15h5 M4 22h17',
  birdDog: 'M7 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M1 11h14l7-2 M8 11v8H6 M14 11v7h6 M4 21h16',
  bandPull: 'M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M2 9h20M2 7v5m20-5v5M3 12h18M9 9l1 12h4l1-12 M7 5H3l2-2M17 5h4l-2-2',
  rotation: 'M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M9 21V9h6v12 M9 9l-2 7-5-3m13-4 2 7 5-3 M2 13h20 M7 6Q2 6 2 10l-1-2m1 2 2-1 M17 6q5 0 5 4l1-2m-1 2-2-1',
  reach: 'M10 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M2 9h12 M8 7v7l-2 7h3 M8 14l6 2 3 4 M19 5v10m-2-8 2-2 2 2m-4 6 2 2 2-2m-5-3h6m-2-2 2 2-2 2',
  balance: 'M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M4 9h16 M12 7v7l-1 7h3 M12 14l5-2 1 5',
  hips: 'M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M9 8h6l-1 5h-4z M10 13l-5 3v5m9-8 5 3v5 M6 10H2l2-2m-2 2 2 2m14-2h4l-2-2m2 2-2 2',
  lunge: 'M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M12 7v7l-5 6H2m10-6h6v6h3 M8 9h8l-2 3m-6-3 2 3',
  rest: 'M20 4c-7 .2-14 2-14 9a6 6 0 0 0 6 6c6 0 8-7 8-15z M4 21 15 10',
  pullup: 'M2 3h20 M5 3v5l4 3 1 5-1 5m10-18v5l-4 3-1 5 1 5 M10 16h4 M14 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  row: 'M10 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M9 8l4 6-4 3H5l-2 4 M10 10l4 2 4-3h3 M14 8l-3 5m4-1 2 8m-3 0h6',
  squat: 'M13 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M3 8h16 M4 6v4m14-4v4 M10 8l-3 5 7 2-4 5h5 M12 8l2 3 2-3',
  legcurl: 'M9 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M7 7l2 6h7l1 3-3 4 M4 9l2 7h7 M7 16v5 M19 16a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  bridge: 'M6 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M5 13l7-3 5 1 2 7h3 M2 15h5m-4 0v4 M12 7v6m2-6v6',
  calf: 'M12 3l-1 5 2 4-3 6 4 1h5v-2l-4-2 1-5-1-7 M8 21h13 M4 15V8m-2 3 2-3 2 3',
  bench: 'M7 13a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M7 15h8l3 5h3 M9 14V7 M3 6h13 M4 4v4m11-4v4 M2 17h12m-10 0v4',
  incline: 'M9 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M8 11l4 5h5l2 5 M9 12l4-1 3-6 M14 4l5 2 M3 10l6 9h6m-5 0v3',
  lateral: 'M14 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M9 10l-4 1-3-2m13 1 4 1 3-2 M9 10l1 10h4l1-10 M2 7v4m20-4v4',
  fly: 'M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M9 14 5 9 2 5m13 9 4-5 3-4 M9 14l1 6h4l1-6 M2 3v5m20-5v5',
  curl: 'M10 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M8 7l1 8 5 2 2 5 M9 9l4 4 4-6 M14 6l5 2 M4 17h6m-5 0v4',
  legpress: 'M7 13a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M6 16l5 2 2-7 5-4 M16 4l5 5 M3 15l3 6h6 M12 20l9-9',
  overhead: 'M14 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M9 13l-4-4V4m10 9 4-4V4 M3 3h4m10 0h4 M9 13l1 7h4l1-7',
  walk: 'M16 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M13 8l-3 6 4 2 1 4 M12 9l4 3h4 M11 10l-4 2-2 3 M10 14l-4 6 M3 22l18-4'
};
const movementFamilies = [
  [/椭圆/, 'elliptical', 'rest'],
  [/鸟狗式/, 'birdDog', 'back'],
  [/弹力带外旋/, 'rotation', 'shoulder'], [/弹力带拉开/, 'bandPull', 'back'],
  [/引体/, 'pullup', 'back'], [/划船/, 'row', 'back'], [/深蹲/, 'squat', 'legs'],
  [/腿弯举/, 'legcurl', 'legs'], [/臀推/, 'bridge', 'legs'], [/提踵/, 'calf', 'legs'],
  [/髋外展|髋内收/, 'hips', 'legs'], [/三向点地/, 'reach', 'legs'], [/单腿站立/, 'balance', 'legs'], [/分腿蹲|弓步/, 'lunge', 'legs'],
  [/侧向行走/, 'walk', 'legs'], [/山羊挺身/, 'bridge', 'legs'],
  [/卧推/, 'bench', 'chest'], [/上斜.*推胸/, 'incline', 'chest'],
  [/侧平举/, 'lateral', 'shoulder'], [/飞鸟/, 'fly', 'shoulder'], [/二头弯举/, 'curl', 'arms'],
  [/倒蹬|腿举/, 'legpress', 'legs'], [/肩上推举/, 'overhead', 'shoulder'], [/爬坡|坡走/, 'walk', 'rest']
];
function trainingMark(key,tone){
  const shape=trainingGlyphs[key]||paths.lift;
  return '<span aria-hidden="true" class="training-mark tone-'+tone+'"><svg class="icon" viewBox="0 0 24 24"><path d="'+shape+'"/></svg></span>';
}
function exerciseMark(name){
  const match=movementFamilies.find(([pattern])=>pattern.test(name));
  return match?trainingMark(match[1],match[2]):trainingMark('lift','free');
}
function dayMark(id){
  id=String(id).replace(/^shared119-/,'');
  if(id==='legs-b')return trainingMark('squat','legs');
  const glyph={back:'pullup',chest:'bench',legs:'squat',rest:'rest'};
  return Object.hasOwn(glyph,id)?trainingMark(glyph[id],id):trainingMark('lift','free');
}

function libraryGroups(pick) {
  return [false,true].map(alternate=>{
    const rows=exerciseLibrary.filter(e=>e.alternate===alternate);
    const groups=[...new Set(rows.map(e=>e.group))];
    return '<section class="card"><div class="headrow"><h2>'+(alternate?'备选动作':'常用动作')+'</h2><small>'+rows.length+' 个动作</small></div>'+
      groups.map(group=>'<div class="planrow"><span class="tag">'+group+'</span><div class="choices">'+rows.filter(e=>e.group===group).map(e=>
        pick?btn('chooseExercise',exerciseMark(e.name)+esc(e.name),'pill',e.name):'<span class="library-name">'+exerciseMark(e.name)+esc(e.name)+'</span>').join('')+'</div></div>').join('')+'</section>';
  }).join('');
}
function libraryView(){return heading('EXERCISES','动作库',btn('freeSession','记录自由训练','btn'))+libraryGroups(false)}
function chooseForm(name='',unit='kg'){
  dialog('<div class="headrow"><h2>'+(page==='editor'?'添加计划动作':'追加实际动作')+'</h2>'+btn('close','关闭','tiny')+'</div><div class="fields">'+
    field('动作名称','<input id="extraName" maxlength="90" value="'+esc(name)+'">')+
    field('记录单位','<select id="extraUnit">'+units.map(u=>'<option '+(u===unit?'selected':'')+'>'+u+'</option>').join('')+'</select>')+'</div>'+
    '<div class="actions">'+btn('confirmEx','添加动作','btn')+btn('openLibrary','返回动作库','ghost')+'</div>');
}
Object.assign(actions,{
  freeSession:()=>{
    if(!draftAvailable())return;
    draft={id:uuid(),planId:'free',name:'自由训练',date:today(),rev:0,target:null,note:'',feedback:{},exercises:[]};
    persistDraft();move('record');actions.openLibrary();
  },
  openLibrary:()=>dialog('<div class="headrow"><h2>选择动作</h2>'+btn('close','关闭','tiny')+'</div>'+libraryGroups(true)+'<div class="actions">'+btn('customExercise','手动输入其他动作','ghost')+'</div>'),
  customExercise:()=>chooseForm(),
  chooseExercise:name=>{const e=exerciseLibrary.find(v=>v.name===name);if(e)chooseForm(e.name,e.unit)},
  confirmEx:()=>{
    const name=$('extraName').value.trim(),unit=$('extraUnit').value;
    const measure=exerciseLibrary.find(e=>e.name===name)?.countUnit;
    const quantity=measure?{countUnit:measure}:{};
    if((page==='editor'?editPlan:draft).exercises.length>=40){toast('每次最多可记录 40 个动作。');return}
    if(!name){$('extraName').focus();return}
    if(page==='editor'){
      const entry={name,unit,...quantity,rest:'',note:'',lines:''};
      const list=editPlan.exercises;
      if(list.length===1 && !list[0].name.trim() && !list[0].rest && !list[0].note && list[0].lines==='— × 8')list[0]=entry;
      else list.push(entry);
    }else if(page==='record'){
      draft.exercises.push({name,unit,...quantity,machine:'',sets:[]});$('dialog').close();openExercise(draft.exercises.length-1);return;
    }
    $('dialog').close();render();toast('已添加「'+name+'」');
  }
});

