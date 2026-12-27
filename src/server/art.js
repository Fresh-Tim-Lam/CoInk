const {randomUUID:id,createHash}=require('crypto')
function requireValid(ok,msg){if(!ok)throw Error(msg)}
const {sizeOf}=require('./pages')
// Expand geometry into the same editable text and ink objects used by the pen.
function shapesToInk(shapes,artId,pg){
 const {width:WIDTH,height:HEIGHT}=sizeOf(pg)
 function point(p){
  requireValid(Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[0]<=WIDTH&&p[1]>=0&&p[1]<=HEIGHT,'坐标应为画板内的 [x, y]，请先读取 board 的宽高')
  return [p[0],p[1],1]
 }

 requireValid(Array.isArray(shapes)&&shapes.length>0&&shapes.length<=100,'每次请提交 1 到 100 个图形')
 const items=[]
 let count=0
 for(const s of shapes){
  requireValid(s&&typeof s==='object','无效图形')
  const {color='#197c68',width=4}=s
  requireValid(typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color)&&Number.isFinite(width)&&width>=1&&width<=40,'需要 #RRGGBB 颜色和 1 到 40 的线宽')
  function put(points,text){
   count+=points.length
   requireValid(count<=15000,'一组创作最多 15000 个点')
   const item={id:id(),artId,type:text?'text':'pen',width,color,p:points.map(point)}
   if(text)item.text=text
   items.push(item)
  }
  if(s.type==='text'){
   requireValid(typeof s.text==='string'&&s.text.trim()&&s.text.length<=1500,'文字应为 1 到 1500 个字符')
   put([[s.x,s.y]],s.text)
  }else if(s.type==='stroke'){
   requireValid(Array.isArray(s.points)&&s.points.length,'笔迹需要 points')
   put(s.points)
  }else if(s.type==='line'||s.type==='arrow'){
   put([s.from,s.to])
   if(s.type==='arrow'){
    const [x,y]=s.to,dx=x-s.from[0],dy=y-s.from[1],a=Math.atan2(dy,dx)
    const len=Math.min(Math.hypot(dx,dy)*.4,16+width*2)
    for(const angle of [a-.48,a+.48])put([s.to,[Math.min(WIDTH,Math.max(0,x-len*Math.cos(angle))),Math.min(HEIGHT,Math.max(0,y-len*Math.sin(angle)))]])
   }
  }else if(s.type==='rect'||s.type==='ellipse'){
   const {x,y,w,h}=s
   point([x,y]);point([x+w,y+h])
   requireValid(w>0&&h>0,'图形需要正数 w 和 h')
   if(s.type==='rect'){
    const corners=[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]
    put(corners.flatMap(p=>[p,p]))
   }else{
    put(Array.from({length:97},(_,i)=>{
     const angle=i*Math.PI/48
     return [x+w*(1+Math.cos(angle))/2,y+h*(1+Math.sin(angle))/2]
    }))
   }
  }else throw Error('图形类型应为 stroke、line、arrow、text、rect 或 ellipse')
 }
 return items
}
function addArt(pg,agent,{shapes,key,label='画板创作'}){
 requireValid(typeof key==='string'&&key.trim()&&key.length<=200,'请提供本次创作的去重键 key')
 requireValid(typeof label==='string'&&label.trim()&&label.length<=80,'标题为 1 到 80 字')
 const canonical=JSON.stringify([key,label,shapes],(_,value)=>{
  if(!value||typeof value!=='object'||Array.isArray(value))return value
  return Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]]))
 })
 const hash=createHash('sha256').update(canonical).digest('hex')
 const existing=pg.art?.find(a=>a.agent===agent&&a.key===key)
 if(existing){
  requireValid(existing.hash===hash,'去重键已用于其他内容')
  return {drawingId:existing.id,duplicate:true,withdrawn:existing.withdrawn}
 }
 const group={id:id(),agent,key,hash,label,count:shapes?.length,createdAt:new Date().toISOString(),withdrawn:false}
 const items=shapesToInk(shapes,group.id,pg)
 ;(pg.art??=[]).push(group)
 pg.items.push(...items)
 return {drawingId:group.id,items:items.length}
}
function setArt(pg,groupId,withdrawn,agent){
 const group=pg.art?.find(a=>a.id===groupId)
 requireValid(group&&(!agent||group.agent===agent),'未找到对应创作或作者不符')
 requireValid(typeof withdrawn==='boolean','请选择撤回或恢复')
 group.withdrawn=withdrawn
 return {drawingId:groupId,withdrawn}
}
module.exports={addArt,setArt}
