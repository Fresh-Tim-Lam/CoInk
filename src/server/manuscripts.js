// Keep the original answer ID and ordinal. Submitted snapshots live independently.
function changeManuscripts(book,c,request){
 const {op,ids}=request
 if(!Array.isArray(ids)||!ids.length||ids.length>1000)throw Error('每次请选择 1 至 1000 份手稿')
 const keys=new Set(ids)
 const rows=c.answers.filter(a=>keys.has(a.id))
 if(keys.size!==rows.length||rows.some(a=>!!a.deletedAt!==(op==='restore')))throw Error('手稿状态已变化，请重新选择')
 if(op==='rename'){
  if(rows.length!==1||typeof request.name!=='string'||request.name.trim().length>60)throw Error('手稿名称最多 60 字')
  const title=request.name.trim()
  if(title)rows[0].name=title
  else delete rows[0].name
  return
 }
 if(op==='favorite'){
  if(typeof request.value!=='boolean')throw Error('请选择收藏状态')
  for(const a of rows)a.star=request.value
  return
 }
 if(!['trash','restore'].includes(op))throw Error('不支持的手稿操作')
 const restore=op==='restore'
 const belongs=p=>(p.course||'main')===c.id
 const selected=p=>belongs(p)&&keys.has(p.answer)
 const live=book.pages,hidden=book.manuscriptTrash||[]
 const source=restore?hidden:live
 const moving=source.filter(selected)
 if(new Set(moving.map(p=>p.answer)).size!==keys.size)throw Error('部分手稿的页面不可用')
 if(restore){
  book.manuscriptTrash=hidden.filter(p=>!selected(p))
  book.pages=live.concat(moving)
  for(const row of rows)delete row.deletedAt
  return
 }
 const original=live[book.index],remaining=live.filter(p=>!selected(p))
 const free=remaining.filter(p=>belongs(p)&&!p.answer)
 const fallback=free.find(p=>p.id===c.lastPage)||free[0]
 if(!fallback)throw Error('找不到自由画板')
 const deletingCurrent=selected(original)
 if(deletingCurrent)rows.find(a=>a.id===original.answer).lastPage=original.id
 const next=deletingCurrent?fallback:original
 book.index=remaining.indexOf(next)
 c.lastOpened=next.id
 const date=new Date().toISOString()
 for(const a of rows)a.deletedAt=date
 book.pages=remaining
 book.manuscriptTrash=hidden.concat(moving)
}

// The page recycle bin and the whole-manuscript bin are independent.
// Hide anchor handles for removed manuscripts without dropping their associations.
function clientCourse(book,c){
 const removed=new Set(c.answers.filter(a=>a.deletedAt).map(a=>a.id))
 const counts=new Map(),hidden=new Set()
 for(const group of [book.pages,book.manuscriptTrash||[],book.trash||[]]){
  for(const pg of group){
   if(!pg.answer||(pg.course||'main')!==c.id)continue
   if(group!==book.trash)counts.set(pg.answer,(counts.get(pg.answer)||0)+1)
   if(removed.has(pg.answer))hidden.add(pg.id)
  }
 }
 const info={...c,answers:c.answers.map(a=>({...a,pageCount:counts.get(a.id)||0}))}
 if(hidden.size&&c.anchors){
  info.anchors=c.anchors.filter(a=>!hidden.has(a.pageId))
  const ids=new Set(info.anchors.map(a=>a.id))
  info.pairs=(c.pairs||[]).filter(p=>p.every(id=>ids.has(id)))
 }
 return info
}

module.exports={changeManuscripts,clientCourse}
