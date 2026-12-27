// Board coordinates only. Neither the ink canvas nor the undo stack is
// involved in showing pointers. A quiet tab has no animation loop.
function createPresence(){
 const layer=el('pointerLayer'),bar=el('followBar')
 const roles={speaker:'讲解者',writer:'协作者',viewer:'旁观者',agent:'Agent'}
 const colors=['#106f60','#345abb','#ae4a25','#7343a0','#936000','#a62f64']
 const marks=new Map(),people=new Map()
 const read=k=>{try{return localStorage.getItem('coink-'+k)}catch{}}
 function save(k,value){try{localStorage.setItem('coink-'+k,value)}catch{}}
 let role=read('role'),visible=read('pointers')!=='off',broadcast=read('tap')!=='off'
 if(!['speaker','writer','viewer'].includes(role))role='writer'
 let me,watchers=false,watching=null,paused=null,target,frame,cameraTimer,cueTimer
 let samples=[],newPath=false
 let nextCamera=0,nextCue=0,lastTap=-Infinity,drawing=false
 const motion=matchMedia('(prefers-reduced-motion: reduce)')
 function suffix(p){
  const twin=p.slot&&[...people.values()].some(x=>x.id!==p.id&&x.name===p.name)
  return twin?' · '+p.slot:''
 }
 function display(p){return p.name+suffix(p)}
 function colorOf(p){return p.role==='agent'?'#7143b7':colors[(p.slot-1)%colors.length]}
 function drop(key){
  const mark=marks.get(key)
  if(!mark)return
  clearTimeout(mark.timer)
  mark.root.remove();mark.trail?.remove()
  marks.delete(key)
 }
 function clear(){
  for(const key of marks.keys())drop(key)
 }
 function locate(mark){
  const k=fitScale*zoom
  const x=viewport.width/2+dx+(mark.at[0]-canvas.width/2)*k
  const y=viewport.height/2+dy+(mark.at[1]-canvas.height/2)*k
  mark.root.style.transform='translate3d('+x+'px,'+y+'px,0)'
  mark.root.classList.toggle('leftLabel',x>viewport.width/2)
  mark.root.classList.toggle('belowLabel',y<44)
 }
 function show(p,points,laser){
  const key=p.id,at=points.at(-1),now=performance.now()
  let mark=marks.get(key)
  if(mark&&(!laser||!mark.laser||now-mark.time>350)){drop(key);mark=null}
  if(!mark){
   const root=document.createElement('div')
   root.className='cue '+p.role+(laser?' beam':'')
   root.style.setProperty('--accent',colorOf(p))
   root.dataset.peer=key
   if(p.id!==inkId){
    const tag=document.createElement('span')
    const name=document.createElement('b')
    name.textContent=p.name
    tag.append(name,suffix(p)+' · '+roles[p.role])
    root.append(tag)
   }
   layer.append(root)
   mark={root,laser,path:[]}
   marks.set(key,mark)
   if(laser){
    mark.trail=document.createElementNS('http://www.w3.org/2000/svg','polyline')
    mark.trail.setAttribute('stroke',colorOf(p))
    el('lightTrails').append(mark.trail)
   }
  }
  mark.time=now;mark.at=at
  if(laser){
   mark.path=mark.path.filter(r=>now-r.t<400)
   for(const xy of points)mark.path.push({xy,t:now})
   mark.path=mark.path.slice(-32)
   mark.trail.setAttribute('points',mark.path.map(r=>r.xy.join(',')).join(' '))
  }
  locate(mark)
  clearTimeout(mark.timer)
  mark.timer=setTimeout(()=>{
   mark.root.classList.add('fade')
   mark.trail?.classList.add('fade')
   mark.timer=setTimeout(()=>drop(key),260)
  },laser?640:960)
 }
 function write(type,at,extra){
  if(!ready||!page||ws.readyState!==WebSocket.OPEN||ws.bufferedAmount>32768)return false
  raw({type,at,...extra,page:page.id,revision:page.revision||0})
  return true
 }
 function flush(){
  cueTimer=null
  const now=performance.now()
  if(now<nextCue){cueTimer=setTimeout(flush,Math.ceil(nextCue-now));return}
  if(samples.length&&people.size>1&&write('cue',samples.at(-1),{laser:true,points:samples,first:newPath}))nextCue=now+48
  samples=[];newPath=false
 }
 function cue(pt,laser=false,first=false){
  const p=people.get(inkId)
  if(!p||(!laser&&(!broadcast||people.size<2)))return
  const now=performance.now()
  if(!laser&&now-lastTap<400)return
  const at=pt.slice(0,2)
  if(at[0]<0||at[1]<0||at[0]>canvas.width||at[1]>canvas.height)return
  if(laser){
   if(first){drop(inkId);samples=[];newPath=true}
   show(p,[at],true)
   if(people.size>1){
    if(samples.length>=8)samples.splice(1,1)
    samples.push(at)
    if(!cueTimer)flush()
   }
  }else if(now>=nextCue&&write('cue',at)){
   lastTap=now;nextCue=now+48
  }
 }
 function stopCamera(){
  clearTimeout(cameraTimer);cameraTimer=null
  if(frame){cancelAnimationFrame(frame);frame=0;finishView()}
  target=null
 }
 function publish(){
  cameraTimer=null
  if(!watchers||!viewport||!ready||!me?.share||me.follow)return
  const wait=nextCamera-performance.now()
  if(wait>0){cameraTimer=setTimeout(publish,Math.ceil(wait));return}
  const k=fitScale*zoom
  const clamp=(x,max)=>Math.max(0,Math.min(x,max))
  const at=[clamp(canvas.width/2-dx/k,canvas.width),clamp(canvas.height/2-dy/k,canvas.height)]
  if(write('camera',at))nextCamera=performance.now()+70
  else if(ws.readyState===WebSocket.OPEN)cameraTimer=setTimeout(publish,180)
 }
 function view(){
  for(const mark of marks.values())locate(mark)
  if(watchers&&!cameraTimer)publish()
 }
 function chase(){
  frame=0
  if(!watching||!target||pointer!=null||gesture||fingers.size||!ready)return
  const k=fitScale*zoom
  const x=(canvas.width/2-target[0])*k,y=(canvas.height/2-target[1])*k
  const done=motion.matches||Math.hypot(dx-x,dy-y)<.5
  dx=done?x:dx+(x-dx)*.27
  dy=done?y:dy+(y-dy)*.27
  anchors.startMoving();applyView(true)
  if(!done)frame=requestAnimationFrame(chase)
  else finishView()
 }
 let across=false,changing=false
 function checkPage(){
  if(!watching||!across||changing||!ready||pending.length||pointer!=null||gesture||fingers.size)return
  const p=people.get(watching)
  if(!p?.pageId||p.pageId===page?.id)return
  changing=true
  classroom.call('device',{op:'followPage',id:p.id,pageId:p.pageId}).catch(e=>{
   if(people.get(watching)?.pageId===p.pageId){leave(true);toast(e.message)}
  }).finally(()=>{changing=false;checkPage()})
 }
 function resume(){
  if(watching&&across)queueMicrotask(checkPage)
  if(!frame&&watching&&target&&!fingers.size&&pointer==null)frame=requestAnimationFrame(chase)
 }
 function updateBar(){
  const p=people.get(watching||paused)
  bar.hidden=!p
  if(!p)return
  const elsewhere=p.pageId&&p.pageId!==page?.id
  el('followMode').textContent=!watching?'回到跟随':elsewhere?p.document+' · 第 '+p.position+' 页':'跟随中'
  el('followAcross').hidden=!watching||!p.pageId
  el('followAcross').setAttribute('aria-pressed',String(across))
  el('followAcross').title=across?'关闭跨页跟随':'自动跟随对方翻页'
  el('followAcross').lastChild.textContent=elsewhere&&!across?'跟过去':'跨页'
  el('followName').textContent=display(p)
  bar.classList.toggle('paused',!watching)
  el('toggleFollow').title=watching?'暂停跟随，自由浏览':'回到跟随'
 }
 async function follow(id,cross=false){
  await classroom.call('device',{op:'follow',id,across:cross})
 }
 function leave(remember){
  const old=watching
  paused=remember?old:null
  watching=null
  stopCamera();updateBar()
  if(old&&ready)follow(null).catch(e=>toast(e.message))
 }
 function browse(){if(watching)leave(true)}
 click('toggleFollow',()=>watching?browse():follow(paused,across).catch(e=>toast(e.message)))
 click('followAcross',()=>follow(watching,!across).catch(e=>toast(e.message)))
 click('endFollow',()=>leave(false))
 function roster(rows){
  for(const key of marks.keys()){
   if(key.startsWith('agent:'))continue
   const p=rows.find(r=>r.id===key)
   if(!p||p.name!==people.get(key)?.name||p.role!==people.get(key)?.role||rows.length!==people.size)drop(key)
  }
  people.clear()
  for(const p of rows)people.set(p.id,p)
  me=people.get(inkId)
  if(!me)return
  if(role!==me.role){role=me.role;save('role',role)}
  if(me.follow!==watching){
   paused=watching&&!me.follow&&people.get(watching)?.share?watching:null
   if(watching&&!me.follow&&!paused)toast('对方已停止共享视角')
   stopCamera();watching=me.follow
  }
  if(watching)across=!!me.across
  if(people.get(watching)?.pageId!==page?.id)stopCamera()
  const old=people.get(paused)
  if(!old?.share||old.follow)paused=null
  watchers=rows.some(p=>p.follow===inkId)
  if(watchers&&!cameraTimer)publish()
  updateBar();checkPage()
  if(el('connections').open)center.refresh()
 }
 function receive(m){
  if(m.type==='room'){roster(m.people);return true}
  if(m.type!=='camera'&&m.type!=='cue')return false
  if(!ready||m.page!==page.id||m.revision!==(page.revision||0))return true
  if(m.type==='camera'){
   if(m.by===watching){target=m.at;resume()}
  }else if(visible&&!document.hidden){
   const p=m.agent?{id:'agent:'+m.agent,name:m.agent,role:'agent'}:people.get(m.by)
   if(p&&(m.first||m.agent))drop(p.id)
   if(p)show(p,m.points||[m.at],!!m.laser||m.points?.length>1)
  }
  return true
 }
 function reset(){
  clearTimeout(cueTimer);cueTimer=null;samples=[];newPath=false
  clear();stopCamera();drawing=false
  updateBar()
  el('lightTrails').setAttribute('viewBox','0 0 '+canvas.width+' '+canvas.height)
 }
 function disconnect(){
  watchers=changing=across=false;paused=watching=null;people.clear();me=null;reset()
 }
 return {view,receive,reset,disconnect,resume,browse,follow,display,colorOf,roles,cue,checkPage,
  pageReady(){updateBar();checkPage()},
  get changing(){return changing},
  hello:()=>({coop:1,role}),
  start(p){drawing=true;cue(p,true,true)},
  move(p){cue(p,true)},
  end(){drawing=false},
  get drawing(){return drawing},
  get visible(){return visible},
  get broadcast(){return broadcast},
  toggle(key,on){
   save(key,on?'on':'off')
   if(key==='tap')broadcast=on
   else{visible=on;if(!on)clear()}
  }
 }
}
