// Volatile collaboration. Never store these events in a page or replay old
// positions on reconnect. Only negotiated clients receive this protocol.
const {sizeOf}=require('./pages')
const roles=new Set(['speaker','writer','viewer'])
module.exports=function presenceRoom(peers,current,locate){
 let sequence=0,scope,revision,pageId,lastRoster
 const agentTimes=new Map()
 const members=()=>peers().filter(p=>p.coop)
 const sharing=p=>p.share&&!p.follow
 function profile(w){
  return w.coop?{slot:w.slot,role:w.role,share:w.share,follow:w.follow,across:!!w.follow&&w.across}:{}
 }
 function join(w,m){
  if(m.coop!==1)return
  w.coop=true;w.slot=++sequence
  w.role=roles.has(m.role)?m.role:'writer'
  w.share=false;w.follow=null
 }
 function sync(){
  const people=members()
  for(const w of people){
   if(w.follow&&!people.some(p=>p.id===w.follow&&sharing(p)))w.follow=null
  }
  const rows=people.map(p=>({id:p.id,name:p.label,...profile(p),...locate?.(p)}))
  const packet=JSON.stringify({type:'room',people:rows})
  if(lastRoster===packet)return
  lastRoster=packet
  for(const w of people)w.send(packet)
 }
 function pageChanged(pg){
  const next=pg.course||'main'
  if(pageId!==pg.id||revision!==(pg.revision||0)||scope!==next){
   for(const w of members()){
    if(!w.personal||scope&&scope!==next)w.follow=null
    if(scope&&scope!==next)w.share=false
   }
   agentTimes.clear()
   scope=next;pageId=pg.id;revision=pg.revision||0
   sync()
  }
 }
 function configure(w,m){
  if(!w.coop)throw Error('请刷新页面后使用协作功能')
  if(m.op==='profile'){
   if(!roles.has(m.role)||typeof m.share!=='boolean')throw Error('请选择协作角色')
   w.role=m.role;w.share=m.share
  }else if(m.op==='follow'){
   if(m.id!==null){
    const target=members().find(p=>p.id===m.id)
    if(!target||target===w||!sharing(target))throw Error('对方暂未共享视角')
   }
   w.follow=m.id;w.across=m.across===true&&!!w.personal
  }
  sync()
  return {ok:true}
 }
 function valid(pg,p){
  const {width,height}=sizeOf(pg)
  return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[1]>=0&&p[0]<=width&&p[1]<=height
 }
 function emit(packet,match){
  let body,n=0
  for(const p of members()){
   if(!match(p)||p.bufferedAmount>32768)continue
   p.send(body??=JSON.stringify(packet));n++
  }
  return n
 }
 function receive(w,m){
  if(!w.coop)return
  const pg=current(w)
  if(m.page!==pg.id||m.revision!==(pg.revision||0)||!valid(pg,m.at))return
  const now=Date.now()
  // Permit two packets to arrive together after jitter, bound sustained traffic.
  if(m.type==='camera'){
   if(!sharing(w)||w.cameraAt>now+45)return
   w.cameraAt=Math.max(now,w.cameraAt||0)+45
   emit({type:'camera',page:m.page,revision:m.revision,at:m.at,by:w.id},p=>p.follow===w.id&&current(p)===pg)
  }else{
   if(w.cueAt>now+32)return
   const laser=m.laser===true,points=laser?m.points:undefined
   if(laser&&(!Array.isArray(points)||!points.length||points.length>8||!points.every(p=>valid(pg,p))))return
   w.cueAt=Math.max(now,w.cueAt||0)+32
   emit({type:'cue',page:m.page,revision:m.revision,by:w.id,at:m.at,laser,points,first:laser&&m.first===true},p=>p!==w&&current(p)===pg)
  }
 }
 function point(agent,pg,m){
  if(m.revision!==(pg.revision||0))throw Error('请重新读取 board 并核对画布版本')
  if(!Array.isArray(m.points)||!m.points.length||m.points.length>32||!m.points.every(p=>valid(pg,p)))throw Error('需要 1 到 32 个页内坐标')
  const now=Date.now()
  if(now-agentTimes.get(agent)<40)throw Error('指示过快')
  agentTimes.set(agent,now)
  const recipients=emit({type:'cue',page:pg.id,revision:m.revision,agent,points:m.points},p=>current(p)===pg)
  return {recipients,pageId:pg.id}
 }
 return {profile,join,sync,pageChanged,configure,receive,point}
}
