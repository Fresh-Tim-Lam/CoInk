const {randomUUID}=require('crypto')
const {visibleItems}=require('../shared/draw')
const standard=Object.freeze({width:1600,height:1100})
function sizeOf(pg){return {width:pg.width||standard.width,height:pg.height||standard.height}}
function validateSize({width,height}){
 if(![width,height].every(n=>Number.isInteger(n)&&n>=320&&n<=4096)||width*height>8388608)
  throw Error('宽高各为 320 至 4096 的整数，总像素不能超过 8388608')
 return {width,height}
}
const belongs=(p,c,answer)=>(p.course||'main')===c.id&&p.answer===answer
const blank=(c,answer,size=c.defaultSize||standard)=>({id:randomUUID(),course:c.id,answer,...size,items:[],chat:[]})

// Keep the original origin. Growing adds blank space. Shrinking contains the whole old sheet.
function resize(pg,size,c){
 const old=sizeOf(pg)
 if(old.width===size.width&&old.height===size.height)return
 const factor=Math.min(1,size.width/old.width,size.height/old.height)
 if(factor<1){
  for(const a of c.anchors||[])if(a.pageId===pg.id)a.points=a.points.map(([x,y])=>[x*factor,y*factor])
  for(const s of pg.items){
   s.p=s.p.map(([x,y,p])=>[x*factor,y*factor,p])
   if(s.type==='text')s.textScale=(s.textScale||1)*factor
   else s.width*=factor
  }
 }
 Object.assign(pg,size,{revision:(pg.revision||0)+1})
}
function pageManager({book,current,thumbnail,digest}){
 function list(c,m){
  const pg=current()
  const trash=m.section==='trash',free=m.section==='free'
  if(free&&!pg.answer)throw Error('请先打开引用手稿')
  const active=p=>belongs(p,c,pg.answer)
  const group=book.pages.filter(active)
  const removed=(book.trash||[]).filter(active)
  const source=trash?removed:free?book.pages.filter(p=>belongs(p,c,undefined)):group
  const take=18,position=source.indexOf(pg)
  const offset=Math.max(0,Math.min(Math.floor((source.length-1)/take),Number.isInteger(m.batch)?m.batch:Math.floor(position/take)))*take
  return {
   pageId:pg.id,defaultSize:c.defaultSize||standard,trashCount:removed.length,offset,take,
   total:source.length,title:pg.answer?(c.answers.find(a=>a.id===pg.answer)?.name||'引用手稿 '+(c.answers.findIndex(a=>a.id===pg.answer)+1)):'自由画板',
   pages:source.slice(offset,offset+take).map((p,i)=>({
    id:p.id,name:p.name,...sizeOf(p),number:offset+i+1,preview:thumbnail(p),hasInk:!!p.items.length
   }))
  }
 }
 function change(c,m){
  const pg=current(),group=book.pages.filter(p=>belongs(p,c,pg.answer))
  if(m.pageId!==pg.id)throw Error('另一台设备已翻页，请重新打开页面管理')
  const target=group.find(p=>p.id===m.id)
  function go(p){book.index=book.pages.indexOf(p)}
  function insert(p,at){
   const i=group[at]?book.pages.indexOf(group[at]):book.pages.indexOf(group.at(-1))+1
   book.pages.splice(i,0,p)
   go(p)
  }
  if(m.op==='restore'){
   const p=book.trash?.find(p=>p.id===m.id&&belongs(p,c,pg.answer))
   if(!p)throw Error('该页已恢复')
   book.trash.splice(book.trash.indexOf(p),1)
   insert(p,p.oldPosition)
   delete p.oldPosition
   return
  }
  if(m.op==='new'||m.op==='save'){
   const size=validateSize(m)
   if(typeof m.name!=='string'||m.name.trim().length>60)throw Error('页名最多 60 字')
   if(m.op==='save'&&!target)throw Error('页面已变更')
   const p=target&&m.op==='save'?target:blank(c,pg.answer,size)
   p.name=m.name.trim()
   if(m.op==='new')insert(p,group.length)
   else resize(p,size,c)
   if(m.makeDefault)c.defaultSize=size
   return
  }
  if(m.op==='import'||m.op==='duplicate'){
   const p=m.op==='import'?pg.answer&&book.pages.find(p=>p.id===m.id&&belongs(p,c,undefined)):target
   if(!p)throw Error('未找到来源页')
   const copy=structuredClone(p)
   Object.assign(copy,{id:randomUUID(),answer:pg.answer,chat:[],name:(p.name||'未命名')+' · 副本'})
   copy.name=copy.name.slice(0,60)
   if(m.op==='import'){
    copy.copiedFrom=p.id
    delete copy.sourceItemIds
    if(m.selection){
     const {ids,hash}=m.selection
     if(hash!==digest(p))throw Error('原页已更新，请返回重新框选')
     if(!Array.isArray(ids)||!ids.length)throw Error('请先框选笔迹')
     const chosen=new Set(ids)
     const ink=visibleItems(copy).filter(s=>chosen.has(s.id))
     if(ink.length!==chosen.size)throw Error('笔迹已变更，请重新框选')
     copy.items=ink
     const artIds=new Set(ink.map(s=>s.artId))
     copy.art=copy.art?.filter(g=>artIds.has(g.id))
     copy.sourceItemIds=ink.map(s=>s.id)
     copy.name=((p.name||'自由画板')+' · 选区').slice(0,60)
    }
    // A brand new reference has a placeholder sheet. Do not submit an extra blank sheet.
    if(group.length===1&&!pg.items.length&&!pg.name&&!pg.art?.length&&!pg.chat.length&&!pg.revision&&!pg.copiedFrom&&
       !c.submissions.some(s=>s.answerId===pg.answer)){
     Object.assign(pg,copy,{id:pg.id,revision:1})
     return
    }
   }
   insert(copy,m.op==='import'?group.length:group.indexOf(p)+1)
   return
  }
  if(!target)throw Error('页面已变更')
  const pos=group.indexOf(target),idx=book.pages.indexOf(target)
  if(m.op==='open')return go(target)
  if(m.op==='move'){
   if(![-1,1].includes(m.step)||!group[pos+m.step])throw Error('已到边界')
   const other=group[pos+m.step]
   book.pages[book.pages.indexOf(other)]=target
   book.pages[idx]=other
   return go(pg)
  }
  if(m.op==='trash'){
   if(group.length<=1)throw Error('每组至少保留一页')
   target.oldPosition=pos
   ;(book.trash??=[]).unshift(target)
   book.pages.splice(idx,1)
   return go(pg===target?group[pos+1]||group[pos-1]:pg)
  }
  throw Error('不支持的页面操作')
 }
 return {list,change}
}
module.exports={pageManager,sizeOf,blank}
