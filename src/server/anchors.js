const {randomUUID:id}=require('crypto')
const {visibleItems}=require('../shared/draw')
const geometry=require('../shared/selection')
const {sizeOf}=require('./pages')
function check(ok,text){if(!ok)throw Error(text)}
const string=(s,len)=>typeof s==='string'&&s.length>0&&s.length<=len
const stamp=()=>new Date().toISOString()
function validatePage(pg,m){
 check(pg.id===m.pageId&&(pg.revision||0)===(m.revision||0),'页面已变化，请重新选取')
}
function fresh(c,pg,a,source){
 const base={id:id(),createdAt:stamp(),kind:a.kind}
 if(a.kind==='ink'){
  validatePage(pg,a)
  const {width,height}=sizeOf(pg)
  check(Array.isArray(a.points)&&a.points.length>=3&&a.points.length<=192&&a.points.every(p=>
   Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[1]>=0&&p[0]<=width&&p[1]<=height),'圈选范围无效')
  const {w,h}=geometry.bounds(a.points)
  check(w>=2&&h>=2,'请圈选更大的区域')
  return {...base,pageId:pg.id,points:a.points}
 }
 const {sourceMessageId,sourceBlockId,quotedMarkdown,quotedLatex='',sourceRange}=a
 const msg=source(sourceMessageId)
 check(a.kind==='message'&&msg&&string(sourceBlockId,160)&&sourceBlockId.startsWith(msg.id+'-')&&
  string(quotedMarkdown,250000)&&typeof quotedLatex==='string'&&quotedLatex.length<=250000,'未找到会话原文')
 const out={...base,sourceMessageId,sourceBlockId,quotedMarkdown,quotedLatex}
 if(sourceRange){
  const {start,end,endBlock}=sourceRange
  check([start,end].every(n=>Number.isInteger(n)&&n>=0&&n<=5000000)&&
   (endBlock===undefined?end>start:/^block\d+$/.test(endBlock)),'文字范围无效')
  out.sourceRange={start,end,endBlock}
 }
 return out
}
function adjacent(c,key){
 const keys=new Set((c.pairs||[]).filter(p=>p.includes(key)).flat())
 return (c.anchors||[]).filter(a=>keys.has(a.id)&&a.id!==key)
}
// Only resolve explicit references. Linked images are validated separately.
function references(c,rows){
 if(rows===undefined)return []
 check(Array.isArray(rows)&&rows.length<=16,'每条消息最多引用 16 处原文')
 const used=new Set()
 let length=0
 return rows.map(row=>{
  const a=c.anchors?.find(x=>x.id===row?.id&&x.kind==='message')
  check(a&&!used.has(a.id),'会话锚点已删除或重复，请移除后重新引用')
  used.add(a.id)
  const comment=row.comment??''
  check(typeof comment==='string'&&comment.length<=1500,'每段引用的批注最多 1500 字')
  length+=a.quotedMarkdown.length+comment.length
  check(length<=24000,'引用内容过长，请分开发送')
  return {...a,comment:comment.trim()}
 })
}
function describeReferences(rows){
 return rows.map((r,i)=>'引用 '+(i+1)+(r.imageNumbers?'（关联选区见图 '+r.imageNumbers.join('、')+'）':'')+'\n'+r.quotedMarkdown+(r.comment?'\n\n批注 '+(i+1)+'　'+r.comment:'')).join('\n\n')
}
// Preserve the order shown in the composer. Resolve ink only via direct
// edges from the quoted messages. Never follow a region to other messages.
function linkedAreas(c,refs,selected){
 if(selected===undefined)return []
 check(Array.isArray(selected)&&selected.length<=16,'每次最多附上 16 个选区，请调整附图')
 const seen=new Set()
 return selected.map(entry=>{
  const area=c.anchors?.find(a=>a.kind==='ink'&&a.id===entry?.id)
  check(area&&!seen.has(area.id),'关联选区已删除或重复，请重新选择')
  seen.add(area.id)
  const linked=new Set(adjacent(c,area.id).map(a=>a.id))
  const matches=refs.filter(r=>linked.has(r.id))
  check(matches.length&&Array.isArray(entry.refs)&&entry.refs.length===matches.length&&matches.every((r,i)=>r.id===entry.refs[i]),'选区关联已变化，请重新核对附图')
  return {area,matches,hash:entry.hash}
 })
}
function boardLinks(c,pg){
 return (c.anchors||[]).filter(a=>a.pageId===pg.id).map(a=>({
  ...a,linked:adjacent(c,a.id).map(b=>b.kind==='ink'?{id:b.id,pageId:b.pageId,kind:b.kind}:b)
 }))
}
function connect(c,pg,m,source=id=>c.messages.find(msg=>msg.id===id)){
 const anchors=(c.anchors||[]).slice(),pairs=(c.pairs||[]).slice()
 const find=key=>{const a=anchors.find(x=>x.id===key);check(a,'锚点已不存在');return a}
 function resolve(value){
  if(typeof value==='string')return find(value)
  check(value&&typeof value==='object','缺少锚点')
  const a=fresh(c,pg,value,source)
  const existing=anchors.find(b=>b.kind===a.kind&&(a.kind==='ink'?
   b.pageId===a.pageId&&JSON.stringify(b.points)===JSON.stringify(a.points):
   b.sourceBlockId===a.sourceBlockId&&b.quotedMarkdown===a.quotedMarkdown&&JSON.stringify(b.sourceRange)===JSON.stringify(a.sourceRange)))
  if(existing)return existing
  anchors.push(a)
  return a
 }
 if(m.op==='unlink'){
  const a=find(m.a),b=find(m.b)
  c.pairs=pairs.filter(p=>!p.includes(a.id)||!p.includes(b.id))
  return {}
 }
 if(m.op==='remove'||m.op==='removeMany'){
  const ids=m.op==='remove'?[m.a]:m.ids
  check(Array.isArray(ids)&&ids.length>0,'请选择要删除的锚点')
  const selected=new Set(ids)
  // Validate the entire selection before committing either collection.
  const keep=anchors.filter(a=>!selected.has(a.id))
  check(anchors.length-keep.length===selected.size,'锚点已不存在，请重新选择')
  const links=pairs.filter(pair=>!pair.some(id=>selected.has(id)))
  c.anchors=keep
  c.pairs=links
  return {removed:selected.size,unlinked:pairs.length-links.length}
 }
 check(m.op==='pin'||m.op==='pair','未知锚点操作')
 const a=resolve(m.a),b=m.op==='pair'?resolve(m.b):null
 if(b){
  check(a.id!==b.id,'请选择两个不同的锚点')
  if(!pairs.some(p=>p.includes(a.id)&&p.includes(b.id)))pairs.push([a.id,b.id])
 }
 c.anchors=anchors;c.pairs=pairs
 return {a:a.id,b:b?.id}
}
// Commit ink and every fully covered region together. The same operation replays
// exact coordinates on undo, without accumulating rounding error.
function transform(c,pg,m,w){
 validatePage(pg,m)
 const ledger=w.inkEdits??=new Map()
 const anchors=(c.anchors||[]).filter(a=>a.pageId===pg.id)
 let change,token=m.token
 if(token){
  change=ledger.get(token)
  check(change?.page===pg.id&&change.revision===(pg.revision||0),'该操作已过期')
 }else{
  const {x,y,k}=m.matrix||{}
  check([x,y,k].every(Number.isFinite)&&k>=.05&&k<=20&&Math.abs(x)<100000&&Math.abs(y)<100000,'调整范围无效')
  check(Array.isArray(m.ids)&&m.ids.length,'未选择笔迹')
  const ids=new Set(m.ids),ink=visibleItems(pg),picked=ink.filter(s=>ids.has(s.id))
  check(picked.length===ids.size,'笔迹已变化，请重新圈选')
  const {width,height}=sizeOf(pg)
  const bounded=([a,b])=>a>=-.001&&a<=width+.001&&b>=-.001&&b<=height+.001
  const items=picked.map(s=>{
   const out=geometry.transform(s,m.matrix)
   check(out.width>0&&out.width<=60&&(out.textScale??1)<=8&&(out.textScale??1)>=.05&&out.p.every(([a,b])=>Math.abs(a)<10000&&Math.abs(b)<10000),'缩放幅度过大')
   check(out.p.some(bounded),'请将选区留在画板内')
   return [s,out]
  })
  const regions=[]
  for(const a of anchors){
   const contents=geometry.select(ink,a.points)
   if(!contents.length||!contents.every(s=>ids.has(s.id)))continue
   const next=geometry.map(a.points,m.matrix)
   check(next.every(bounded),'移动后锚点将超出画板')
   regions.push([a,{...a,points:next}])
  }
  change={items,regions,page:pg.id,revision:pg.revision||0}
  token=id()
 }
 const from=m.token&&m.undo?1:0
 const update=(current,rows)=>{
  const old=new Map(current.map(v=>[v.id,v]))
  const next=new Map()
  for(const pair of rows){
   const v=pair[from]
   check(old.get(v.id)===v||JSON.stringify(old.get(v.id))===JSON.stringify(v),'内容已被其他操作修改')
   next.set(v.id,pair[1-from])
  }
  return current.map(v=>next.get(v.id)||v)
 }
 const items=update(pg.items,change.items)
 if(change.regions.length)c.anchors=update(c.anchors,change.regions)
 pg.items=items
 ledger.set(token,change)
 if(ledger.size>40)ledger.delete(ledger.keys().next().value)
 return {token,moved:change.regions.map(([a])=>a.id)}
}
module.exports={connect,transform,adjacent,boardLinks,references,describeReferences,linkedAreas}
