// Pointer capture stays on the original button while the complete toolbar folds.
function anchorMotion({targets,connect,done}){
 const reduce=matchMedia('(prefers-reduced-motion: reduce)')
 const clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
 const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
 function center(n){const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}}
 const position=e=>({x:e.clientX,y:e.clientY})
 const marble=document.createElement('div')
 marble.className='anchorMarble';marble.hidden=true;document.body.append(marble)
 let g=null
 function draw(s,x,y,fold,size=1,stretch=1,angle=0){
  const h=s.home,k=clamp(fold,0,1)
  const tx=x-s.start.x+(s.start.x-h.x)*fold
  const ty=y-s.start.y+(s.start.y-h.y)*fold
  const sx=1-fold+fold*22*stretch*size/h.w,sy=1-fold+fold*22*size/Math.sqrt(stretch)/h.h
  const style=s.carrier.style
  style.setProperty('--pose','translate3d('+tx+'px,'+ty+'px,0) rotate('+(k===1?angle:0)+'rad) scale('+sx+','+sy+')')
  style.setProperty('--fill',clamp((k-.18)/.72,0,1)*100+'%')
  style.setProperty('--curve',(14+(h.w/2-14)*k)+'px / '+(14+(h.h/2-14)*k)+'px')
  style.setProperty('--details',clamp(1-k*2.1,0,1))
  s.fold=fold
 }
 function pulse(node){
  if(!node||reduce.matches)return
  node.animate([{scale:'1'},{scale:'.82',offset:.17},{scale:'1.24',offset:.4},{scale:'.96',offset:.75},{scale:'1'}],{duration:385,easing:'ease-out'})
 }
 function cool(t){
  if(!t)return
  const face=t.node.firstElementChild
  face.style.transform=''
  t.node.classList.remove('attract','caught')
 }
 function track(s){
  const p=s.last
  let best=null,d=92
  for(const t of targets(s.ref)){
   const q=center(t.node),bar=t.node.closest('.aBar')
   let gap=dist(p,q)
   // Accept the full receiving toolbar and draw the bead into its grip.
   if(bar){
    const box=bar.getBoundingClientRect()
    gap=Math.min(gap,Math.hypot(p.x-clamp(p.x,box.left,box.right),p.y-clamp(p.y,box.top,box.bottom)))
   }
   if(gap<d){d=gap;best={...t,q}}
  }
  const same=best&&s.near?.node===best.node
  if(!same)cool(s.near)
  s.near=best
  const active=!!best&&d<(same&&s.hit?51:40)
  const f=clamp(1-d/92,0,1)
  if(best){
   const {node,q}=best,face=node.firstElementChild
   const shift=reduce.matches?0:Math.sin(Math.PI*f)*8/(dist(p,q)||1)
   face.style.transform='translate('+((p.x-q.x)*shift)+'px,'+((p.y-q.y)*shift)+'px) scale('+(1+.5*f)+')'
   node.classList.add('attract');node.classList.toggle('caught',active)
   if(active&&(!s.hit||!same))pulse(face)
  }
  s.hit=active
  const t=active?.88:f*f*.55
  s.aim=best?{x:p.x+(best.q.x-p.x)*t,y:p.y+(best.q.y-p.y)*t}:p
 }
 function follow(s,now){
  if(s!==g||s.returning)return
  const dt=clamp((now-(s.tick||now-16))/1000,.002,.032)
  s.tick=now
  const m=s.drawn,x=s.aim.x-m.x,y=s.aim.y-m.y,step=reduce.matches?1:1-Math.exp(-dt*(s.hit?32:66))
  m.x+=x*step;m.y+=y*step
  const distance=Math.hypot(x,y)
  const fold=reduce.matches||!s.toolbar?1:1-(1-clamp((now-s.since)/190,0,1))**3
  draw(s,m.x,m.y,fold,s.hit?.79:1,1+Math.min(.24,distance*.009),Math.atan2(y,x))
  s.run=distance>.1||fold<1?requestAnimationFrame(t=>follow(s,t)):null
 }
 function start(s){
  if(g!==s||s.moving)return
  clearTimeout(s.timer)
  s.moving=true;s.drawn={...s.start};s.since=performance.now()
  const node=s.toolbar||s.node,r=node.getBoundingClientRect()
  s.home={...center(node),w:r.width,h:r.height}
  s.carrier=s.toolbar||marble
  if(!s.toolbar){
   marble.hidden=false;marble.style.left=(s.start.x-11)+'px';marble.style.top=(s.start.y-11)+'px'
   s.home={...s.start,w:22,h:22}
   node.classList.add('vacant')
  }
  document.body.classList.add('pairing')
  s.carrier.classList.add('folding')
  track(s);follow(s,s.since)
 }
 function restore(s){
  s.node.classList.remove('vacant')
  s.carrier?.classList.remove('folding')
  marble.hidden=true;document.body.classList.remove('pairing')
  g=null;done()
 }
 function run(ms,step,finish){
  const since=performance.now()
  function frame(now){
   const t=reduce.matches?1:clamp((now-since)/ms,0,1)
   step(t)
   if(t<1)requestAnimationFrame(frame);else finish()
  }
  frame(since)
 }
 function release(s,hit){
  s.returning=true;cancelAnimationFrame(s.run)
  const dest=hit?s.near.q:s.start
  const p=s.drawn,d=dist(p,dest),initial=s.fold
  cool(s.near)
  function open(){
   if(hit)pulse(s.near.node)
   // A successful drop ends at the receiver. Only misses unfold at the origin.
   if(hit){
    if(s.toolbar)s.toolbar.hidden=true
    restore(s)
    connect(s.ref,s.near.ref)
    return
   }
   if(!s.toolbar){restore(s);pulse(s.node);return}
   const from=s.fold
   run(270,t=>{
    const f=from*(1-t)**3*(1-3.15*t)
    draw(s,s.start.x,s.start.y,f)
   },()=>restore(s))
  }
  if(!hit&&d<9)return open()
  run(hit?clamp(125+d*.5,125,235):clamp(230+d*.37,260,475),t=>{
   const k=hit?1-(1-t)**3:1-(1-t)**3*(1+(1.6-3.7*t)*t)
   const lift=hit?0:Math.min(42,d*.14)*Math.sin(Math.PI*k)
   draw(s,p.x+(dest.x-p.x)*k,p.y+(dest.y-p.y)*k-lift,initial+(1-initial)*clamp(t*3,0,1),
    hit?1-.69*t*t:1,1+(hit?0:Math.sin(Math.PI*t)*.26),Math.atan2(dest.y-p.y,dest.x-p.x))
  },open)
 }
 function finish(e,cancel){
  const s=g
  if(!s||s.returning||e.pointerId!==s.id)return
  clearTimeout(s.timer)
  if(!s.moving){g=null;done();return}
  if(!cancel){s.last=position(e);track(s)}
  s.origin.suppressUntil=performance.now()+380
  release(s,!cancel&&s.hit)
 }
 function bind(origin,read,toolbar=false){
  origin.addEventListener('contextmenu',e=>e.preventDefault())
  origin.addEventListener('pointerdown',e=>{
   if(g||e.button!==0)return
   const ref=read()
   if(!ref)return
   origin.suppressUntil=0
   const node=e.target.closest('button')||origin
   const p=position(e)
   g={id:e.pointerId,node,origin,ref,toolbar:toolbar?origin:null,start:p,last:p}
   node.setPointerCapture(e.pointerId)
   const s=g
   if(toolbar)s.timer=setTimeout(()=>start(s),270)
  })
  origin.addEventListener('click',e=>{
   if(e.detail&&(performance.now()<origin.suppressUntil||g?.moving)){e.preventDefault();e.stopImmediatePropagation()}
  },true)
 }
 document.addEventListener('pointermove',e=>{
  const s=g
  if(!s||s.returning||s.id!==e.pointerId)return
  s.last=position(e)
  if(!s.moving){
   if(dist(s.last,s.start)<7||s.toolbar&&!s.node.classList.contains('aGrip'))return
   start(s)
  }
  track(s)
  if(!s.run)s.run=requestAnimationFrame(t=>follow(s,t))
 },true)
 for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>finish(e,type!=='pointerup'),true)
 const cancel=()=>{if(g)finish({pointerId:g.id},true)}
 window.addEventListener('blur',cancel)
 return {bind,cancel,pulse,busy:()=>!!g,refresh(){if(g?.moving&&!g.returning)track(g)}}
}
