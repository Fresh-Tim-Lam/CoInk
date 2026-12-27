function pageNavigator(){
 const dialog=el('pageManager'),browser=el('pageBrowser'),form=el('paperForm')
 const picker=el('inkPicker')
 const tiles=el('pageTiles'),info=el('pageInfo'),title=el('pagesTitle')
 const W=el('paperWidth'),H=el('paperHeight')
 let direct=false
 let data,section='',batch,editing,locked=false,serial=0,context
 const presets={landscape:[1600,1100],portrait:[1100,1600],squareSize:[1400,1400]}
 function action(label,name,callback,cls=''){
  const button=document.createElement('button')
  button.className=cls
  button.title=label
  button.setAttribute('aria-label',label)
  button.onclick=callback
  icon(button,name)
  return button
 }
 function problem(e){info.textContent=e.message}
 function tile(p){
  const box=document.createElement('article')
  const active=p.id===data.pageId
  const description=p.name||'第 '+p.number+' 页'
  const open=action(description,'check',()=>change(section==='trash'?'restore':section==='free'?'import':'open',p),'tile')
  open.firstChild.hidden=!active
  if(active)open.setAttribute('aria-current','page')
  const img=new Image()
  img.alt='';img.src='data:image/png;base64,'+p.preview
  const name=document.createElement('b'),size=document.createElement('small')
  name.textContent=p.name?p.number+' · '+p.name:description
  size.textContent=p.width+' × '+p.height
  open.append(img,name,size)
  box.append(open)
  if(section){
   const text=section==='trash'?'恢复此页':'添加副本'
   const apply=action(text,section==='trash'?'undo-2':'copy',()=>open.click())
   apply.append(text)
   const row=document.createElement('div')
   row.className='pickActions'
   if(section==='free'){
    const select=action('框选笔迹','scan',()=>pick(p))
    select.append('框选笔迹');select.disabled=!p.hasInk
    row.append(select)
    apply.lastChild.textContent='整页'
   }
   row.append(apply);box.append(row)
  }else{
   const bar=document.createElement('div')
   bar.className='tileActions'
   const before=action('前移','arrow-left',()=>change('move',p,{step:-1}))
   const after=action('后移','arrow-right',()=>change('move',p,{step:1}))
   const edit=action('改名与尺寸','settings-2',()=>paper(p))
   const copy=action('复制页面','copy',()=>change('duplicate',p))
   const trash=action('移入回收站','trash-2',()=>change('trash',p))
   before.disabled=p.number===1;after.disabled=p.number===data.total;trash.disabled=data.total===1
   if(trash.disabled)trash.title='至少保留一页'
   bar.append(before,after,edit,copy,trash)
   box.append(bar)
  }
  return box
 }
 async function list(next='',at,notice=''){
  const request=++serial
  try{
   const result=await classroom.call('pages',{section:next,batch:at})
   if(request!==serial||!dialog.open)return
   data=result;section=next;batch=data.offset/data.take
   context=[page.course,page.answer].join('/')
   const free=section==='free',trash=section==='trash'
   clearPicker();form.hidden=picker.hidden=true;browser.hidden=false
   title.textContent=trash?'回收站':free?'复制自由画板页':'页面管理'
   const def=data.defaultSize
   el('pageContext').textContent=data.title+' · '+data.total+' 页'+(section?'':'  ·  默认 '+def.width+' × '+def.height+' px')
   el('newPage').hidden=!!section
   el('importPage').hidden=!!section||!page.answer
   const trashButton=el('trashed')
   trashButton.replaceChildren(section?'返回页面':'回收站 '+data.trashCount)
   icon(trashButton,section?'arrow-left':'trash-2')
   tiles.replaceChildren(...data.pages.map(tile))
   if(!data.total)tiles.textContent='这里还没有页面'
   el('pageBatches').hidden=data.total<=data.take
   el('earlier').disabled=!batch;el('later').disabled=data.offset+data.take>=data.total
   el('pageRange').textContent=(batch+1)+' / '+Math.ceil(data.total/data.take)
   info.textContent=notice||(free?'点缩略图复制整页，或框选部分笔迹。原稿保留，留言不复制。':trash?'点选页面可恢复到原来的位置。':'点缩略图打开页面。用滑杆图标修改页名和尺寸。')
   tiles.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
  }catch(e){problem(e)}
 }
 async function change(op,p,extra={}){
  if(locked)return
  if(op==='save'&&p.id===page.id&&(extra.width!==canvas.width||extra.height!==canvas.height)&&
     (stroke||rubbing||pending.length||Object.keys(remote).length)){
   info.textContent='还有笔迹正在同步，请等双方抬笔后再调整。'
   return
  }
  locked=true
  try{
   await classroom.call('pageChange',{op,id:p?.id,pageId:data.pageId,...extra})
   if(op==='save'&&direct){
    dialog.close()
    toast('画布已调整为 '+extra.width+' × '+extra.height+' px'+(extra.makeDefault?'，已设为新页默认尺寸':''))
    return
   }
   if(['open','new','import','restore'].includes(op)){
    dialog.close()
    if(op==='import')toast('已加入手稿，原页保留在自由画板')
    return
   }
   const notice={trash:'已移入回收站，可在这里恢复。',duplicate:'已创建副本，正在编辑副本。',save:'页面设置已保存。'}[op]
   const target=op==='move'?Math.floor((p.number-1+extra.step)/data.take):op==='save'?batch:undefined
   await list('',target,notice)
  }catch(e){problem(e)}
  finally{locked=false}
 }
 async function pick(p){
  try{
   const request=++serial
   const source=await classroom.call('inkSource',{id:p.id})
   if(request!==serial||!dialog.open)return
   browser.hidden=true;picker.hidden=false
   title.textContent='框选笔迹'
   el('pageContext').textContent=(p.name||'自由画板 · 第 '+p.number+' 页')+' → '+data.title
   info.textContent='用笔或手指拖出范围，保留框内和穿过边界的整笔。文字按整块选取。'
   setupInkSelection(source,ids=>change('import',p,{selection:{ids,hash:source.hash}}))
  }catch(e){problem(e)}
 }
 el('backToPages').onclick=()=>list('free',batch)
 // Preview from the local ink layer only when opening this dialog. No page
 // thumbnails, live stroke listeners or full-size images during editing.
 const sketch=el('sizeSketch'),original=el('originalSheet')
 function showSketch(){
  const thumb=document.createElement('canvas')
  const k=Math.min(1,640/canvas.width,360/canvas.height)
  thumb.width=Math.round(canvas.width*k);thumb.height=Math.round(canvas.height*k)
  thumb.getContext('2d').drawImage(base,0,0,thumb.width,thumb.height)
  original.replaceChildren(thumb)
 }
 function growth(n,other){
  return Math.min(Math.round(n*1.5),4096,Math.floor(8388608/other))
 }
 function resizeSketch(w,h,valid){
  const frame=el('sizeSheet')
  frame.hidden=!valid
  const right=el('growRight'),down=el('growDown')
  right.disabled=!valid||growth(w,h)<=w
  down.disabled=!valid||growth(h,w)<=h
  right.title=right.disabled?'请检查尺寸或续一页':'增加 '+(growth(w,h)-w)+' px'
  down.title=down.disabled?'请检查尺寸或续一页':'增加 '+(growth(h,w)-h)+' px'
  if(!valid)return
  const k=Math.min((sketch.clientWidth-28)/w,(sketch.clientHeight-24)/h)
  const factor=Math.min(1,w/editing.width,h/editing.height)
  frame.style.width=w*k+'px';frame.style.height=h*k+'px'
  original.style.width=editing.width*factor*k+'px'
  original.style.height=editing.height*factor*k+'px'
 }
 el('growRight').onclick=()=>fill(growth(W.valueAsNumber,H.valueAsNumber),H.value)
 el('growDown').onclick=()=>fill(W.value,growth(H.valueAsNumber,W.valueAsNumber))
 new ResizeObserver(()=>{if(direct&&dialog.open)preview()}).observe(sketch)
 function preview(){
  const w=W.valueAsNumber,h=H.valueAsNumber
  const valid=W.validity.valid&&H.validity.valid&&w*h<=8388608
  for(const [id,[x,y]] of Object.entries(presets))el(id).classList.toggle('active',w===x&&h===y)
  const shape=el('paperShape')
  shape.hidden=!valid
  const k=64/Math.max(w,h)
  shape.style.width=w*k+'px';shape.style.height=h*k+'px'
  if(direct)resizeSketch(w,h,valid)
  const atLimit=direct&&valid&&el('growRight').disabled&&el('growDown').disabled
  const fullPage=atLimit&&editing.width===w&&editing.height===h
  el('continueCanvas').hidden=!fullPage
  el('savePaper').disabled=!valid
  el('sizeHint').textContent=!valid?'宽高限 320 至 4096 的整数，总像素不超过 8388608。':
   fullPage?'本页已达画布上限。可调整宽高比例，或按此尺寸续页，原页保留。':
   editing?.hasInk&&(w<editing.width||h<editing.height)?'缩小时，笔迹和锚点等比缩小，撤销记录会重置。重要原稿可先复制。':
   direct?w>editing.width||h>editing.height?'浅绿色为新增空间。笔迹和锚点保持原位，撤销记录会重置。':'可输入宽高，也可向右或向下扩展。每次增加一半，达到上限后可续页。':
   '可直接输入宽高。加号续页和新引用使用工作区默认尺寸。'
 }
 function fill(w,h){W.value=w;H.value=h;preview()}
 function paper(p){
  editing=p;info.textContent=''
  browser.hidden=true;form.hidden=false
  dialog.classList.toggle('directSize',direct)
  sketch.hidden=el('growPaper').hidden=!direct
  title.textContent=direct?'画布尺寸':p?'页面设置':'新建页面'
  el('cancelPaper').textContent=direct?'取消':'返回'
  el('pageName').value=p?.name||''
  el('useDefault').checked=false
  el('savePaper').textContent=direct?'应用到本页':p?'保存':'创建并打开'
  presets.workspaceSize=[data.defaultSize.width,data.defaultSize.height]
  for(const [id,size] of Object.entries(presets))el(id).onclick=()=>fill(...size)
  const {width,height}=p||data.defaultSize
  fill(width,height)
 }
 W.oninput=H.oninput=preview
 el('swapSize').onclick=()=>fill(H.value,W.value)
 form.onsubmit=e=>{
  e.preventDefault()
  change(editing?'save':'new',editing,{name:el('pageName').value,width:W.valueAsNumber,height:H.valueAsNumber,makeDefault:el('useDefault').checked})
 }
 el('canvasSize').onclick=()=>{
  const course=classroom.workspace()
  if(!ready||!page||!course)return toast('等待连接')
  direct=true;section='';picker.hidden=true
  data={pageId:page.id,defaultSize:course.defaultSize||{width:1600,height:1100}}
  context=[page.course,page.answer].join('/')
  const current={id:page.id,name:page.name,width:canvas.width,height:canvas.height,hasInk:!!page.items.length}
  const book=page.answer?classroom.manuscriptName(page.answer):'自由画板'
  el('pageContext').textContent=book+' · '+(page.name||'第 '+(indices.indexOf(index)+1)+' 页')+' · '+canvas.width+' × '+canvas.height+' px'
  el('pageContext').title=el('pageContext').textContent
  showSketch()
  paper(current)
  dialog.showModal();preview()
 }
 el('continueCanvas').onclick=()=>{
  if(!direct||el('continueCanvas').hidden)return
  change('new',null,{name:'',width:editing.width,height:editing.height,makeDefault:el('useDefault').checked})
 }
 el('count').onclick=()=>{
  direct=false;dialog.classList.remove('directSize')
  if(!ready||!page)return toast('等待连接')
  data=null;picker.hidden=true;info.textContent='正在加载…';form.hidden=browser.hidden=true
  title.textContent='页面管理';el('pageContext').textContent=''
  dialog.showModal();list()
 }
 el('closePages').onclick=()=>dialog.close()
 el('newPage').onclick=()=>paper()
 el('cancelPaper').onclick=()=>direct?dialog.close():list('',batch)
 el('trashed').onclick=()=>list(section?'':'trash')
 el('importPage').onclick=()=>list('free')
 el('earlier').onclick=()=>list(section,batch-1)
 el('later').onclick=()=>list(section,batch+1)
 function clearPicker(){
  el('inkSurface').replaceChildren()
  el('clearBox').onclick=el('addInk').onclick=null
 }
 dialog.onclose=()=>{serial++;clearPicker();original.replaceChildren();direct=false;dialog.classList.remove('directSize')}
 return {update(){
  if(!dialog.open||!data||locked)return
  if(context!==[page.course,page.answer].join('/')||data.pageId!==page.id){
   dialog.close();toast('另一台设备已切换页面')
  }else if(direct&&(editing.width!==canvas.width||editing.height!==canvas.height||editing.name!==page.name)){
   dialog.close();toast('另一台设备已修改页面设置，请重新打开')
  }else if(direct){
   editing.hasInk=!!page.items.length
  }
 }}
}

