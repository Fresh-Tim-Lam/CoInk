// Receipts own the lifetime of a reference. Keep the shared records intact:
// a second device may be editing a draft that this one has never seen.
function referenceState(course,draftIds){
 const finished=new Map(),needed=new Set(draftIds),direct=new Set()
 function record(ref,at){
  if(!ref?.id)return
  if(!at)needed.add(ref.id)
  else if(!finished.has(ref.id)||finished.get(ref.id)<at)finished.set(ref.id,at)
 }
 for(const s of course.submissions){
  const at=s.status==='replied'?s.linkedAt||s.repliedAt||s.createdAt:
   s.status==='resolved'?s.resolvedAt||s.createdAt:null
  for(const ref of s.references||[])record(ref,at)
  for(const ref of s.sources||[])record(ref,at)
  if(s.regionCount)for(const p of s.pages)record(p.region,at)
  record(s.region,at)
 }
 // Independent CLI questions have no submission. Their per-page and
 // text-only logs are append-only and the CLI processes one turn at a time.
 const waiting=new Map(),retry=new Set()
 for(const msg of course.boardMessages||[]){
  if(msg.kind!=='direct')continue
  const previous=waiting.get(msg.pageId)
  if(previous){
   const answered=msg.role==='assistant'&&msg.text!=='未收到回复，请检查电脑网络、Codex 登录和服务窗口日志后重试。'
   if(answered)direct.add(previous.id)
   for(const ref of previous.references){
    if(!answered){retry.add(ref.id);continue}
    retry.delete(ref.id)
    record(ref,msg.createdAt)
   }
   waiting.delete(msg.pageId)
  }
  if(msg.role==='user'&&msg.references?.length)waiting.set(msg.pageId,msg)
 }
 for(const id of retry)needed.add(id)
 for(const msg of waiting.values())for(const ref of msg.references)needed.add(ref.id)
 const archived=new Set(),links=new Map()
 for(const [a,b] of course.pairs||[]){
  for(const [from,to] of [[a,b],[b,a]]){
   if(!links.has(from))links.set(from,[])
   links.get(from).push(to)
  }
 }
 for(const a of course.anchors||[]){
  if(a.kind==='ink')for(const id of links.get(a.id)||[]){
   if(finished.get(id)<a.createdAt)needed.add(id)
  }
 }
 for(const a of course.anchors||[]){
  if(needed.has(a.id))continue
  const neighbors=links.get(a.id)
  if(a.kind==='ink'&&neighbors?.length){
   // Only put away an associated region if all its sources are finished.
   // A newly created region must not be hidden by an old answer.
   if(neighbors.every(id=>!needed.has(id)&&finished.has(id)))archived.add(a.id)
  }else if(finished.has(a.id))archived.add(a.id)
 }
 return {archived,direct}
}
function startAnchors(){
 const holder=el('anchorPins'),pop=el('anchorPop'),edge=el('edgePin'),line=el('association')
 const dialog=el('anchorsDialog'),content=el('anchorsContent'),stream=el('stream')
 const textBar=el('messageTools'),inkBar=el('inkTools'),textGrip=textBar.querySelector('.aGrip'),inkGrip=inkBar.querySelector('.aGrip')
 const nodes=new Map()
 // Only selections and pins made in this interaction can be paired by a single tap.
 // Existing pins remain available by dragging or opening the list.
 const pendingPins={message:null,ink:null}
 const currentMessage=()=>draft||find(pendingPins.message)?.id
 const currentRegion=()=>lasso.draft()||find(pendingPins.ink)?.id
 function resetPins(){pendingPins.message=pendingPins.ink=null}
 function updateGuide(){
  const msg=currentMessage(),area=currentRegion()
  for(const [name,choice,empty,full] of [
   ['pickMessage',msg,'划选会话','会话已选'],['pickRegion',area,'圈选画板','画板已选']
  ]){
   const button=el(name)
   button.classList.toggle('ready',!!choice)
   const label=button.querySelector('span'),value=choice?full:empty
   if(label.textContent!==value)label.textContent=value
  }
  el('matchPicks').disabled=!(msg&&area)||inFlight
  el('joinText').classList.toggle('ready',!!area)
  el('joinInk').classList.toggle('ready',!!msg)
 }
 function begin(){
  dialog.close();closePop()
  select('lasso')
  if(innerWidth>=760||currentRegion())classroom.openMessages()
  else classroom.hide()
  if(covered()&&currentMessage())classroom.hide()
  schedule()
 }
 function enterFromLink(){
  if(host&&ready&&workspace()&&location.hash==='#anchors'){
   history.replaceState(null,'',location.pathname)
   begin()
  }
 }
 window.addEventListener('hashchange',enterFromLink)
 el('pickMessage').onclick=()=>{
  if(!draft&&currentMessage())return go(find(currentMessage())).catch(error)
  classroom.openMessages()
  if(!draft)toast('拖选会话文字，也可以点公式或段落旁的引号')
 }
 el('pickRegion').onclick=()=>{
  if(!lasso.draft()&&currentRegion())return go(find(currentRegion())).catch(error)
  if(covered())classroom.hide()
  if(!lasso.draft())toast('在画板上圈住要关联的笔迹')
 }
 el('matchPicks').onclick=()=>{
  const msg=currentMessage(),area=currentRegion()
  if(msg&&area)commit(msg,area)
 }
 let committing=[]
 let knownPairs=[],draft,frame=0,selected=null,trace=[],timer,pulse=[],inFlight=false,renderDialog=null
 const workspace=()=>classroom.workspace()
 const list=()=>workspace()?.anchors||[]
 const pairs=()=>workspace()?.pairs||[]
 const find=id=>list().find(a=>a.id===id)
 let archived=new Set(),answeredDirect=new Set(),active=[]
 function syncReferences(){
  const course=workspace()
  if(!course)return
  const refs=referenceState(course,quotes.map(r=>r.id))
  archived=refs.archived;answeredDirect=refs.direct
  active=list().filter(a=>!archived.has(a.id))
  const retained=id=>!archived.has(id)&&find(id)
  if(selected&&!retained(selected))closePop()
  for(const kind of ['message','ink'])if(pendingPins[kind]&&!retained(pendingPins[kind]))pendingPins[kind]=null
  if(trace.some(id=>!retained(id))){
   trace=[];clearTimeout(timer);timer=0
   line.classList.remove('visible')
   lasso.highlight(null)
  }
  const count=el('anchorList').querySelector('span')
  count.hidden=!active.length;count.textContent=active.length||''
  schedule()
 }
 const near=id=>pairs().filter(p=>p.includes(id)).map(p=>find(p[0]===id?p[1]:p[0])).filter(Boolean)
 const clip=(n,min,max)=>Math.max(min,Math.min(max,n))
 const center=b=>({x:b.left+b.width/2,y:b.top+b.height/2})
 const rect=n=>n.getBoundingClientRect()
 const labels=a=>a.kind==='message'?'会话':'画板'
 const describe=a=>a.kind==='message'?a.quotedMarkdown:inkName(a)
 const motion=anchorMotion({targets,connect:(from,to)=>commit(from,to),done:schedule})
 const reduce=matchMedia('(prefers-reduced-motion: reduce)')
 const covered=()=>!el('classroom').hidden&&getComputedStyle(el('classroom')).position==='absolute'
 function inkName(a){
  const b=InkGeometry.bounds(a.points)
  const ref=workspace()?.pageRefs?.find(r=>r.id===a.pageId)
  const name=ref?ref.name||'第 '+ref.number+' 页':'其他页'
  const label=a.pageId===page?.id?'当前页':ref?.answer?classroom.manuscriptName(ref.answer):'自由画板'
  return label+' · '+name+' · '+Math.round(b.w)+' × '+Math.round(b.h)
 }
 function make(tag,text,cls){
  const n=document.createElement(tag)
  if(text)n.textContent=text
  if(cls)n.className=cls
  return n
 }
 function action(name,symbol,fn,cls=''){
  const b=make('button',name,cls)
  if(symbol)icon(b,symbol)
  b.onclick=async()=>{
   if(b.disabled)return
   b.disabled=true
   try{await fn()}catch(e){error(e)}finally{b.disabled=false}
  }
  return b
 }
 function error(e){
  if(!dialog.open)return toast(e.message)
  content.querySelector('.aError')?.remove()
  content.prepend(make('p',e.message,'aError'))
 }
 function showAt(n,x,y){
  n.hidden=false;n.style.left=x+'px';n.style.top=y+'px'
 }
 function fit(n,b,area){
  n.hidden=false
  const w=n.offsetWidth,h=n.offsetHeight
  const x=clip(b.left+b.width/2-w/2,area.left+6,area.right-w-6)
  const candidates=[b.top-h-10,b.bottom+10].map(y=>clip(y,area.top+4,area.bottom-h-4))
  const pins=Array.from(nodes.values()).filter(n=>!n.hidden).map(rect)
  function score(y){
   const overlap=pins.filter(p=>p.left<x+w+5&&p.right>x-5&&p.top<y+h+5&&p.bottom>y-5).length
   return overlap*2+(y+h>b.top&&y<b.bottom?3:0)
  }
  showAt(n,x,candidates.sort((a,b)=>score(a)-score(b))[0])
 }
 function locateRange(a){
  if(!classroom.reading())return
  const card=el('msg-'+a.sourceMessageId)
  if(!card)return
  if(card.classList.contains('deferred')){
   const placeholder=new Range()
   placeholder.selectNode(card)
   return placeholder
  }
  const target=classroom.sourceNode(card,a),root=target.querySelector('.markdown')
  const r=new Range()
  if(root&&a.sourceRange){
   const {start,end,endBlock}=a.sourceRange
   const tail=endBlock?card.querySelector('[data-block="'+endBlock+'"] .markdown'):root
   function boundary(parent,n){
    if(!parent)return
    const it=document.createTreeWalker(parent,NodeFilter.SHOW_TEXT)
    while(it.nextNode()){
     const t=it.currentNode
     if(n<=t.length)return [t,n]
     n-=t.length
    }
   }
   const first=boundary(root,start),last=boundary(tail,end)
   if(first&&last){
    r.setStart(...first);r.setEnd(...last)
    if(!r.collapsed)return r
   }
  }
  if(target===card){
   const blocks=card.querySelectorAll('.lessonBlock .markdown')
   if(blocks.length){r.setStartBefore(blocks[0]);r.setEndAfter(blocks[blocks.length-1]);return r}
  }
  r.selectNodeContents(target.classList.contains('lessonBlock')&&root?root:target)
  return r
 }
 function inkRect(a,c){
  if(!c||!page||a.pageId!==page.id)return
  const b=InkGeometry.bounds(a.points)
  return new DOMRect(c.x+b.x*c.width/canvas.width,c.y+b.y*c.height/canvas.height,b.w*c.width/canvas.width,b.h*c.height/canvas.height)
 }
 function mark(name,ranges){
  if(!CSS.highlights||!window.Highlight)return
  if(ranges.length)CSS.highlights.set(name,new Highlight(...ranges))
  else CSS.highlights.delete(name)
 }
 function pinNode(a){
  let n=nodes.get(a.id)
  if(!n){
   n=make('button',null,'aPin '+a.kind)
   n.dataset.anchor=a.id
   n.append(make('span'))
   n.onclick=()=>manage(a.id,n)
   n.onpointerenter=e=>{if(e.pointerType==='mouse'&&!motion.busy()&&pop.hidden)preview(a.id)}
   n.onfocus=()=>{if(!motion.busy()&&pop.hidden)preview(a.id)}
   motion.bind(n,()=>a.id)
   nodes.set(a.id,n);holder.append(n)
  }
  const count=near(a.id).length
  n.title=labels(a)+'锚点 · '+(count?count+' 个关联':'待配对')
  n.setAttribute('aria-label',n.title)
  n.classList.toggle('linked',!!count)
  n.classList.toggle('pending',pendingPins[a.kind]===a.id)
  n.classList.toggle('inspecting',selected===a.id||trace.includes(a.id)&&line.classList.contains('visible'))
  n.firstChild.textContent=count>1?count:''
  return n
 }
 function traceLine(){
  const ends=trace.map(id=>nodes.get(id))
  const ok=ends.length===2&&ends.every(n=>n&&!n.hidden||!edge.hidden&&n?.dataset.anchor===edge.dataset.anchor)
  if(!ok){line.classList.remove('visible');return}
  const [p,q]=ends.map(n=>center(rect(n.hidden?edge:n)))
  const dx=q.x-p.x,dy=q.y-p.y
  const vertical=Math.abs(dx)<75
  const bend=vertical?0:dx*(!edge.hidden?.14:.46)
  const d=vertical?['M',p.x,p.y,'C',p.x+36,p.y+dy*.3,q.x+36,q.y-dy*.3,q.x,q.y]:
   ['M',p.x,p.y,'C',p.x+bend,p.y,q.x-bend,q.y,q.x,q.y]
  for(const path of line.children){
   path.setAttribute('d',d.join(' '))
   path.style.strokeDasharray='0 10 '+Math.max(0,path.getTotalLength()-20)+' 40'
  }
  line.classList.toggle('visible',!!timer||!!selected)
 }
 // Panning only needs paper coordinates. Keep the sidebar, formulas and
 // selection ranges out of the gesture loop, including on very long threads.
 let moving=false,inkPins=[]
 function startMoving(){
  if(moving)return
  moving=true
  inkBar.style.visibility='hidden'
  line.classList.remove('visible')
 }
 function movePaper(main,x,y,k){
  for(const {n,b,homeX,homeY} of inkPins){
   const left=x+b.x*k,top=y+b.y*k
   const hidden=left>main.right||left+b.w*k<main.left||top>main.bottom||top+b.h*k<main.top
   if(n.hidden!==hidden)n.hidden=hidden
   if(hidden)continue
   const tx=clip(left,main.left+10,main.right-10)-14-homeX
   const ty=clip(top,main.top+14,main.bottom-14)-14-homeY
   n.style.transform='translate3d('+tx+'px,'+ty+'px,0)'
  }
 }
 function settlePaper(){
  if(!moving)return
  moving=false
  inkBar.style.visibility=''
  schedule()
 }
 function layoutPins(){
  frame=0
  if(motion.busy()||moving)return
  inkPins=[]
  updateGuide()
  const sidebar=rect(stream),main=rect(stage),highlight=[],hot=[],occupied=[]
  const paper=covered()?null:rect(canvas)
  edge.hidden=true
  const pinnedBlocks=new Set(),formulas=new Map()
  function emphasize(r,active){
   const target=r.startContainer
   if(target.nodeType===1&&target.classList.contains('formula')){
    formulas.set(target,active||formulas.get(target)||false)
   }else (active?hot:highlight).push(r)
  }
  const valid=new Set(active.map(a=>a.id))
  for(const [id,n] of nodes)if(!valid.has(id)){
   nodes.delete(id)
   if(!archived.has(id)||n.hidden||reduce.matches){n.remove();continue}
   n.inert=true;n.style.pointerEvents='none';delete n.dataset.anchor
   const exit=n.animate([{scale:1,opacity:1},{scale:.2,opacity:0}],{duration:165,easing:'ease-in'})
   exit.onfinish=exit.oncancel=()=>n.remove()
  }
  function park(n,x,y,box){
   const min=box.top+14,max=box.bottom-14
   let row=clip(y,min,max)
   const used=v=>occupied.some(q=>Math.hypot(q[0]-x,q[1]-v)<28)
   for(let i=1;i<24&&used(row);i++){
    const next=y+Math.ceil(i/2)*29*(i%2?1:-1)
    if(next>=min&&next<=max)row=next
   }
   occupied.push([x,row]);showAt(n,x-14,row-14)
  }
  for(const a of active){
   const n=pinNode(a)
   n.hidden=true
   if(a.kind==='message'){
    const range=locateRange(a)
    if(!range)continue
    const b=range.getBoundingClientRect()
    if(!b.height)continue
    const y=b.top+Math.min(16,b.height/2)
    if(b.bottom<sidebar.top||b.top>sidebar.bottom){
     if(trace.includes(a.id)&&edge.hidden){
      const above=b.bottom<sidebar.top
      edge.dataset.anchor=a.id
      showAt(edge,sidebar.right-42,above?sidebar.top:sidebar.bottom-38)
      edge.classList.toggle('below',!above)
     }
     continue
    }
    const block=(range.startContainer.nodeType===1?range.startContainer:range.startContainer.parentElement)?.closest('.lessonBlock')
    if(block)pinnedBlocks.add(block)
    park(n,sidebar.right-29,y,sidebar)
    emphasize(range,!!(trace.includes(a.id)&&(timer||selected)))
   }else{
    n.style.transform=''
    const b=inkRect(a,paper)
    if(!b)continue
    if(b.left<=main.right&&b.right>=main.left&&b.bottom>=main.top&&b.top<=main.bottom){
     park(n,clip(b.left,main.left+10,main.right-10),b.top,main)
    }else{n.style.left=n.style.top='0px'}
    inkPins.push({n,b:InkGeometry.bounds(a.points),homeX:parseFloat(n.style.left),homeY:parseFloat(n.style.top)})
   }
  }
  for(const block of stream.querySelectorAll('.lessonBlock.anchored'))if(!pinnedBlocks.has(block))block.classList.remove('anchored')
  for(const block of pinnedBlocks)block.classList.add('anchored')
  const entering=[textBar,inkBar].filter(n=>n.hidden)
  textBar.hidden=inkBar.hidden=true
  const r=draft&&locateRange(draft)
  if(r){
   emphasize(r,true)
   const box=r.getBoundingClientRect()
   if(!committing.includes(draft)&&box.height&&box.bottom>sidebar.top&&box.top<sidebar.bottom)fit(textBar,box,sidebar)
  }
  for(const n of stream.querySelectorAll('[data-anchored]'))if(!formulas.has(n))delete n.dataset.anchored
  for(const [n,hot] of formulas)n.dataset.anchored=hot?'active':'linked'
  mark('linked-text',highlight);mark('picked-text',hot)
  const region=lasso.draft(),box=region&&inkRect(region,paper)
  if(box&&!committing.includes(region)&&box.bottom>main.top&&box.top<main.bottom&&box.right>main.left&&box.left<main.right){
   fit(inkBar,box,main)
   const empty=!lasso.hasInk()
   el('deleteInk').disabled=empty;el('copyInk').disabled=empty
  }
  if(!reduce.matches)for(const n of entering){
   if(!n.hidden)n.animate([{opacity:0,translate:'0 5px'},{opacity:1,translate:'0 0'}],{duration:180,easing:'cubic-bezier(.22,1.25,.34,1)'})
  }
  traceLine()
  if(pulse.length){
   for(const id of pulse){const n=nodes.get(id);if(n&&!n.hidden)motion.pulse(n.firstChild)}
   pulse=[]
  }
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(layoutPins)}
 function targets(ref){
  const result=[]
  for(const [id,node] of nodes)if(!node.hidden&&id!==ref)result.push({node,ref:id})
  if(!textBar.hidden&&draft&&ref!==draft)result.push({node:textGrip,ref:draft})
  const region=lasso.draft()
  if(!inkBar.hidden&&region&&ref!==region)result.push({node:inkGrip,ref:region})
  return result
 }
 function showTrace(keys,delay=1350){
  clearTimeout(timer);trace=keys.filter(Boolean)
  timer=setTimeout(()=>{timer=0;line.classList.remove('visible');schedule()},delay)
  schedule()
 }
 function preview(id){
  const other=near(id).filter(a=>!archived.has(a.id)).sort((a,b)=>Number(nodes.get(a.id)?.hidden)-Number(nodes.get(b.id)?.hidden))[0]
  showTrace([id,other?.id])
  const area=[find(id),other].find(a=>a?.kind==='ink')
  if(area)lasso.highlight(area)
 }
 function clearText(){
  draft=null;getSelection().removeAllRanges();schedule()
 }
 function text(a){
  if(motion.busy()||dialog.open)return
  pendingPins.message=null
  closePop();clearTimeout(timer);timer=0;line.classList.remove('visible');draft=a
  schedule()
 }
 function closePop(){
  pop.hidden=true;selected=null;schedule()
 }
 function payload(a){
  if(a&&a.kind==='ink')return {kind:a.kind,points:a.points,pageId:a.pageId,revision:a.revision}
  return a
 }
 async function commit(a,b){
  if(!a||inFlight)return
  inFlight=true;committing=[a,b].filter(Boolean);schedule()
  try{
   const result=await classroom.call('anchor',{op:b?'pair':'pin',a:payload(a),b:payload(b)})
   if(b)resetPins()
   else if(a.kind)pendingPins[a.kind]=result.a
   if([a,b].includes(draft))clearText()
   if([a,b].includes(lasso.draft()))lasso.clear()
   dialog.close();closePop()
   pulse=[result.a,result.b].filter(Boolean);showTrace(pulse,1750)
   const ink=pulse.map(find).find(a=>a?.kind==='ink')
   if(ink)lasso.highlight(ink)
   if(!b){
    if(a.kind==='message')citeMessage(find(result.a))
    else toast(currentMessage()&&currentRegion()?'两个选区已就绪，点「关联」即可配对':'画板锚点已固定，接下来划选会话')
   }else toast('已关联，点圆点可查看或解除')
  }catch(e){error(e)}
  finally{committing=[];inFlight=false;schedule()}
 }
 function choose(a){
  if(!a)return
  const other=a.kind==='message'?currentRegion():currentMessage()
  if(other)return commit(a,other)
  if(!list().length){
   begin()
   if(a.kind==='message')toast('再圈选画板，点「关联」或长按工具栏拖动')
   else toast('再划选会话，点「关联」或长按工具栏拖动')
   return
  }
  browse(a)
 }
 function placePop(n){
  pop.hidden=false
  const b=rect(n),w=pop.offsetWidth,h=pop.offsetHeight
  const x=b.right+w+12<innerWidth?b.right+8:b.left-w-8
  showAt(pop,clip(x,9,innerWidth-w-9),clip(b.top-22,9,innerHeight-h-9))
 }
 async function go(a,edit=false){
  dialog.close();closePop()
  if(a.kind==='message'){
   if(!await classroom.focusMessage(a.sourceMessageId,a)||!find(a.id))return
   pulse=[a.id]
  }else{
   if(page.id!==a.pageId)await classroom.call('locate',{id:a.id})
   if(covered())classroom.hide()
   requestAnimationFrame(()=>lasso.locate(a,edit))
  }
  preview(a.id)
 }
 function row(a,fn){
  const b=action('',a.kind==='ink'?'lasso':'messages-square',fn,'aRow')
  const desc=make('span')
  const source=classroom.findMessage(a.sourceMessageId)
  if(a.kind==='ink'&&a.pageId===page?.id){
   const r=InkGeometry.bounds(a.points),map=make('span',null,'pinMap'),box=make('span')
   const k=Math.min(34/canvas.width,30/canvas.height)
   map.style.width=canvas.width*k+'px';map.style.height=canvas.height*k+'px'
   box.style.left=r.x*k+'px';box.style.top=r.y*k+'px'
   box.style.width=r.w*k+'px';box.style.height=r.h*k+'px'
   map.append(box);b.firstChild.replaceWith(map)
  }
  const title=make('b')
  title.append(a.kind==='ink'?inkName(a):classroom.quoteLabel(a))
  desc.append(make('small',a.kind==='ink'?'画板':source?.agent||'会话'),title)
  b.append(desc);return b
 }
 function manage(id,n){
  if(selected===id&&!pop.hidden)return closePop()
  const a=find(id)
  if(!a)return
  selected=id;preview(id)
  pop.replaceChildren()
  const head=make('div',null,'aActions')
  const close=action('','x',closePop)
  close.title='关闭';close.setAttribute('aria-label','关闭')
  head.append(make('strong',labels(a)+'锚点'),action('关联','plus',()=>browse(id)),close)
  pop.append(head)
  if(a.kind==='message'){
   const quote=action('引用并提问','quote',()=>{closePop();clearText();citeMessage(a)},'aWide citeAnchor')
   pop.append(quote)
  }
  const choices=[draft,lasso.draft()].filter(Boolean)
  for(const d of choices)pop.append(action('连接当前'+labels(d)+'选区','link-2',()=>commit(id,d),'aWide'))
  const linked=near(id)
  if(!linked.length&&a.kind==='ink')pop.append(make('p','尚未配对'))
  for(const other of linked){
   const item=make('div',null,'aActions')
   const unlink=action('','unlink-2',async()=>{
    await classroom.call('anchor',{op:'unlink',a:id,b:other.id})
    trace=[];closePop();toast('已解除关联，两个锚点保留')
   })
   unlink.title='解除关联';unlink.setAttribute('aria-label','解除关联')
   item.append(row(other,()=>go(other)),unlink)
   item.onpointerenter=()=>{showTrace([a.id,other.id]);if(other.kind==='ink')lasso.highlight(other)}
   pop.append(item)
  }
  const actions=make('div',null,'aActions')
  if(a.kind==='ink'){
   actions.append(action('选取','lasso',()=>go(a,true)),action('发送选区','send',()=>sendRegion(a)))
  }else actions.append(action('定位原文','locate',()=>go(a)))
  const remove=action('移除','trash-2',async()=>{
   if(linked.length&&!confirm('移除锚点和相关配对？原文、笔迹与已发送的图片会保留。'))return
   await classroom.call('anchor',{op:'remove',a:id})
   trace=[];closePop();lasso.highlight(null)
  },'aRemove')
  actions.append(remove);pop.append(actions);placePop(n)
 }
 function showDialog(title){
  closePop();content.replaceChildren()
  el('anchorsTitle').textContent=title
  if(!dialog.open)dialog.showModal()
 }
 const removal=el('anchorRemoval'),confirmDrop=el('confirmDropAnchors')
 el('abortDropAnchors').onclick=()=>removal.close()
 function confirmRemoval(ids,after){
  const selected=new Set(ids),sessionId=workspace().id
  const links=pairs().filter(p=>p.some(id=>selected.has(id))).length
  el('removeTitle').textContent='删除 '+ids.length+' 个锚点？'
  el('removeNote').textContent=(links?'将同时解除 '+links+' 条关联。':'')+'会话原文、画板笔迹、手稿和已发送的快照都会保留。'
  confirmDrop.onclick=async()=>{
   if(confirmDrop.disabled)return
   confirmDrop.disabled=true
   try{
    if(sessionId!==workspace().id||ids.some(id=>!find(id)))throw Error('锚点已变更，请重新选择')
    await classroom.call('anchor',ids.length===1?{op:'remove',a:ids[0]}:{op:'removeMany',ids})
    trace=[];closePop();lasso.highlight(null)
    after()
    toast('已删除 '+ids.length+' 个锚点')
   }catch(e){error(e)}
   finally{confirmDrop.disabled=false;removal.close()}
  }
  removal.showModal()
 }
 function browse(from){
  showDialog(from?'选择要关联的锚点':'锚点与关联')
  const chosen=new Set()
  let editing=false,showArchive=false
  const finish=()=>{
   chosen.clear();editing=false
   if(dialog.open)renderDialog?.()
  }
  renderDialog=()=>{
   const scroll=content.querySelector('.anchorRows')?.scrollTop||0
   content.replaceChildren()
   const refs=[draft,lasso.draft()].filter(a=>a&&a!==from)
   if(!editing)for(const r of refs)content.append(action((from?'关联':'固定')+'当前'+labels(r)+'选区','anchor',()=>from?commit(from,r):commit(r),'aWide'))
   const allItems=list().filter(a=>a.id!==from)
   const stored=allItems.filter(a=>archived.has(a.id))
   if(!stored.length)showArchive=false
   const items=(showArchive?stored:allItems.filter(a=>!archived.has(a.id))).reverse()
   for(const id of chosen)if(!items.some(a=>a.id===id))chosen.delete(id)
   if(!items.length)editing=false
   if(stored.length&&!editing){
    const tabs=make('div',null,'anchorTabs')
    for(const [history,label] of [[false,'当前 '+(allItems.length-stored.length)],[true,'已收起 '+stored.length]]){
     const tab=action(label,null,()=>{showArchive=history;rows.scrollTop=0;renderDialog()})
     tab.setAttribute('aria-pressed',String(showArchive===history))
     tabs.append(tab)
    }
    content.append(tabs)
   }
   const bar=make('div',null,'anchorTools')
   const rows=make('div',null,'anchorRows')
   const all=action('全选',null,()=>{
    if(chosen.size===items.length)chosen.clear()
    else for(const a of items)chosen.add(a.id)
    refreshChecks()
   })
   all.id='checkAllAnchors'
   const drop=action('删除',null,()=>confirmRemoval([...chosen],finish),'dropChosen')
   drop.id='deleteAnchors'
   function refreshChecks(){
    all.textContent=chosen.size===items.length?'取消全选':'全选'
    drop.disabled=!chosen.size
    drop.textContent='删除'+(chosen.size?' ('+chosen.size+')':'')
    for(const item of rows.children){
     item.firstChild.setAttribute('aria-pressed',String(chosen.has(item.dataset.id)))
    }
   }
   if(!from&&items.length){
    if(editing){
     bar.append(all,drop,action('取消',null,finish))
    }else{
     const manage=action('管理','list-checks',()=>{editing=true;renderDialog()})
     manage.id='manageAnchors'
     const start=action('开始关联','plus',begin,'primary')
     start.id='startAnchoring'
     bar.append(make('small','共 '+items.length+' 个'),manage,start)
    }
    content.append(bar)
   }else if(!items.length&&stored.length){
    content.append(make('p','暂时没有待处理的锚点。已收起的引用和画板关联可以随时查看。','emptyAnchors'))
    const start=action('开始关联','plus',begin,'primary')
    start.id='startAnchoring';content.append(start)
   }else if(typeof from!=='string'||!items.length){
    const start=make('div',null,'aStart')
    const message=make('div','划选会话'),region=make('div','圈选画板'),link=make('i')
    icon(message,'text-select');icon(region,'lasso');icon(link,'link-2')
    const example=make('div',null,'aExample')
    example.append(message,link,region)
    const hint=make('p','先选哪边都可以。两边选好后，长按任一工具栏，等它收成圆点，拖到另一边松手。也可以直接点「关联」。')
    const startButton=action('开始关联','plus',()=>{
     if(typeof from==='string'){
      const a=find(from)
      if(a)pendingPins[a.kind]=from
     }
     begin()
    },'primary')
    startButton.id='startAnchoring'
    start.append(example,hint,startButton)
    content.append(start)
    if(!from&&!items.length)content.append(make('small','暂无锚点。固定后可在这里定位、删除，或点「管理」批量选择。','emptyAnchors'))
   }
   if(!items.length)return
   content.append(rows)
   for(const a of items){
    const item=make('div',null,'aActions')
    item.dataset.id=a.id
    if(editing){
     const select=row(a,()=>{
      if(!chosen.delete(a.id))chosen.add(a.id)
      refreshChecks()
     })
     select.classList.add('checkAnchor')
     select.append(make('span',null,'anchorCheck'))
     item.append(select)
     rows.append(item)
     continue
    }
    const exists=typeof from==='string'&&near(from).some(n=>n.id===a.id)
    item.append(row(a,()=>from?commit(from,a.id):go(a)))
    if(from){
     const b=action(exists?'已关联':'连接','link-2',()=>commit(from,a.id))
     b.disabled=exists;item.firstChild.disabled=exists;item.append(b)
    }else{
     if(a.kind==='message'){
      const cite=action('','quote',()=>{dialog.close();clearText();citeMessage(a)},'citeAnchor')
      cite.title='引用并提问';cite.setAttribute('aria-label',cite.title);item.append(cite)
     }
     const b=action('关联 '+near(a.id).length,'link-2',()=>{dialog.close();manage(a.id,el('anchorList'))})
     const remove=action('','trash-2',()=>confirmRemoval([a.id],finish),'dropOne')
     remove.title='删除锚点'
     remove.setAttribute('aria-label','删除锚点 · '+describe(a).slice(0,48))
     item.append(b,remove)
    }
    rows.append(item)
   }
   if(editing)refreshChecks()
   rows.scrollTop=scroll
  }
  renderDialog()
 }
 async function sendRegion(a){
  showDialog('发送画板选区')
  renderDialog=null
  const token=uid(),data=await classroom.call('region',{anchorId:a.id})
  if(!dialog.open||renderDialog)return
  const img=new Image()
  img.src='data:image/png;base64,'+data.png
  img.alt='选区预览';img.className='regionImage';content.append(img)
  for(const src of data.sources)content.append(classroom.markdown(src.quotedMarkdown))
  const who=make('select'),comment=make('textarea')
  const source=classroom.findMessage(data.sources[0]?.sourceMessageId)
  for(const name of classroom.agentNames().filter(n=>!classroom.paused(n)))who.add(new Option('发送给 '+agentOption(name),name,false,name===source?.agent))
  who.setAttribute('aria-label','接收选区的 Agent')
  comment.maxLength=1500;comment.placeholder='想让 Agent 看哪里？（可选）';comment.rows=2
  const send=action('确认发送','send',async()=>{
   await classroom.call('request',{agent:who.value,pageId:a.pageId,anchorId:a.id,hash:data.hash,text:comment.value.trim()||'请查看这块手写选区及关联内容。'},token)
   dialog.close();toast(autoWake(who.value)?'选区已发给 '+agentOption(who.value):'选区已提交，等待 '+who.value+' 接收')
  },'primary')
  if(!who.options.length){send.disabled=true;content.append(make('p','还没有可接收的 Agent'))}
  content.append(who,comment,send)
 }
 function update(changed=false){
  if(changed){resetPins();draft=null;trace=[];knownPairs=[];motion.cancel();dialog.close();closePop()}
  enterFromLink()
  const newPair=pairs().find(p=>!knownPairs.some(old=>old[0]===p[0]&&old[1]===p[1]))
  knownPairs=pairs()
  if(!changed&&newPair&&!inFlight&&!motion.busy()&&!selected&&newPair.some(id=>find(id)?.pageId===page?.id)){
   pulse=newPair;showTrace(newPair)
   if(!pointer)lasso.highlight(newPair.map(find).find(a=>a.pageId===page?.id))
  }
  if(dialog.open&&renderDialog)renderDialog()
  schedule()
 }
 function changedPage(){
  pendingPins.ink=null
  motion.cancel();lasso.highlight(null);closePop()
  if(!renderDialog)dialog.close()
 }
 motion.bind(textBar,()=>draft,true);motion.bind(inkBar,()=>lasso.draft(),true)
 for(const [bar,get,close] of [[textBar,()=>draft,clearText],[inkBar,()=>lasso.draft(),lasso.clear]]){
  bar.querySelector('.aGrip').onclick=()=>commit(get())
  bar.querySelector('.closeBar').onclick=close
  bar.querySelector('.joinDraft').onclick=()=>choose(get())
 }
 el('copyInk').onclick=lasso.copy;el('deleteInk').onclick=lasso.remove
 el('separate').onclick=()=>{if(draft)classroom.separate(draft);clearText()}
 el('copyText').onclick=async()=>{
  const value=draft?.quotedMarkdown
  if(!value)return
  try{await navigator.clipboard.writeText(value);toast('已复制原文')}catch{prompt('复制原文',value)}
 }
 el('anchorList').onclick=()=>browse()
 el('closeAnchors').onclick=()=>dialog.close()
 dialog.onclose=()=>{renderDialog=null;removal.close()}
 edge.onclick=()=>{const a=find(edge.dataset.anchor);if(a)go(a).catch(error)}
 stream.addEventListener('scroll',()=>{
  if(!pop.hidden)closePop()
  if(!trace.length){
   const pair=pairs().find(p=>p.every(k=>!archived.has(k))&&p.some(k=>find(k)?.pageId===page?.id))
   if(pair)trace=pair
  }
  if(trace.length===2)showTrace(trace,950)
  schedule();motion.refresh()
 },{capture:true,passive:true})
 window.addEventListener('resize',()=>{closePop();schedule()})
 document.addEventListener('pointerdown',e=>{
  if(motion.busy()||e.target.closest('#anchorLayer,dialog,#anchorList'))return
  if(!pop.hidden)closePop()
  if(e.target===canvas&&tool==='lasso')pendingPins.ink=null
  if(draft&&e.target.closest('#stream'))clearText()
 },true)
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||$('dialog[open]'))return
  if(motion.busy())motion.cancel()
  else if(!pop.hidden)closePop()
  else if(currentMessage()||currentRegion()){resetPins();clearText();lasso.clear()}
  else return
  e.preventDefault()
 },true)
 return {text,locateRange,editing:id=>draft?.sourceMessageId===id,syncReferences,directAnswered:id=>answeredDirect.has(id),schedule,startMoving,movePaper,settlePaper,update,changedPage,resetPins,disconnect(){motion.cancel();closePop()}}
}
