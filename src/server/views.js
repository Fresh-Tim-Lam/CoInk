// A page index is only the last location for new devices / compatibility.
// Connected devices and their per-manuscript bookmarks use stable page IDs.
module.exports=function deviceViews(book){
 const active=()=>book.learning?.active||'main'
 const key=pg=>(pg.course||'main')+'/'+(pg.answer||'')
 const lookup=id=>book.pages.find(p=>p.id===id&&(p.course||'main')===active())
 function current(w){
  const fallback=book.pages[book.index]
  if(!w?.personal)return fallback
  if(w.sheet&&w.scope===active()&&book.pages.includes(w.sheet))return w.sheet
  const old=w.sheet
  w.sheet=old&&w.scope===active()&&book.pages.find(p=>(p.course||'main')===active()&&p.answer===old.answer)||
   (old&&w.scope===active()&&book.pages.find(p=>(p.course||'main')===active()&&!p.answer))||fallback
  w.scope=active()
  return w.sheet
 }
 function join(w,m){
  w.personal=m.pages===1
  w.bookmarks=new Map()
  w.scope=active()
  w.sheet=lookup(m.pageId)||current()
 }
 function remember(w){
  const pg=current(w)
  w.bookmarks.set(key(pg),pg.id)
 }
 function open(w,pg,following=false){
  if(!pg||!book.pages.includes(pg)||(pg.course||'main')!==active())throw Error('找不到当前工作区的页面')
  if(!following){
   book.index=book.pages.indexOf(pg)
   if(w.follow&&w.sheet!==pg)w.follow=null
  }
  w.sheet=pg;w.scope=active()
  w.bookmarks.set(key(pg),pg.id)
 }
 function location(w){
  const pg=current(w)
  const group=book.pages.filter(p=>key(p)===key(pg))
  const answer=book.learning?.courses.find(c=>c.id===active())?.answers.find(a=>a.id===pg.answer)
  const name=pg.answer?answer?.name||'手稿':'自由画板'
  return {pageId:pg.id,revision:pg.revision||0,position:group.indexOf(pg)+1,document:name}
 }
 return {current,join,remember,open,lookup,location}
}
