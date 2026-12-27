// The lasso is local. Only a deliberate edit or pin commits anything to the book.
function lassoTool(onChange){
 const geo=InkGeometry
 let selection=null,gesture=null,focus=null,busy=false,focusTimer
 const bound=(n,min,max)=>Math.min(max,Math.max(min,n))
 const unit=()=>canvas.width/(canvas.getBoundingClientRect().width||1)
 const clip=p=>[bound(p[0],0,canvas.width),bound(p[1],0,canvas.height)]
 const identity=()=>({x:0,y:0,k:1})
 const valid=()=>selection&&selection.pageId===page?.id&&selection.revision===(page.revision||0)
 function set(points){
  selection=points?{kind:'ink',points,pageId:page.id,revision:page.revision||0}:null
  onChange();paint(true)
 }
 function clear(){gesture=null;if(selection)set(null)}
 function members(){
  if(!valid())return []
  const ids=new Set(selection.ids)
  return selection.ids?visibleItems(page).filter(s=>ids.has(s.id)):geo.select(visibleItems(page),selection.points)
 }
 function redraw(){
  if(!valid()){if(selection)clear();return}
  onChange()
 }
 function shape(poly,color,fill,closed=true){
  ctx.save()
  const u=unit()
  ctx.strokeStyle=color;ctx.lineWidth=1.65*u
  ctx.fillStyle=fill;ctx.setLineDash([5*u,4*u])
  ctx.beginPath();poly.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y))
  if(closed)ctx.closePath()
  ctx.fill('evenodd');ctx.stroke();ctx.restore()
 }
 function highlight(a){
  focus=a;clearTimeout(focusTimer)
  if(a)focusTimer=setTimeout(()=>{focus=null;paint(true)},2100)
  paint(true)
 }
 function paintOverlay(){
  if(focus&&focus.pageId===page?.id&&!gesture&&!valid())shape(focus.points,'#137963','#1aa67b1f')
  if(gesture?.kind==='outline'){shape(gesture.points,'#11806c','#27b29113',false);return}
  if(!valid())return
  const points=gesture?geo.map(selection.points,gesture.matrix):selection.points
  if(gesture){
   ctx.clearRect(0,0,canvas.width,canvas.height)
   for(const s of visibleItems(page))draw(ctx,gesture.ids.has(s.id)?geo.transform(s,gesture.matrix):s)
  }
  shape(points,'#12836d','#0ca38013')
  const box=geo.bounds(points),u=unit()
  ctx.save()
  ctx.fillStyle='white';ctx.strokeStyle='#137763';ctx.lineWidth=u*1.8
  ctx.beginPath();ctx.arc(box.r,box.b,6*u,0,Math.PI*2);ctx.fill();ctx.stroke()
  ctx.restore()
 }
 function down(p){
  if(busy)return
  if(valid()){
   const b=geo.bounds(selection.points)
   const scale=Math.hypot(p[0]-b.r,p[1]-b.b)<14*unit()
   const items=members()
   if(items.length&&(scale||geo.inside(selection.points,p))){
    gesture={kind:scale?'scale':'move',b,start:p,ids:new Set(items.map(s=>s.id)),matrix:identity()}
    onChange();return
   }
  }
  gesture={kind:'outline',points:[clip(p)]}
  set(null)
 }
 function move(p){
  const g=gesture
  if(!g)return
  if(g.kind==='outline'){
   const q=clip(p),last=g.points.at(-1)
   if(Math.hypot(q[0]-last[0],q[1]-last[1])<1.8*unit())return
   if(g.points.length>=380)g.points=g.points.filter((_,i)=>!(i%2))
   g.points.push(q)
  }else{
   const {b,start}=g
   if(g.kind==='scale'){
    const lim=Math.min(10,(canvas.width-b.x)/b.w,(canvas.height-b.y)/b.h)
    const k=bound(Math.hypot(p[0]-b.x,p[1]-b.y)/Math.max(1,Math.hypot(start[0]-b.x,start[1]-b.y)),.12,lim)
    g.matrix={k,x:b.x*(1-k),y:b.y*(1-k)}
   }else g.matrix={k:1,x:bound(p[0]-start[0],-b.x,canvas.width-b.r),y:bound(p[1]-start[1],-b.y,canvas.height-b.b)}
  }
  paint(true)
 }
 function cancel(){if(gesture){gesture=null;paint(true);onChange()}}
 async function up(p){
  if(!gesture)return
  move(p)
  const g=gesture
  gesture=null
  if(g.kind==='outline'){
   let points=g.points
   const b=geo.bounds(points)
   if(points.length<3||b.w<6*unit()||b.h<6*unit()){set(null);return}
   if(points.length>180)points=points.filter((_,i)=>!(i%Math.ceil(points.length/180)))
   set(points)
   return
  }
  const {matrix,ids}=g
  if(!valid()||Math.abs(matrix.k-1)<.002&&Math.hypot(matrix.x,matrix.y)<unit()){cancel();onChange();paint(true);return}
  const prev=selection
  busy=true
  try{
   const result=await classroom.call('transform',{pageId:prev.pageId,revision:prev.revision,ids:[...ids],matrix})
   if(selection!==prev||!valid())return
   historyFor().undo.push({token:result.token});historyFor().redo=[]
   set(geo.map(prev.points,matrix).map(clip))
   selection.ids=[...ids];buttons()
  }catch(e){toast(e.message);paint(true)}
  finally{busy=false;onChange()}
 }
 async function replay(op,key,h){
  if(busy){h[key].push(op);return}
  busy=true;clear()
  try{
   await classroom.call('transform',{pageId:page.id,revision:page.revision||0,token:op.token,undo:key==='undo'})
   h[key==='undo'?'redo':'undo'].push(op)
  }catch(e){toast(e.message)}
  finally{busy=false;buttons()}
 }
 function copy(){
  const items=members()
  if(!items.length)return toast('选区里还没有笔迹')
  const b=geo.bounds(selection.points),offset=20*unit()
  const m={k:1,x:b.r+offset<canvas.width?offset:-Math.min(b.x,offset),y:b.b+offset<canvas.height?offset:-Math.min(b.y,offset)}
  const copies=items.map(s=>{
   const out=geo.transform(s,m);out.id=uid();delete out.artId
   return out
  })
  const poly=geo.map(selection.points,m)
  edit([],copies)
  set(poly);selection.ids=copies.map(s=>s.id)
 }
 function remove(){
  const items=members()
  if(!items.length)return toast('选区里还没有笔迹')
  clear();edit(items,[])
 }
 function locate(a,edit=false){
  if(!page||a.pageId!==page.id)return
  if(edit){select('lasso');set(a.points)}
  const r=canvas.getBoundingClientRect(),s=stage.getBoundingClientRect(),b=geo.bounds(a.points)
  const x=r.left+(b.x+b.w/2)*r.width/canvas.width,y=r.top+(b.y+b.h/2)*r.height/canvas.height
  if(x-b.w/unit()/2<s.left||x+b.w/unit()/2>s.right||y-b.h/unit()/2<s.top||y+b.h/unit()/2>s.bottom){
   moveView({x,y},{x:s.left+s.width/2,y:s.top+s.height/2},Math.min(1,.85*s.width*unit()/b.w,.85*s.height*unit()/b.h))
  }
  if(!edit)highlight(a)
 }
 return {down,move,up,cancel,clear,copy,remove,highlight,locate,paintOverlay,redraw,replay,
  hasOverlay:()=>!!(gesture||valid()||focus&&focus.pageId===page?.id),
  draft:()=>valid()&&!gesture?selection:null,hasInk:()=>members().length>0,active:()=>!!gesture}
}