// Pick complete strokes, including sparse segments crossing a small selection.
function setupInkSelection(source,submit){
 const map=document.createElement('canvas'),context=map.getContext('2d'),confirm=el('addInk')
 map.id='inkMap';map.setAttribute('aria-label','拖动框选整笔')
 el('inkSurface').replaceChildren(map)
 map.width=source.width;map.height=source.height
 const layer=document.createElement('canvas')
 layer.width=map.width;layer.height=map.height
 const ink=layer.getContext('2d')
 for(const s of source.items)draw(ink,s)
 let start,pointer,chosen=[]
 function local(e){
  const r=map.getBoundingClientRect()
  return [(e.clientX-r.left)*map.width/r.width,(e.clientY-r.top)*map.height/r.height]
 }
 function reset(){
  pointer=null;chosen=[]
  context.clearRect(0,0,map.width,map.height)
  context.drawImage(layer,0,0)
  confirm.disabled=true;confirm.textContent='带入笔迹'
 }
 function mark(e,finish=false){
  const [x,y]=local(e)
  const left=Math.min(x,start[0]),right=Math.max(x,start[0]),top=Math.min(y,start[1]),bottom=Math.max(y,start[1])
  function inside([a,b]){return a>=left&&a<=right&&b>=top&&b<=bottom}
  function crosses([x0,y0],[x1,y1]){
   let lo=0,hi=1
   for(const [a,b,min,max] of [[x0,x1,left,right],[y0,y1,top,bottom]]){
    if(a===b){if(a<min||a>max)return false;continue}
    const u=(min-a)/(b-a),v=(max-a)/(b-a)
    lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v))
   }
   return lo<=hi
  }
  function hit(s){
   if(s.type==='text'){
    const [[a,b]]=s.p,lines=s.text.split('\n'),k=s.textScale||1
    context.font=(26*k)+'px "Microsoft YaHei",sans-serif'
    return lines.some((line,i)=>a<=right&&a+context.measureText(line).width>=left&&b+(32*i-26)*k<=bottom&&b+(32*i+6)*k>=top)
   }
   return s.p.some((pt,i)=>inside(pt)||i>0&&crosses(s.p[i-1],pt))
  }
  context.clearRect(0,0,map.width,map.height)
  context.globalAlpha=finish ? .17 : 1
  context.drawImage(layer,0,0)
  context.globalAlpha=1
  const scale=map.width/map.getBoundingClientRect().width
  context.fillStyle='#20856216';context.strokeStyle='#157565';context.lineWidth=scale*1.5
  context.fillRect(left,top,right-left,bottom-top)
  context.strokeRect(left,top,right-left,bottom-top)
  if(!finish)return
  const strokes=source.items.filter(hit)
  for(const s of strokes)draw(context,s)
  chosen=strokes.map(s=>s.id)
  confirm.disabled=!chosen.length
  confirm.textContent=chosen.length?'带入 '+chosen.length+' 项':'未选中笔迹'
 }
 map.onpointerdown=e=>{
  if(pointer!=null||e.button!==0)return
  e.preventDefault();reset()
  start=local(e);pointer=e.pointerId;map.setPointerCapture(pointer)
 }
 map.onpointermove=e=>{if(e.pointerId===pointer)mark(e)}
 map.onpointerup=e=>{if(e.pointerId===pointer){mark(e,true);pointer=null}}
 map.onpointercancel=e=>{if(e.pointerId===pointer)reset()}
 confirm.onclick=()=>{if(chosen.length)submit(chosen)}
 el('clearBox').onclick=reset
 reset()
}
