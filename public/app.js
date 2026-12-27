const $=s=>document.querySelector(s), el=id=>document.getElementById(id)
const canvas=$('canvas'),sheet=el('sheet'),stage=el('stage'),input=el('chatInput')
// Ask for low latency on touch screens. Offscreen copies keep normal buffering.
const ctx=canvas.getContext('2d',{desynchronized:navigator.maxTouchPoints>0})||canvas.getContext('2d')
function icon(node,name){
 const i=node.tagName==='I'?node:document.createElement('i')
 i.style.setProperty('--icon','url(/icons/'+name+'.svg)')
 i.setAttribute('aria-hidden','true')
 if(i!==node)node.prepend(i)
 if(node.title&&!node.textContent.trim())node.setAttribute('aria-label',node.title)
}
document.querySelectorAll('[data-i]').forEach(n=>icon(n,n.dataset.i))
const click=(id,f)=>el(id).onclick=f
let toastTimer
function toast(t){el('toast').textContent=t;el('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el('toast').hidden=true,3200)}
const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
let page,index,host=false,ready=false,busy=false,ws,stroke,pointer,drag,remote={},historyMap={},pending=[]
let zoom=1,dx=0,dy=0,tool='pen',color='#243632',width=4,fingerInk=false
const fingers=new Map()
let touchTool=null,gesture=null,deferredTool=null
let penRect
let partial=false,diameter=36,rubbing=null
const historyFor=()=>historyMap[page.id]||(historyMap[page.id]={undo:[],redo:[],revision:page.revision||0})
function buttons(){
 for(const k of ['undo','redo']){
  const disabled=!page||!historyFor()[k].length
  if(el(k).disabled!==disabled)el(k).disabled=disabled
 }
 const disabled=!ready||sending||blocked()
 if(el('send').disabled!==disabled)el('send').disabled=disabled
}
function raw(m){ws.send(JSON.stringify(m))}
function send(m){
 if(!page)return
 m.page=page.id;m.revision=page.revision||0
 if(ready)raw(m)
 else toast('连接已断开，请稍后再试')
}
// The server orders finished strokes. Local edits remain visible above that
// list until acknowledged, even if a peer commits during our pen-up event.
let confirmed=[],inkId='',previewId='',sentPoints=0,previewTimer,previewFrame=0
function mergeInk(items,m){
 if(m.type==='remove')return items.filter(s=>s.id!==m.id)
 if(!items.some(s=>s.id===m.s.id))items.push(m.s)
 return items
}
function reconcileInk(){
 page.items=pending.reduce(mergeInk,confirmed.slice())
}
function commitInk(m){
 const op={...m,op:uid(),page:page.id,revision:page.revision||0}
 if(inkId||!ready)pending.push(op)
 if(ready&&ws.readyState===WebSocket.OPEN)raw(op)
}
// The midpoint curve at i is final as soon as i+1 arrives. Keep those
// segments on a transparent layer. Only the last half segment is provisional.
let previewLengths=new WeakMap(),recompose=false
const curves=document.createElement('canvas')
const curveCtx=curves.getContext('2d')
function extendCurve(s,from){
 if(curves.width!==canvas.width||curves.height!==canvas.height){
  curves.width=canvas.width;curves.height=canvas.height
 }
 const end=s.p.length-1
 if(from<end)draw(curveCtx,s,from,end)
 previewLengths.set(s,s.p.length)
}
function inkBounds(s,from=0){
 const pad=s.width*2+2
 let l=canvas.width,t=canvas.height,r=0,b=0
 for(let i=from;i<s.p.length;i++){
  const [x,y]=s.p[i]
  l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y)
 }
 l=Math.max(0,Math.floor(l-pad));t=Math.max(0,Math.floor(t-pad))
 const w=Math.min(canvas.width,Math.ceil(r+pad))-l,h=Math.min(canvas.height,Math.ceil(b+pad))-t
 return {l,t,w,h}
}
function drawTips(peers){
 // A peer can have a new packet waiting for the next animation frame.
 // Use its last rendered endpoint until the new segments are in the cache.
 for(const s of peers){
  const end=previewLengths.get(s)
  if(!end)continue
  if(end===s.p.length)draw(ctx,s,end-1)
  else{
   const tail=s.p.slice(Math.max(0,end-2),end)
   draw(ctx,{...s,p:tail},tail.length-1)
  }
 }
 if(stroke)draw(ctx,stroke,stroke.p.length-1)
}
function advanceInk(s){
 const count=previewLengths.get(s)||0
 if(count>=s.p.length)return
 const from=Math.max(0,count-1)
 extendCurve(s,from)
 const {l,t,w,h}=inkBounds(s,Math.max(0,from-1))
 if(w<=0||h<=0)return
 ctx.save()
 ctx.beginPath();ctx.rect(l,t,w,h);ctx.clip()
 ctx.clearRect(l,t,w,h)
 ctx.drawImage(base,l,t,w,h,l,t,w,h)
 ctx.drawImage(curves,l,t,w,h,l,t,w,h)
 drawTips(Object.values(remote))
 ctx.restore()
}
function updatePreview(reset=false){
 recompose||=reset
 if(previewFrame)return
 previewFrame=requestAnimationFrame(()=>{
  previewFrame=0
  if(recompose||rubbing||lasso.hasOverlay()){paint(true);return}
  for(const s of Object.values(remote))advanceInk(s)
 })
}
function publishPreview(){
 previewTimer=null
 if(!stroke||!ready||ws.readyState!==WebSocket.OPEN)return
 if(ws.bufferedAmount>128*1024){previewTimer=setTimeout(publishPreview,50);return}
 const from=inkId&&stroke.id===previewId?sentPoints:0
 if(from===stroke.p.length)return
 send({type:'preview',from,s:{...stroke,p:stroke.p.slice(from)}})
 previewId=stroke.id;sentPoints=stroke.p.length
}
function online(n){
 el('statusText').textContent=(internetClient?'外网 · ':'')+(n>1?n+' 台同步中':'已连接')
}
let indices=[],pageIds=[]
function resumePage(){
 if(page)return page.id
 return history.state?.coinkPage
}
const classroom=startClassroom()
const team=window.createPresence?.()
const center=connectionCenter()
const pairing=startPairing()
const navigatorPages=pageNavigator()
const lasso=lassoTool(()=>anchors.schedule())
const anchors=startAnchors()
const drafts=new Map(),viewByPage=new Map()
const internetClient=location.protocol==='https:'
let reconnects=0,reconnectTicket,loginKind
const passwordGate=startPasswordGate(password=>connect(password))
function connect(password){
 ws=new WebSocket((internetClient?'wss://':'ws://')+location.host)
 ws.onopen=()=>{
  raw({type:'hello',ink:2,pages:1,pageId:resumePage(),...team?.hello(),key:location.hash.slice(1),ticket:reconnectTicket,password,name:center.name})
  password=undefined
 }
 ws.onclose=e=>{
  if(quickWorkspace){
   quickWorkspace=null
   updateRecipients(classroom.agentNames().filter(n=>!classroom.paused(n)),false)
  }
  clearTimeout(previewTimer);previewTimer=null;previewId=''
  const wasConnected=ready
  anchors.disconnect();ready=false;team?.disconnect();classroom.disconnect();buttons();remote={};paint()
  const stopped=e.code===4003||e.code===4004
  el('status').classList.remove('ok')
  el('statusText').textContent=stopped?'等待连接':'重连中'
  center.disconnected(stopped)
  if(stopped){
   reconnectTicket=undefined
   if(e.code===4004&&internetClient){
    el('statusText').textContent='外网已关闭'
    passwordGate.show('ended',true)
   }else passwordGate.show(e.reason==='Leave'?JSON.stringify({kind:loginKind}):e.reason,wasConnected)
  }else if(!passwordGate.failed()){
   if(internetClient&&++reconnects>4)el('statusText').textContent='检查外网链接'
   setTimeout(connect,internetClient?Math.min(1300*reconnects,12000):1300)
  }
 }
 ws.onmessage=e=>{
  const m=JSON.parse(e.data)
  if(classroom.receive(m)||team?.receive(m))return
  if(m.type==='pairChanged'){pairing.refresh();return}
  if(m.type==='quickAccess'){
   quickWorkspace=m.workspace
   for(const opt of el('agentFilter').options)if(opt.value.startsWith('to:'))opt.textContent=agentOption(opt.value.slice(3))
   updateRecipients(classroom.agentNames().filter(n=>!classroom.paused(n)),false)
   toast(quickWorkspace?'已允许在本工作区直接提问':'电脑已撤销直接提问权限')
   return
  }
  if(m.type==='hello'){
   reconnects=0
   inkId=m.ink===2?m.id:''
   el('laser').hidden=!team||m.coop!==1
   loginKind=m.loginKind
   reconnectTicket=m.ticket
   passwordGate.close()
   host=m.host;el('pair').hidden=!host
   refreshMode()
   layout();return
  }
  if(m.type==='presence'){online(m.online);return}
  if(m.type==='preview'){
   if(m.page&&page?.id!==m.page||m.revision!==undefined&&m.revision!==(page?.revision||0))return
   const old=remote[m.by]
   if(!m.from)remote[m.by]=m.s
   else if(old?.id===m.s.id&&old.p.length===m.from)old.p.push(...m.s.p)
   updatePreview(!m.from&&!!old);return
  }
  if(m.type==='end'){
   if(remote[m.by]){delete remote[m.by];updatePreview(true)}
   return
  }
  if(m.type==='add'||m.type==='remove'){
   const previewed=m.type==='add'&&remote[m.by]?.id===m.s.id
   if(previewed)delete remote[m.by]
   if(m.by===inkId&&m.op){pending=pending.filter(op=>op.op!==m.op);if(!pending.length)team?.checkPage()}
   if(page?.id!==m.page||m.revision!==undefined&&m.revision!==(page?.revision||0))return
   const previous=page.items
   if(inkId){
    confirmed=mergeInk(confirmed,m)
    reconcileInk()
   }else page.items=mergeInk(page.items,m)
   if(inkId&&m.type==='add'){
    // Append to the cached layer unless simultaneous releases changed the order.
    const next=page.items
    if(next.length===previous.length&&next.every((s,i)=>s.id===previous[i].id)){
     if(previewed)updatePreview(true)
     refreshSelection();return
    }
    if(!m.s.artId&&next.length===previous.length+1&&next.at(-1).id===m.s.id&&previous.every((s,i)=>s.id===next[i].id)){
     draw(baseCtx,m.s);refreshSelection();finishInk(m.s);return
    }
   }
  }
  if(m.type==='state'){
   const joining=!ready
   const w=m.page.width||1600,h=m.page.height||1100
   const revision=m.page.revision||0
   if(historyMap[m.page.id]?.revision!==revision)delete historyMap[m.page.id]
   if(page?.id!==m.page.id||(page?.revision||0)!==revision){
    anchors.changedPage();lasso.clear()
    if(page)viewByPage.set(page.id,{zoom,dx,dy,revision:page.revision||0})
    const view=viewByPage.get(m.page.id)
    if(canvas.width!==w||canvas.height!==h){
     for(const layer of [canvas,base,mask]){layer.width=w;layer.height=h}
    }
    fingers.clear();gesture=touchTool=deferredTool=null
    rubbing=null;stroke=null;pointer=null;drag=null;remote={}
    tapStart=null;team?.reset()
    if(!team?.changing)zoom=1
    dx=dy=0
    if(view?.revision===revision&&!team?.changing)({zoom,dx,dy}=view)
    layout()
   }
   ready=true;page=m.page;index=m.index;busy=m.busy
   pageIds=m.pageIds||[]
   if(history.state?.coinkPage!==page.id)try{history.replaceState({...history.state,coinkPage:page.id},'')}catch{}
   confirmed=page.items.slice()
   if(pending.length){
    const saved=pending.length
    pending=pending.filter(op=>op.page===page.id&&op.revision===revision)
    if(pending.length!==saved)toast('页面已变化，请检查上一页笔迹')
    reconcileInk()
    if(joining)for(const op of pending)raw(op)
    if(!inkId)pending=[]
   }
   if(joining&&stroke)publishPreview()
   el('status').classList.add('ok')
   online(m.online)
   pairing.update(m.internet)
   indices=m.indices||Array.from({length:m.count},(_,i)=>i)
   const position=indices.indexOf(index)
   el('count').title='管理页面 · '+(page.name||'第 '+(position+1)+' 页')+' · '+w+' × '+h
   el('countText').textContent=(position+1)+' / '+indices.length
   el('prev').disabled=position<=0;el('next').disabled=position===indices.length-1
   el('chatPage').textContent=(page.answer?classroom.manuscriptName(page.answer):'自由画板')+' · '+(page.name||'第 '+(position+1)+' 页')
   classroom.update(indices.length);center.update();navigatorPages.update();lasso.redraw();anchors.update()
   syncDraft();classroom.showBusy(busy);team?.pageReady()
  }
  if(m.type==='add'||m.type==='remove')refreshSelection()
  paint()
 }
}
const base=document.createElement('canvas')
base.width=canvas.width;base.height=canvas.height
const baseCtx=base.getContext('2d')
function paint(reuse=false){
 recompose=false
 if(!reuse){
  baseCtx.clearRect(0,0,canvas.width,canvas.height)
  if(page)visibleItems(page).forEach(s=>draw(baseCtx,s))
 }
 ctx.clearRect(0,0,canvas.width,canvas.height)
 ctx.drawImage(base,0,0)
 previewLengths=new WeakMap()
 curveCtx.clearRect(0,0,curves.width,curves.height)
 const peers=Object.values(remote)
 if(stroke||peers.length){
  for(const s of peers)extendCurve(s,0)
  if(stroke)extendCurve(stroke,0)
  ctx.drawImage(curves,0,0)
  drawTips(peers)
 }
 if(rubbing)previewRub()
 lasso.paintOverlay()
}
// Ink receipts do not move fixed pins. A live lasso may gain or lose members.
function refreshSelection(){if(lasso.draft())anchors.schedule()}
// The single-writer preview is already complete. Commit its pixels once
// without ever clearing or reinterpreting the visible stroke at pen-up.
function keepVisibleInk(s){
 if(s.type!=='pen'||previewLengths.get(s)!==s.p.length||stroke||rubbing||recompose||
    Object.keys(remote).length||lasso.hasOverlay())return false
 previewLengths.delete(s)
 const {l,t,w,h}=inkBounds(s)
 if(w>0&&h>0){
  baseCtx.clearRect(l,t,w,h)
  baseCtx.drawImage(canvas,l,t,w,h,l,t,w,h)
  curveCtx.clearRect(l,t,w,h)
 }
 return true
}
function finishInk(s){
 if(s?.type!=='pen'||stroke||rubbing||recompose||Object.keys(remote).length||lasso.hasOverlay()){
  paint(true);return
 }
 const {l,t,w,h}=inkBounds(s)
 if(w<=0||h<=0)return
 curveCtx.clearRect(l,t,w,h)
 ctx.clearRect(l,t,w,h)
 ctx.drawImage(base,l,t,w,h,l,t,w,h)
}
let viewport,fitScale,viewFrame=0,wheelEnd,lastZoomLabel
function applyView(moving){
 penRect=null
 const k=fitScale*zoom
 const limitX=(canvas.width*k+viewport.width)/2-80,limitY=(canvas.height*k+viewport.height)/2-80
 dx=Math.min(limitX,Math.max(-limitX,dx));dy=Math.min(limitY,Math.max(-limitY,dy))
 sheet.style.transform='translate3d('+dx+'px,'+dy+'px,0) scale('+zoom+')'
 const label=Math.round(zoom*100)+'%'
 if(label!==lastZoomLabel)el('zoom').textContent=lastZoomLabel=label
 team?.view()
 if(moving)anchors.movePaper(viewport,viewport.x+(viewport.width-canvas.width*k)/2+dx,viewport.y+(viewport.height-canvas.height*k)/2+dy,k)
}
function finishView(){
 if(viewFrame){cancelAnimationFrame(viewFrame);viewFrame=0;applyView(true)}
 anchors.settlePaper()
}
function queueView(){
 anchors.startMoving()
 if(!viewFrame)viewFrame=requestAnimationFrame(()=>{viewFrame=0;applyView(true)})
}
function layout(){
 if(viewFrame){cancelAnimationFrame(viewFrame);viewFrame=0}
 anchors.settlePaper()
 viewport=stage.getBoundingClientRect()
 fitScale=Math.min(viewport.width/canvas.width,viewport.height/canvas.height)
 sheet.style.width=canvas.width*fitScale+'px';sheet.style.height=canvas.height*fitScale+'px'
 applyView(false)
 team?.resume()
 anchors.schedule()
}
new ResizeObserver(layout).observe(stage)
function moveView(from,to,f,continuous=false){
 const x=viewport.left+viewport.width/2,y=viewport.top+viewport.height/2
 if(from.x!==to.x||from.y!==to.y||f!==1&&(from.x!==x||from.y!==y))team?.browse()
 const next=Math.max(.4,Math.min(6,zoom*f))
 dx=to.x-x-(from.x-x-dx)*next/zoom
 dy=to.y-y-(from.y-y-dy)*next/zoom
 zoom=next
 if(continuous)queueView()
 else layout()
}
function magnify(f){
 const r=stage.getBoundingClientRect(),center={x:r.left+r.width/2,y:r.top+r.height/2}
 moveView(center,center,f)
}
click('plus',()=>magnify(1.25));click('minus',()=>magnify(.8));click('zoom',()=>{team?.browse();zoom=1;dx=dy=0;layout()})
stage.onwheel=e=>{
 e.preventDefault()
 if(pointer!==null)return
 const p={x:e.clientX,y:e.clientY}
 moveView(p,p,Math.exp(-Math.max(-150,Math.min(150,e.deltaY*(e.deltaMode?32:1)))*.002),true)
 clearTimeout(wheelEnd);wheelEnd=setTimeout(finishView,100)
}
click('grid',()=>sheet.className=sheet.className===''?'lines':sheet.className==='lines'?'blank':'')
let fingerLasso=true,fingerLaser=true
const useFinger=()=>tool==='lasso'?fingerLasso:tool==='laser'?fingerLaser:fingerInk
function refreshFinger(){
 el('stylus').classList.toggle('active',useFinger()&&tool!=='hand')
 $('#stylus span').textContent=tool==='hand'||!useFinger()?'单指移动':tool==='lasso'?'单指圈选':tool==='laser'?'单指指示':'单指书写'
 $('#stylus i').style.setProperty('--icon',tool==='laser'&&fingerLaser?'url(/icons/laser.svg)':tool==='lasso'&&fingerLasso?'url(/icons/lasso.svg)':'url(/icons/hand.svg)')
}
click('stylus',()=>{
 if(tool==='laser')fingerLaser=!fingerLaser
 else if(tool==='lasso')fingerLasso=!fingerLasso
 else fingerInk=!fingerInk
 refreshFinger()
 toast($('#stylus span').textContent+'，双指移动或缩放')
})
function turnPage(step){
 if(pointer!=null||pending.length)return toast('请等当前笔迹保存后再翻页')
 const pos=indices.indexOf(index)+step
 send(step?{type:'goto',target:pageIds[pos],index:indices[pos]}:{type:'new'})
}
click('prev',()=>turnPage(-1));click('next',()=>turnPage(1));click('add',()=>turnPage(0))
const tools=['pen','eraser','text','hand','lasso','laser']
function select(t){
 if(t==='laser'&&el('laser').hidden)return
 if(t!=='lasso'){lasso.clear();anchors.resetPins()}
 tool=t;refreshFinger()
 document.body.classList.toggle('selectingInk',t==='lasso')
 anchors.schedule()
 tools.forEach(k=>el(k).classList.toggle('active',k===t))
 el('eraseOptions').hidden=true
 canvas.style.cursor=t==='hand'?'grab':t==='text'?'text':'crosshair'
}
function eraserState(){
 el('whole').classList.toggle('active',!partial)
 el('partial').classList.toggle('active',partial)
 el('eraser').classList.toggle('partial',partial)
 el('eraser').style.setProperty('--dot',Math.round(4+diameter/12)+'px')
 el('eraser').title=(partial?'局部':'整笔')+'擦除 · '+diameter+'，再次点击调整'
 el('diameterValue').textContent=diameter
 el('diameter').value=diameter
}
for(const mode of ['whole','partial'])click(mode,()=>{partial=mode==='partial';eraserState()})
el('diameter').oninput=e=>{diameter=Number(e.target.value);eraserState()}
eraserState()
tools.forEach(t=>click(t,()=>{
 if(t==='eraser'&&tool===t){
  const menu=el('eraseOptions')
  menu.hidden=!menu.hidden
  const r=el('eraser').getBoundingClientRect()
  menu.style.left=Math.max(6,Math.min(stage.parentElement.clientWidth-254,r.left-stage.parentElement.getBoundingClientRect().left-22))+'px'
 }else select(t)
}))
document.addEventListener('pointerdown',e=>{if(!el('eraseOptions').hidden&&!e.target.closest('#eraser,#eraseOptions'))el('eraseOptions').hidden=true})
for(let c of [color,'#197c68','#4477da','#e66455','#f3ae39']){
 const b=document.createElement('button');b.style.setProperty('--c',c)
 b.title=c;b.onclick=()=>{color=c;$('.picked')?.classList.remove('picked');b.className='picked';if(tool!=='text')select('pen')}
 el('colors').append(b);if(c===color)b.className='picked'
}
click('size',()=>{width=({2:4,4:8,8:14,14:2})[width];$('#size span').style.width=$('#size span').style.height=width+'px';toast('笔粗 '+width+' px')})
function apply(op){edit(op.add?[]:[op.s],op.add?[op.s]:[])}
function edit(remove,insert,record=true){
 const ids=new Set(remove.map(s=>s.id))
 page.items=page.items.filter(s=>!ids.has(s.id)).concat(insert)
 if(record){historyFor().undo.push({remove,insert});historyFor().redo=[]}
 const ops=remove.map(s=>({type:'remove',id:s.id})).concat(insert.map(s=>({type:'add',s})))
 for(const m of ops)commitInk(m)
 if(!remove.length&&!insert.some(s=>s.artId)){
  if(insert.length!==1||!keepVisibleInk(insert[0])){
   for(const s of insert)draw(baseCtx,s)
   finishInk(insert.length===1?insert[0]:null)
  }
 }else paint()
 buttons()
}
for(let k of ['undo','redo'])click(k,()=>{
 let h=historyFor(),op=h[k].pop()
 if(!op)return
 if(op.token)return lasso.replay(op,k,h)
 lasso.clear()
 h[k==='undo'?'redo':'undo'].push(op)
 if(k==='undo')edit(op.insert,op.remove,false)
 else edit(op.remove,op.insert,false)
})
window.onkeydown=e=>{
 if(e.target.matches('input,textarea,select')||$('dialog[open]')||e.isComposing)return
 if(e.defaultPrevented)return
 if(e.ctrlKey&&e.key==='z')el(e.shiftKey?'redo':'undo').click()
 else if(!e.ctrlKey&&!e.altKey&&'pethli'.includes(e.key))select(tools['pethli'.indexOf(e.key)])
}
function point(e,r=canvas.getBoundingClientRect()){
 const f=canvas.width/r.width
 return [Math.round((e.clientX-r.left)*f*10)/10,Math.round((e.clientY-r.top)*canvas.height/r.height*10)/10,e.pointerType==='pen'&&e.pressure?Math.round((.45+e.pressure*1.1)*100)/100:1]
}
const mask=document.createElement('canvas')
mask.width=canvas.width;mask.height=canvas.height
const maskCtx=mask.getContext('2d',{willReadFrequently:true})
function beginRub(p){
 maskCtx.clearRect(0,0,canvas.width,canvas.height)
 rubbing={partial,diameter,last:p,removed:new Set()}
 rub(p)
}
function rub(p){
 const r=rubbing,prev=r.last
 maskCtx.lineCap='round';maskCtx.lineWidth=r.diameter
 maskCtx.beginPath();maskCtx.moveTo(prev[0],prev[1]);maskCtx.lineTo(p[0]+.001,p[1]);maskCtx.stroke()
 r.last=p
 if(!r.partial){
  const pad=r.diameter/2+16
  const left=Math.max(0,Math.floor(Math.min(prev[0],p[0])-pad)),top=Math.max(0,Math.floor(Math.min(prev[1],p[1])-pad))
  const right=Math.min(canvas.width,Math.ceil(Math.max(prev[0],p[0])+pad)),bottom=Math.min(canvas.height,Math.ceil(Math.max(prev[1],p[1])+pad))
  if(right>left&&bottom>top){
   const hit=maskHit(left,top,right,bottom)
   for(const s of visibleItems(page)){
    if(r.removed.has(s.id))continue
    if(s.type==='text'){
     const [[a,b]]=s.p,lines=s.text.split('\n'),scale=s.textScale||1
     if(p[0]>=a-6&&p[0]<a+26*scale*Math.max(...lines.map(l=>l.length))&&p[1]>b-30*scale&&p[1]<b+32*scale*(lines.length-1)+8)r.removed.add(s.id)
    }else if(splitInk(s,hit,true))r.removed.add(s.id)
   }
  }
 }
 paint(true)
}
function previewRub(){
 const {partial,diameter,last:[x,y],removed}=rubbing
 ctx.save()
 if(partial){
  ctx.globalCompositeOperation='destination-out'
  ctx.drawImage(mask,0,0)
  ctx.globalCompositeOperation='source-over'
  for(const s of visibleItems(page))if(s.type==='text')draw(ctx,s)
 }else if(removed.size){
  ctx.clearRect(0,0,canvas.width,canvas.height)
  for(const s of visibleItems(page))if(!removed.has(s.id))draw(ctx,s)
  Object.values(remote).forEach(s=>draw(ctx,s))
 }
 ctx.strokeStyle='#167466';ctx.lineWidth=2
 ctx.beginPath();ctx.arc(x,y,diameter/2,0,Math.PI*2);ctx.stroke()
 ctx.restore()
}
function maskHit(left,top,right,bottom){
 const w=right-left,bytes=maskCtx.getImageData(left,top,w,bottom-top).data
 return (x,y)=>x>=left&&x<right&&y>=top&&y<bottom&&bytes[4*((Math.floor(y)-top)*w+Math.floor(x)-left)+3]>100
}
// Sample even sparse lines, preserving pressure. Keep original data for unaffected strokes.
function splitInk(s,hit,whole){
 let cut=false,part=[],pieces=[]
 const keep=()=>{if(part.length){pieces.push({...s,id:uid(),p:part});part=[]}}
 for(let i=0;i<s.p.length;i++){
  const b=s.p[i],a=s.p[i-1]||b
  const steps=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/2))
  for(let j=1;j<=steps;j++){
   const t=j/steps,x=a[0]+(b[0]-a[0])*t,y=a[1]+(b[1]-a[1])*t
   if(hit(x,y)){
    if(whole)return true
    cut=true;keep()
   }else if(!whole){
    part.push(j===steps?b:[x,y,a[2]+(b[2]-a[2])*t])
    if(part.length===12000)keep()
   }
  }
 }
 if(!cut)return null
 keep();return pieces
}
function finishRub(){
 const {partial,removed}=rubbing
 rubbing=null
 const insert=[],remove=[]
 const hit=partial&&maskHit(0,0,canvas.width,canvas.height)
 for(const s of visibleItems(page)){
  if(!partial){if(removed.has(s.id))remove.push(s);continue}
  if(s.type!=='pen')continue
  const pieces=splitInk(s,hit,false)
  if(pieces){remove.push(s);insert.push(...pieces)}
 }
 if(remove.length)edit(remove,insert)
 else paint(true)
}
function measureGesture(){
 const [a,b]=fingers.values()
 if(!a)return null
 if(!b)return {...a,d:1}
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(8,Math.hypot(a.x-b.x,a.y-b.y))}
}
function cancelFingerTool(){
 if(touchTool===null)return
 lasso.cancel();team?.end()
 rubbing=touchTool=pointer=stroke=drag=deferredTool=null
 if(ready)send({type:'end'})
 paint(true)
}
let tapStart
// Route touch before the canvas tool sees it. A pen takes priority over a resting palm.
stage.addEventListener('pointerdown',e=>{
 if(e.pointerType==='pen'){
  tapStart=null;cancelFingerTool();fingers.clear();gesture=null
 }
 if(e.pointerType!=='touch')return
 e.preventDefault()
 if(pointer!==null&&pointer!==touchTool){e.stopPropagation();return}
 fingers.set(e.pointerId,{x:e.clientX,y:e.clientY})
 if(fingers.size===1&&useFinger()&&tool!=='hand'&&e.target===canvas&&page){
  touchTool=e.pointerId
  if(tool==='text'){
   deferredTool={tool,points:[point(e)]}
   stage.setPointerCapture(e.pointerId)
   e.stopPropagation()
  }
  return
 }
 e.stopPropagation()
 tapStart=fingers.size===1&&e.target===canvas?[e.clientX,e.clientY]:null
 cancelFingerTool()
 stage.setPointerCapture(e.pointerId)
 gesture=measureGesture()
},true)
stage.addEventListener('pointermove',e=>{
 if(!fingers.has(e.pointerId))return
 fingers.set(e.pointerId,{x:e.clientX,y:e.clientY})
 if(e.pointerId===touchTool){
  return
 }
 e.stopPropagation()
 const next=measureGesture()
 if(tapStart&&Math.hypot(next.x-tapStart[0],next.y-tapStart[1])>5)tapStart=null
 if(gesture)moveView(gesture,next,next.d/gesture.d,true)
 gesture=next
},true)
function releaseFinger(e){
 if(!fingers.delete(e.pointerId))return
 if(e.pointerId===touchTool){
  if(e.type!=='pointerup')cancelFingerTool()
  const deferred=deferredTool
  deferredTool=null
  touchTool=null
  if(deferred?.tool==='text')writeText(deferred.points[0])
 }
 gesture=measureGesture()
 if(!gesture){
  finishView()
  if(tapStart&&page&&e.type==='pointerup'&&Math.hypot(e.clientX-tapStart[0],e.clientY-tapStart[1])<=5)team?.cue(point(e))
  tapStart=null;team?.resume()
 }
}
for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,releaseFinger,true)
stage.oncontextmenu=e=>e.preventDefault()
function writeText(p){
 const text=prompt('输入文字')
 if(text)apply({add:true,s:{type:'text',id:uid(),p:[p],color,width,text:text.slice(0,3000)}})
}
let lastPenPoint,rawThrough
// In screen pixels, ease only tiny movements. Maximum correction is 0.28 px,
// and a normal writing stride passes through without position smoothing.
function penSample(sample,rect,previous){
 const p=point(sample,rect)
 if(sample.pointerType!=='pen')return p
 if(lastPenPoint[0]===p[0]&&lastPenPoint[1]===p[1])return
 lastPenPoint=[p[0],p[1]]
 const distance=Math.hypot(p[0]-previous[0],p[1]-previous[1])*rect.width/canvas.width
 const blend=.44*Math.max(0,1-distance/2.5)
 if(blend){
  p[0]=Math.round((p[0]+blend*(previous[0]-p[0]))*10)/10
  p[1]=Math.round((p[1]+blend*(previous[1]-p[1]))*10)/10
 }
 // A missing pressure report should not briefly restore full line weight.
 if(!sample.pressure)p[2]=previous[2]
 else if(distance<4)p[2]=Math.round((p[2]+.65*(1-distance/4)*(previous[2]-p[2]))*100)/100
 return p
}
canvas.onpointerdown=e=>{
 if(!page||pointer!=null||e.button!==0)return
 finishView()
 penRect=canvas.getBoundingClientRect()
 const p=point(e,penRect)
 if(tool==='text')return writeText(p)
 pointer=e.pointerId;canvas.setPointerCapture(pointer)
 if(tool==='laser'){team.start(p);return}
 if(tool==='hand'){drag=[e.clientX-dx,e.clientY-dy,e.clientX,e.clientY];return}
 if(tool==='lasso'){lasso.down(p);return}
 if(tool==='eraser'){beginRub(p);return}
 team?.cue(p)
 lastPenPoint=p;rawThrough=-1
 stroke={type:'pen',id:uid(),p:[p],color,width};advanceInk(stroke)
 clearTimeout(previewTimer);previewTimer=setTimeout(publishPreview,12)
}
canvas.onpointermove=e=>{
 if(e.pointerId!==pointer)return
 if(team?.drawing){team.move(point(e,penRect));return}
 if(drag){team?.browse();dx=e.clientX-drag[0];dy=e.clientY-drag[1];queueView();return}
 if(lasso.active()){lasso.move(point(e));return}
 if(rubbing){rub(point(e));return}
 if(stroke)inkMove(e,false)
}
// A browser can deliver the same pen samples first as raw updates and
// later as one pointermove. Use one stream for each sample, never both.
if('onpointerrawupdate' in window)canvas.addEventListener('pointerrawupdate',e=>{
 if(e.pointerId===pointer&&e.pointerType==='pen'&&stroke)inkMove(e,true)
},{passive:true})
function inkMove(e,rawUpdate){
 const samples=e.getCoalescedEvents?.(),rect=penRect??=canvas.getBoundingClientRect()
 let changed=false
 for(const sample of samples?.length?samples:[e]){
  if(!rawUpdate&&rawThrough>=0&&sample.timeStamp<=rawThrough)continue
  if(rawUpdate)rawThrough=sample.timeStamp
  const a=stroke.p[stroke.p.length-1],p=penSample(sample,rect,a)
  if(!p||a[0]===p[0]&&a[1]===p[1])continue
  if(stroke.p.length>=12000){
   const s=stroke
   stroke={...s,id:uid(),p:[a]};apply({add:true,s})
  }
  stroke.p.push(p)
  changed=true
 }
 if(changed)advanceInk(stroke)
 if(changed&&ready&&!previewTimer)previewTimer=setTimeout(publishPreview,40)
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
 if(pointer!==e.pointerId)return
 if(drag){
  finishView()
  if(e.type==='pointerup'&&Math.hypot(e.clientX-drag[2],e.clientY-drag[3])<=5)team?.cue(point(e))
 }
 pointer=null;drag=null;team?.resume()
 if(team?.drawing){team.end();return}
 if(lasso.active()){if(e.type==='pointerup')lasso.up(point(e));else lasso.cancel();return}
 if(rubbing){
  if(e.type==='pointerup'){rub(point(e));finishRub()}
  else{rubbing=null;paint(true)}
  return
 }
 if(stroke){
  clearTimeout(previewTimer);previewTimer=null
  const s=stroke;stroke=null;apply({add:true,s})
 }
}
click('download',()=>{
 let c=document.createElement('canvas');c.width=canvas.width;c.height=canvas.height
 let g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,canvas.width,canvas.height)
 visibleItems(page).forEach(s=>draw(g,s))
 let a=document.createElement('a');a.download='CoInk-'+(index+1)+'.png';a.href=c.toDataURL();a.click()
})
const menuButton=el('more'),courseMenu=el('courseMenu')
function showMenu(open){
 courseMenu.hidden=!open
 menuButton.setAttribute('aria-expanded',String(open))
}
menuButton.onclick=()=>showMenu(courseMenu.hidden)
courseMenu.onclick=()=>showMenu(false)
document.addEventListener('pointerdown',e=>{if(!el('courseActions').contains(e.target))showMenu(false)})
document.addEventListener('focusin',e=>{if(!el('courseActions').contains(e.target))showMenu(false)})
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||e.defaultPrevented||$('dialog[open]'))return
 if(!courseMenu.hidden){showMenu(false);menuButton.focus()}
 else if(!el('eraseOptions').hidden)el('eraseOptions').hidden=true
 else if(!e.target.matches('input,textarea,select'))classroom.hide()
})
const destination=el('recipientMode')
const attachment=el('attachPage')
let attached=false
const quoteTray=el('quoteTray'),quoteRows=el('quoteRows'),quoteSummary=el('quoteSummary')
const quoteEditor=el('quoteEditor'),quoteComment=el('quoteComment'),quoteSource=el('quoteSource')
let quotes=[],editingQuote=null
const linkedButton=el('linkedButton'),linkedDialog=el('linkedDialog'),linkedList=el('linkedList')
let regionChoices=new Map(),linkedRows=[]
// Follow just the first edge from each cited excerpt. A shared crop is
// sent once, with the original reference order preserved.
function quoteRegions(){
 const c=classroom.workspace(),rows=new Map()
 if(!quotes.length||!c?.pairs?.length)return []
 const ink=new Set((c.anchors||[]).filter(a=>a.kind==='ink').map(a=>a.id))
 for(const ref of quotes)for(const [a,b] of c.pairs){
  const id=a===ref.id?b:b===ref.id?a:null
  if(!ink.has(id))continue
  if(!rows.has(id))rows.set(id,{id,refs:[]})
  rows.get(id).refs.push(ref.id)
 }
 return [...rows.values()]
}
function selectedRegions(){
 return linkedRows.filter(r=>!regionChoices.get(r.id)?.omit).map(r=>({...r,hash:regionChoices.get(r.id)?.hash}))
}
function updateLinked(){
 const next=quoteRegions()
 if(linkedDialog.open&&JSON.stringify(next)!==JSON.stringify(linkedRows)){
  linkedDialog.close()
  toast('关联已变化，请重新核对选区')
 }
 linkedRows=next
 for(const id of regionChoices.keys())if(!next.some(r=>r.id===id))regionChoices.delete(id)
 const count=selectedRegions().length
 linkedButton.hidden=!next.length
 linkedButton.classList.toggle('off',!count)
 linkedButton.querySelector('span').textContent=count?'选区 '+count:'不附选区'
 linkedButton.title='预览和选择附图 · 已选 '+count+' / '+next.length
 linkedButton.setAttribute('aria-label',linkedButton.title)
 el('toggleLinked').textContent=count?'取消全部选区':'全选'
 return count
}
linkedButton.onclick=()=>{
 if(sending)return
 closeQuotes()
 linkedList.replaceChildren()
 el('linkedHint').textContent='勾选的区域按发送时的笔迹裁图，取消勾选只影响本次消息。'+(attached?'还会附上当前整页。':'不会附上整页。')
 for(const row of linkedRows){
  const label=document.createElement('label'),check=document.createElement('input')
  const title=document.createElement('span'),status=document.createElement('small')
  const choice=regionChoices.get(row.id)||{}
  regionChoices.set(row.id,choice)
  check.type='checkbox';check.checked=!choice.omit
  check.onchange=()=>{choice.omit=!check.checked;refreshMode()}
  const numbers=row.refs.map(id=>quotes.findIndex(q=>q.id===id)+1)
  title.textContent='引用 '+numbers.join('、')+' · '+quotes[numbers[0]-1].quotedMarkdown
  status.textContent='正在载入选区…'
  label.append(check,title,status);linkedList.append(label)
  classroom.call('region',{anchorId:row.id,referenceId:row.refs[0]}).then(({png,hash})=>{
   if(!status.isConnected)return
   const img=new Image()
   img.alt='引用 '+numbers.join('、')+' 的手写选区'
   img.src='data:image/png;base64,'+png
   choice.hash=hash
   status.replaceWith(img)
  }).catch(e=>{status.textContent=e.message})
 }
 linkedDialog.showModal()
}
click('toggleLinked',()=>{
 const omit=!!selectedRegions().length
 for(const choice of regionChoices.values())choice.omit=omit
 for(const box of linkedList.querySelectorAll('input'))box.checked=!omit
 refreshMode()
})
click('finishLinked',()=>linkedDialog.close())
linkedDialog.onclose=()=>linkedList.replaceChildren()
// The composer has one writing surface. Switching excerpts never commits
// a message, changes its recipient or replaces the overall question.
function showQuote(ref){
 editingQuote=ref
 const index=quotes.indexOf(ref)
 quoteSummary.hidden=!quotes.length
 quoteSummary.querySelector('span').textContent=ref?(index+1)+'/'+quotes.length:'引用 '+quotes.length
 quoteSummary.setAttribute('aria-label','查看本次引用，共 '+quotes.length+' 处'+(ref?'，正在编辑第 '+(index+1)+' 处':''))
 quoteEditor.hidden=el('quoteCurrent').hidden=!ref
 input.hidden=!!ref
 el('entry').classList.toggle('editingQuote',!!ref)
 quoteSource.querySelector('span')?.remove()
 quoteComment.value=ref?.comment||''
 if(!ref){
  delete quoteEditor.dataset.anchor
  quoteSource.removeAttribute('title')
  return
 }
 quoteEditor.dataset.anchor=ref.id
 quoteSource.prepend(classroom.quoteLabel(ref))
 quoteSource.title='定位原文 · '+ref.quotedMarkdown
 quoteComment.setAttribute('aria-label','第 '+(index+1)+' 处引用的批注')
}
function focusQuote(index){
 const ref=quotes[index]
 if(!ref)return
 closeQuotes()
 showQuote(ref)
 quoteComment.focus({preventScroll:true})
 quoteComment.setSelectionRange(quoteComment.value.length,quoteComment.value.length)
}
function overallQuestion(){
 closeQuotes();showQuote(null)
 input.focus({preventScroll:true})
}
function removeQuote(ref){
 if(sending||!ref)return
 quotes=quotes.filter(r=>r!==ref)
 const keep=editingQuote!==ref?editingQuote:null
 anchors.syncReferences()
 showQuote(keep);refreshMode()
 if(!quoteTray.hidden&&quotes.length)listQuotes()
 else closeQuotes()
}
function closeQuotes(){
 quoteTray.hidden=true
 quoteRows.replaceChildren()
 quoteSummary.setAttribute('aria-expanded','false')
 el('classroom').classList.remove('quotesOpen')
}
function listQuotes(){
 const scroll=quoteRows.scrollTop
 quoteRows.replaceChildren()
 el('quoteTitle').textContent='本次引用 · '+quotes.length
 for(const [index,ref] of quotes.entries()){
  const item=document.createElement('section')
  item.className='quoteItem';item.dataset.anchor=ref.id
  const edit=document.createElement('button')
  edit.className='editQuote'
  edit.setAttribute('aria-pressed',String(ref===editingQuote))
  edit.onclick=()=>focusQuote(index)
  const number=document.createElement('span')
  number.textContent=index+1
  const copy=document.createElement('span'),note=document.createElement('small')
  note.textContent=ref.comment.trim()||'添加批注'
  note.classList.toggle('empty',!ref.comment.trim())
  copy.append(classroom.quoteLabel(ref),note)
  edit.append(number,copy)
  const remove=document.createElement('button')
  remove.title='移除第 '+(index+1)+' 处引用';icon(remove,'x')
  remove.onclick=()=>removeQuote(ref)
  item.append(edit,remove);quoteRows.append(item)
 }
 quoteTray.hidden=false
 quoteSummary.setAttribute('aria-expanded','true')
 el('classroom').classList.add('quotesOpen')
 quoteRows.scrollTop=scroll
}
function drawQuotes(){
 if(linkedDialog.open)linkedDialog.close()
 closeQuotes();showQuote(null);anchors.syncReferences()
}
quoteSummary.onclick=e=>{
 if(!quoteTray.hidden)return closeQuotes()
 listQuotes()
 const current=quoteRows.querySelector('[aria-pressed=true]')||quoteRows.querySelector('.editQuote')
 current?.scrollIntoView({block:'nearest'})
 if(e.detail===0)current?.focus({preventScroll:true})
}
click('closeQuotes',()=>{closeQuotes();quoteSummary.focus({preventScroll:true})})
click('removeQuote',()=>removeQuote(editingQuote))
click('quoteDone',overallQuestion)
click('quoteSource',()=>{
 const ref=editingQuote
 if(ref)classroom.focusMessage(ref.sourceMessageId,ref)
})
quoteComment.oninput=()=>{if(editingQuote)editingQuote.comment=quoteComment.value}
quoteComment.onkeydown=e=>{
 if(e.isComposing||e.keyCode===229)return
 if(e.key==='Enter'&&!e.shiftKey){
  e.preventDefault()
  if(e.ctrlKey||e.metaKey)el('send').click()
  else overallQuestion()
 }
}
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||e.isComposing)return
 if(!quoteTray.hidden){closeQuotes();quoteSummary.focus({preventScroll:true})}
 else if(e.target===quoteComment)overallQuestion()
 else return
 e.preventDefault();e.stopPropagation()
},true)
function closeOutsideQuotes(e){
 if(!quoteTray.hidden&&!quoteTray.contains(e.target)&&!quoteSummary.contains(e.target))closeQuotes()
}
document.addEventListener('pointerdown',closeOutsideQuotes,true)
document.addEventListener('focusin',closeOutsideQuotes)
function citeMessage(a){
 if(!a||a.kind!=='message'||sending)return
 const msg=classroom.findMessage(a.sourceMessageId)
 if(!msg)return toast('原消息已不可用')
 classroom.openMessages()
 if(scope()==='note')classroom.allMessages()
 if(!scope()&&(!mode()||mode()==='note'||(!quotes.length&&!replyTo&&!input.value))){
  const preferred=msg.kind==='direct'?'quick':msg.kind==='note'?'':'to:'+(msg.agent||'Codex')
  destination.value=Array.from(destination.options).some(o=>o.value===preferred)?preferred:''
 }
 let index=quotes.findIndex(x=>x.id===a.id)
 if(index<0){
  if(quotes.length>=16)return toast('已引用 16 处，请分开发送')
  index=quotes.length
  quotes.push({...a,comment:''})
  drawQuotes()
 }
 refreshMode()
 focusQuote(index)
}
let sending=false,retryRequest,quickWorkspace=null,replyTo=null,draftKey=''
const mayAsk=()=>host||!!quickWorkspace&&quickWorkspace===classroom.workspace()?.id
function scope(){return classroom.scope()}
function autoWake(agent){
 const route=classroom.workspace()?.wakeRoutes?.find(r=>r.agent===agent)
 return route&&(route.paired||mayAsk())&&!classroom.paused(agent)
}
function listeningTo(agent){
 const c=classroom.workspace()
 return c?.listeners?.some(l=>l.agent===agent)&&(autoWake(agent)||!c.wakeRoutes?.some(r=>r.agent===agent))
}
function deliveryMode(agent){
 if(classroom.paused(agent))return '已暂停'
 if(listeningTo(agent))return '监听中'
 if(!autoWake(agent))return '仅投递'
 const method=classroom.workspace().wakeRoutes.find(r=>r.agent===agent).delivery
 return method==='queue'?'原生排队':method==='listen'?'等待监听':'自动唤醒'
}
function agentOption(agent){return agent+' · '+deliveryMode(agent)}
function mode(){return scope()||destination.value}
function blocked(){
 const route=mode()
 return !route||route==='note'&&quotes.length>0||route==='quick'&&(!mayAsk()||busy)||route.startsWith('to:')&&classroom.paused(route.slice(3))
}
function refreshMode(){
 const regionCount=updateLinked()
 const dest=mode(),quick=dest==='quick',target=dest.startsWith('to:')
 if(dest==='note')attached=false
 attachment.hidden=dest==='note'
 attachment.setAttribute('aria-pressed',String(attached))
 attachment.title=attached?'移除附件 · '+el('chatPage').textContent:'附上当前页 · '+el('chatPage').textContent
 attachment.setAttribute('aria-label',attachment.title)
 if(replyTo&&dest!==replyTo.destination)replyTo=null
 el('replyContext').hidden=!replyTo
 el('replyContext').querySelector('span').textContent=replyTo?replyTo.name+' · '+replyTo.text:''
 const paused=target&&classroom.paused(dest.slice(3))
 input.placeholder=paused?'该 Agent 已暂停接收消息':target?(replyTo?'继续追问…':'发送给 '+dest.slice(3)+'…'):quick?(attached?'请 Codex 读图并回答…':'向 Codex 提问…'):dest?'给其他设备留言…':'输入问题，选择接收人…'
 if(quotes.length&&!paused)input.placeholder=target||quick?'补充整体问题（可选）':'请选择 Agent 接收引用…'
 el('hint').textContent=target?(paused?'已暂停':deliveryMode(dest.slice(3))):quick?(mayAsk()?'确认后使用账号额度':'请在电脑端允许提问'):'仅同步给配对设备'
 const notice=el('routingNotice')
 notice.hidden=!target||paused||listeningTo(dest.slice(3))||!!autoWake(dest.slice(3))
 if(!notice.hidden){
  const name=dest.slice(3),bound=classroom.workspace()?.wakeRoutes?.some(r=>r.agent===name)
  notice.textContent=host?'仅投递到收件箱 · 绑定 Codex ↗':bound?'未获唤醒权限 · 请在电脑允许提问':'仅投递 · 请在电脑绑定 Codex'
  notice.onclick=()=>host?center.bindAgent(name):toast(bound?'电脑顶部连接状态 → 设备 → 允许提问':'电脑顶部连接状态 → Agent → '+name+' → 绑定 Codex')
 }
 destination.hidden=!!scope()
 el('askNow').hidden=!!scope()||quick
 el('askNow').textContent=mayAsk()?'直接提问':'如何提问'
 icon(el('askNow'),mayAsk()?'sparkles':'circle-help')
 el('askNow').title=mayAsk()?'切换到独立 Codex CLI 提问':'请在电脑端允许此设备直接提问'
 el('sendLabel').textContent=target||!dest?'发送':quick?'提问':'留言'
 const photos=[attached&&'本页快照',regionCount&&regionCount+' 个关联选区'].filter(Boolean)
 el('send').title=target?(photos.length?'附上'+photos.join('和')+'发给 ':'仅发文字给 ')+dest.slice(3):quick?'调用 Codex CLI':dest?'发送共享留言':'请先选择接收人'
 buttons()
}
attachment.onpointerdown=e=>{if(document.activeElement===input||document.activeElement===quoteComment)e.preventDefault()}
attachment.onclick=()=>{if(!sending){attached=!attached;refreshMode()}}
function defaultRecipient(){
 const c=classroom.workspace()
 const manuscript=c.answers.find(a=>a.id===page?.answer)
 const source=c.messages.find(m=>m.id===manuscript?.sourceMessageId)
 const preferred=source?'to:'+(source.agent||'Codex'):''
 const available=Array.from(destination.options).map(o=>o.value).filter(x=>x.startsWith('to:'))
 return available.includes(preferred)?preferred:available.length===1?available[0]:available.length?'':'note'
}
function storeDraft(){
 if(!draftKey)return
 if(input.value||replyTo||attached||quotes.length)drafts.set(draftKey,{text:input.value,destination:destination.value,replyTo,attached,quotes,regionChoices})
 else drafts.delete(draftKey)
 draftKey=''
}
function syncDraft(){
 if(!page)return
 const key=JSON.stringify([classroom.workspace().id,page.id,scope()])
 if(key!==draftKey){
  storeDraft()
  draftKey=key
  const draft=drafts.get(key)
  input.value=draft?.text||''
  replyTo=draft?.replyTo||null
  attached=!!draft?.attached
  quotes=draft?.quotes||[]
  regionChoices=draft?.regionChoices||new Map()
  drawQuotes()
  destination.value=draft?draft.destination:defaultRecipient()
  if(destination.selectedIndex<0)destination.value=''
 }
 refreshMode()
}
function updateRecipients(names,reset){
 const prev=destination.value
 const options=[new Option('选择接收人',''),...names.map(name=>new Option(agentOption(name),'to:'+name))]
 if(mayAsk())options.push(new Option('独立提问 · Codex CLI','quick'))
 options.push(new Option('共享留言','note'))
 destination.replaceChildren(...options)
 if(!reset&&options.some(o=>o.value===prev))destination.value=prev
 else if(input.value)destination.value=''
 else if(!reset&&prev==='quick')destination.value='note'
 else destination.value=defaultRecipient()
 refreshMode()
}
function followUp(msg){
 const direct=msg.kind==='direct'
 const name=direct?'Codex CLI':msg.agent||'Codex'
 if(direct&&!mayAsk())return toast('请在电脑的设备管理中允许提问')
 if(!direct&&classroom.paused(name))return toast('该 Agent 已暂停接收请求')
 const dest=direct?'quick':'to:'+name
 if(mode()&&mode()!==dest)attached=false
 if(!scope())destination.value=dest
 replyTo={id:msg.id,text:msg.text.slice(0,120),name,destination:dest}
 refreshMode();overallQuestion()
}
click('cancelReply',()=>{replyTo=null;refreshMode();overallQuestion()})
click('askNow',()=>{
 if(!mayAsk())return toast('在电脑上点顶部连接状态 → 设备 → 允许提问')
 if(mode())attached=false
 destination.value='quick';refreshMode();overallQuestion()
})
destination.onchange=refreshMode
function writeToBoard(text){
 const x=canvas.width>=1100?Math.round(canvas.width*.56):24
 const cols=Math.min(32,Math.floor((canvas.width-x-20)/26)),rows=Math.floor((canvas.height-56)/32)
 const lines=text.split('\n').flatMap(l=>l.match(new RegExp('.{1,'+cols+'}','gu'))||[''])
 if(lines.length>rows)toast('画板写入前 '+rows+' 行，完整内容保留在侧栏')
 apply({add:true,s:{id:uid(),type:'text',color:'#197c68',width:4,p:[[x,52,1]],text:lines.slice(0,rows).join('\n').slice(0,3000)}})
}
click('send',async()=>{
 const typed=input.value.trim(),dest=mode(),pageId=page?.id,key=draftKey,parent=replyTo?.id
 const references=quotes.map(({id,comment})=>({id,comment:comment.trim()}))
 const linkedRegions=selectedRegions()
 const q=typed||(references.some(r=>r.comment)?'请按引用顺序逐条回复批注。':linkedRegions.length?'请结合关联的手写选区逐条回应引用。':'')
 if(!q&&quotes.length){
  focusQuote(0)
  return toast('在引用下写一句话，或补充整体问题')
 }
 if(!q||!ready||sending||blocked())return
 const context=attached?{pageId}:linkedRegions.length?{}:{textOnly:true}
 if(linkedRegions.length)context.linkedRegions=linkedRegions
 if(references.length)context.references=references
 if(dest==='quick'){
  const materials=[attached&&'当前页图片',linkedRegions.length&&linkedRegions.length+' 个关联选区',attached&&page.answer&&'手稿原文（最多 6000 字）',attached&&'本页最近 6 条消息',parent&&'追问引用（最多 6000 字）',references.length&&references.length+' 段引用与批注','问题'].filter(Boolean).join('、')
  if(!mayAsk()||!confirm('将'+materials+'发给独立的 Codex CLI 会话分析？这会使用电脑端账号额度，回复将显示在会话中。'))return
  sending=true;buttons()
  try{await classroom.call('directQuestion',{...context,q,replyTo:parent})}
  catch(e){toast(e.message);return}
  finally{sending=false;buttons()}
 }else if(dest.startsWith('to:')){
  sending=true;buttons()
  const fingerprint=JSON.stringify([key,q,dest,parent,attached,references,linkedRegions])
  if(retryRequest?.fingerprint!==fingerprint)retryRequest={fingerprint,id:uid()}
  try{
   await classroom.call('request',{...context,text:q,agent:dest.slice(3),replyTo:parent},retryRequest.id)
   retryRequest=null
  }catch(e){toast(e.message);return}
  finally{sending=false;buttons()}
 }else send({type:'note',text:q})
 const sameQuotes=rows=>rows.length===references.length&&rows.every((r,i)=>r.id===references[i].id&&r.comment.trim()===references[i].comment)
 if(draftKey===key&&input.value.trim()===typed&&mode()===dest&&parent===replyTo?.id&&sameQuotes(quotes)){
  input.value='';replyTo=null;attached=false;quotes=[];drawQuotes();refreshMode();classroom.sent()
 }else if(draftKey!==key){
  const draft=drafts.get(key)
  if(draft?.text.trim()===typed&&sameQuotes(draft.quotes))drafts.delete(key)
 }
})
input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();el('send').click()}}
layout();connect()
