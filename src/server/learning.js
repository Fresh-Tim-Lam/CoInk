const fs=require('fs'),path=require('path'),{randomUUID:id,createHash}=require('crypto')
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const valid=(s,n=250000)=>typeof s==='string'&&s.length<=n&&!!s.trim()
const {visibleItems}=require('../shared/draw')
const {addArt,setArt}=require('./art')
const {pageManager,sizeOf,blank}=require('./pages')
const anchors=require('./anchors')
const receipts=require('./receipts')
const {boardConversation,sourceMessage}=require('./conversation')
const {changeManuscripts,clientCourse}=require('./manuscripts')
const now=()=>new Date().toISOString()
module.exports=({book,dir,page,current,views,save,snapshot,regionSnapshot,thumbnail,broadcast,peers,state,manage,room})=>{
 const db=book.learning??={active:'main',courses:[{id:'main',name:'我的画板',messages:[],answers:[],submissions:[]}]}
 const agents=c=>[...new Set([...(c.agents||[]),...c.messages.map(m=>m.agent||'Codex'),...c.submissions.map(s=>s.agent||'Codex')])]
 // Keep the implicit route of notebooks created before generic participants.
 for(const c of db.courses)c.defaultAgent??=agents(c).includes('Codex')?'Codex':'Agent'
 const activity=new Map()
 const mode=(c,agent)=>c.policies?.find(p=>p.agent===agent)?.mode||'draw'
 const lastKey=(c,agent)=>JSON.stringify([c.id,agent])
 function agentInfo(c){
  return agents(c).map(name=>({
   name,mode:mode(c,name),listening:wake.listening(c,name),offer:wake.offered(c,name),last:activity.get(lastKey(c,name))||c.messages.filter(m=>(m.agent||'Codex')===name).at(-1)?.createdAt,
   ...receipts.counts(c.submissions.filter(s=>(s.agent||'Codex')===name))
  }))
 }
 const course=key=>{const c=db.courses.find(c=>c.id===key);check(c,'找不到工作区');return c}
 const files=path.resolve(dir,'submissions')
 fs.mkdirSync(files,{recursive:true})
 function studyData(){
  const c=course(db.active)
  return {type:'study',courses:db.courses.map(({id,name})=>({id,name})),
   course:{...clientCourse(book,c),...boardConversation(book,c),wakeRoutes:wake.routes(c),listeners:wake.listenersFor(c)}}
 }
 function publish(){
  save()
  wake.clearHandledOffers()
  broadcast(studyData())
 }
 const pages=a=>book.pages.filter(p=>p.answer===a.id&&(p.course||'main')===db.active)
 const digest=p=>createHash('sha256').update(JSON.stringify([p.id,sizeOf(p),visibleItems(p)])).digest('hex')
 function presence(c){
  if(db.active===c.id)broadcast({type:'listeners',sessionId:c.id,listeners:wake.listenersFor(c)})
 }
 const wake=require('./wake')({book,dir,files,agents,mode,digest,publish,state,bridge,presence})
 const manager=pageManager({book,views,thumbnail,digest})
 const lineage=p=>p.copiedFrom?{copiedFrom:p.copiedFrom,sourceItemIds:p.sourceItemIds}:{}
 function region(c,m,w){
  const pg=current(w),a=c.anchors?.find(a=>a.id===m.anchorId&&a.pageId===pg.id)
  check(a,'请先回到锚点所在页')
  const sources=anchors.adjacent(c,a.id).filter(a=>a.kind==='message')
  const png=regionSnapshot(pg,a.points)
  const hash=createHash('sha256').update(JSON.stringify([a,sources])).update(png).digest('hex')
  return {png,hash,area:a,sources}
 }
 function captureLinked(c,area){
  const pg=book.pages.find(p=>p.id===area.pageId&&(p.course||'main')===c.id)
  check(pg&&(!pg.answer||c.answers.some(a=>a.id===pg.answer&&!a.deletedAt)),'选区所在页已移除，请核对附图')
  const png=regionSnapshot(pg,area.points)
  const hash=createHash('sha256').update(JSON.stringify(area)).update(png).digest('hex')
  return {png,hash}
 }
 function attachments(c,m,w){
  const references=anchors.references(c,m.references)
  const areas=anchors.linkedAreas(c,references,m.linkedRegions)
  const full=m.pageId!==undefined
  check(!m.textOnly||!full&&!areas.length&&!m.anchorId,'纯文字消息不能同时附带画板或选区')
  check(!full||m.pageId===current(w).id,'页面已切换，请重新发送')
  check(full||m.textOnly===true||areas.length,'未选择附件，请重新发送')
  check(!m.anchorId||full&&!references.length,'请分别发送手动圈选和文字引用')
  const linked=areas.map(({area,matches,hash},i)=>{
   const capture=captureLinked(c,area)
   check(!hash||hash===capture.hash,'选区笔迹有变化，请点选区重新预览')
   const number=i+1+Number(full)
   for(const ref of matches)(ref.imageNumbers??=[]).push(number)
   return {area,number,png:capture.png}
  })
  return {references,linked}
 }
 function client(m,w){
  const c=course(db.active)
  const respond=body=>w.send(JSON.stringify({type:'result',request:m.request,...body}))
  function remember(){
   views.remember(w)
   const target=c.answers.find(a=>a.id===current(w).answer)||c
   target.lastPage=current(w).id
   c.lastOpened=current(w).id
  }
  if(m.action==='switch'||m.action==='create'){
   remember()
   if(m.action==='create'){
    check(valid(m.name,80),'工作区名应为 1 到 80 字')
    const newId=id()
    db.courses.push({id:newId,defaultAgent:'Agent',name:m.name,messages:[],answers:[],submissions:[]})
    book.pages.push({...page(),course:newId})
    db.active=newId
   }else db.active=course(m.sessionId).id
   const prev=course(db.active).lastOpened
   book.index=book.pages.findIndex(p=>(p.course||'main')===db.active&&p.id===prev)
   if(book.index<0)book.index=book.pages.findIndex(p=>(p.course||'main')===db.active)
   publish();state();return respond({ok:true})
  }
  check(m.sessionId===c.id,'工作区已切换，请重试')
  if(m.originId&&['pageChange','transform','anchor','request','art','directQuestion','quote','open','openSource','locate'].includes(m.action)){
   check(m.originId===current(w).id&&m.originRevision===(current(w).revision||0),'页面已变化，请在当前页重试')
  }
  const answer=key=>{const a=c.answers.find(a=>a.id===key);check(a&&!a.deletedAt,'手稿已移至回收站或不存在');return a}
  switch(m.action){
   case 'manuscript':{
    if(m.op==='trash')check(!peers().some(p=>p.live&&m.ids?.includes(current(p).answer)),'还有人正在书写，请抬笔后再移除')
    changeManuscripts(book,c,m)
    publish();state();break
   }
   case 'directQuestion':return respond(manage(w,{...m,...attachments(c,m,w)}))
   case 'anchor':{
    const result=anchors.connect(c,current(w),m,key=>sourceMessage(book,c,key))
    publish()
    return respond(result)
   }
   case 'transform':{
    const result=anchors.transform(c,current(w),m,w)
    if(result.moved.length)publish();else save()
    state()
    return respond(result)
   }
   case 'openSource':{
    const idx=book.pages.findIndex(p=>p.id===m.pageId&&(p.course||'main')===c.id)
    check(idx>=0,'该页已在回收站中')
    remember();views.open(w,book.pages[idx]);save();state(w);break
   }
   case 'locate':{
    const a=c.anchors?.find(x=>x.id===m.id&&x.kind==='ink')
    const i=book.pages.findIndex(p=>p.id===a?.pageId&&(p.course||'main')===c.id)
    check(i>=0,'页面在回收站中，请先恢复')
    remember();views.open(w,book.pages[i]);save();state(w);break
   }
   case 'region':{
    if(m.referenceId){
     const [link]=anchors.linkedAreas(c,[{id:m.referenceId}],[{id:m.anchorId,refs:[m.referenceId]}])
     const {png,hash}=captureLinked(c,link.area)
     return respond({hash,png:png.toString('base64')})
    }
    const r=region(c,m,w)
    return respond({...r,png:r.png.toString('base64')})
   }
   case 'renameWorkspace':
    check(valid(m.name,80),'工作区名称应为 1 到 80 字')
    c.name=m.name.trim();publish();break
   case 'inkSource':{
    const pg=book.pages.find(p=>p.id===m.id&&!p.answer&&(p.course||'main')===c.id)
    check(current(w).answer&&pg,'找不到自由画板页')
    return respond({...sizeOf(pg),items:visibleItems(pg),hash:digest(pg)})
   }
   case 'pages':return respond(manager.list(c,m,current(w)))
   case 'pageChange':
    if(['save','trash','import'].includes(m.op)){
     const id=m.op==='import'?m.pageId:m.id
     const pg=views.lookup(id)
     if(pg&&(m.op!=='save'||sizeOf(pg).width!==m.width||sizeOf(pg).height!==m.height))
      check(!peers().some(p=>p.live?.page===id),'还有笔迹正在同步，请等双方抬笔后再调整。')
    }
    manager.change(c,m,w)
    publish()
    state();break
   case 'connections':return respond({...manage(w,m),agents:agentInfo(c).map(a=>({...a,wake:wake.info(c,a.name,w.host)})),course:c.name,sessionId:c.id})
   case 'wake':return wake.configure(c,m,w).then(respond,e=>respond({error:e.code?'请检查电脑端服务和存储':e.message}))
   case 'device':{
    const result=manage(w,m)
    if(result instanceof Promise)return result.then(respond,e=>respond({error:e.code?'保存失败，请检查磁盘':e.message}))
    return respond(result)
   }
   case 'policy':{
    check(w.host&&agents(c).includes(m.agent)&&['draw','discuss','paused'].includes(m.mode),'仅电脑端可设置已加入的 Agent')
    c.policies=(c.policies||[]).filter(p=>p.agent!==m.agent)
    c.policies.push({agent:m.agent,mode:m.mode})
    if(m.mode==='paused')wake.cancel(c,m.agent)
    publish();break
   }
   case 'art':{
    check(m.pageId===current(w).id,'页面已切换')
    setArt(current(w),m.drawingId,m.withdrawn)
    save();state();break
   }
   case 'request':{
    check(valid(m.text,1500)&&agents(c).includes(m.agent)&&mode(c,m.agent)!=='paused','请选择可用 Agent 并填写说明')
    const old=c.submissions.find(s=>s.batch===m.request)
    if(old)return respond({submissionId:old.submissionId})
    const {references,linked}=attachments(c,m,w)
    const pg=m.pageId===undefined?null:current(w)
    const parent=m.replyTo&&c.messages.find(x=>x.id===m.replyTo&&(x.agent||'Codex')===m.agent)
    check(!m.replyTo||parent&&!m.anchorId,'请检查追问的原文与接收人')
    const crop=m.anchorId?region(c,m,w):null
    check(!crop||crop.hash===m.hash,'关联或笔迹已变化，请重新预览')
    const submissionId=id(),png=submissionId+'-1.png'
    const sub={submissionId,batch:m.request,sessionId:c.id,agent:m.agent,userComment:m.text,status:'pending',createdAt:now(),
     pages:[],quotedMarkdown:'',quotedLatex:''}
    if(pg){
     const a=crop?crop.sources[0]:c.answers.find(a=>a.id===pg.answer)
     Object.assign(sub,{pageRequest:true,answerId:pg.answer,sourceMessageId:a?.sourceMessageId,sourceBlockId:a?.sourceBlockId,sourceRange:a?.sourceRange,
      quotedMarkdown:a?.quotedMarkdown||'自由画板',quotedLatex:a?.quotedLatex||'',pages:[{id:pg.id,revision:pg.revision||0,...lineage(pg),number:1,file:png}]})
    }else if(!linked.length)sub.textOnly=true
    if(linked.length){
     sub.regionCount=linked.length
     for(const {area,number,png} of linked){
      sub.pages.push({id:area.pageId,revision:views.lookup(area.pageId).revision||0,number,region:area,file:submissionId+'-'+number+'.png',
       width:png.readUInt32BE(16),height:png.readUInt32BE(20)})
     }
    }
    if(parent)Object.assign(sub,{replyTo:parent.id,sourceMessageId:parent.id,sourceBlockId:parent.id+'-all',sourceRange:undefined,quotedMarkdown:parent.text,quotedLatex:''})
    if(references.length){
     sub.references=references
     const {sourceMessageId,sourceBlockId,sourceRange}=references[0]
     if(!parent)Object.assign(sub,{sourceMessageId,sourceBlockId,sourceRange})
     const context=parent||pg?.answer?sub.quotedMarkdown:''
     sub.quotedMarkdown=[anchors.describeReferences(references),context].filter(Boolean).join('\n\n')
     sub.quotedLatex=[...references.map(x=>x.quotedLatex),sub.quotedLatex].filter(Boolean).join('\n')
    }
    if(crop){
     sub.region=crop.area;sub.sources=crop.sources
     sub.quotedMarkdown=crop.sources.map(a=>a.quotedMarkdown).join('\n\n')||'画板选区'
     sub.quotedLatex=crop.sources.map(a=>a.quotedLatex).filter(Boolean).join('\n')
    }
    wake.prepare(c,[sub],w)
    const written=[]
    try{
     const images=linked.map(x=>x.png)
     if(pg)images.unshift(crop?.png||snapshot(pg))
     for(const [i,p] of sub.pages.entries()){
      const file=path.join(files,p.file)
      fs.writeFileSync(file,images[i],{flag:'wx'})
      written.push(file)
     }
     c.submissions.push(sub)
     if(pg)pg.chat.push({who:(crop?'选区 · ':'')+'发给 '+m.agent,text:m.text,submissionId})
     publish()
    }catch(e){
     if(c.submissions.at(-1)===sub)c.submissions.pop()
     if(pg?.chat.at(-1)?.submissionId===submissionId)pg.chat.pop()
     for(const file of written)fs.rmSync(file,{force:true})
     throw e
    }
    if(pg)state()
    wake.enqueue(c,[sub])
    return respond({submissionId})
   }
   case 'quote':{
    remember()
    const msg=sourceMessage(book,c,m.sourceMessageId)
    check(msg&&valid(m.quotedMarkdown)&&valid(m.sourceBlockId,160),'缺少引用内容')
    check(typeof m.quotedLatex==='string'&&m.quotedLatex.length<=250000,'公式过长')
    if(m.sourceRange){
     const {start,end}=m.sourceRange
     check(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end>start&&end<=5000000,'引用范围无效')
    }
    let a=c.answers.find(x=>x.id===m.request)
    check(!a?.deletedAt,'手稿已移至回收站')
    if(!a){
     a={id:m.request,sourceMessageId:msg.id,sourceBlockId:m.sourceBlockId,sourceRange:m.sourceRange,quotedMarkdown:m.quotedMarkdown,quotedLatex:m.quotedLatex,createdAt:now()}
     c.answers.push(a)
     book.pages.push(blank(c,a.id))
    }
    views.open(w,book.pages.find(p=>p.answer===a.id&&(p.course||'main')===c.id))
    publish();state();break
   }
   case 'open':{
    remember()
    const doc=m.answer?answer(m.answer):c
    const prev=w.bookmarks.get(c.id+'/'+(m.answer||''))||doc.lastPage
    const match=p=>(p.course||'main')===c.id&&(p.answer||'')===m.answer
    let idx=book.pages.findIndex(p=>match(p)&&p.id===prev)
    if(idx<0)idx=book.pages.findIndex(match)
    check(idx>=0,'未找到手稿');views.open(w,book.pages[idx]);save();state(w);break
   }
   case 'star':answer(m.answer).star=!!m.star;publish();break
   case 'preview':{
    check(Array.isArray(m.answers)&&m.answers.length&&m.answers.length<=50,'每批请选择 1 至 50 份手稿')
    const preview=[...new Set(m.answers)].map(key=>{
     const a=answer(key)
     return {answer:key,pages:pages(a).map(p=>({id:p.id,hash:digest(p),png:snapshot(p).toString('base64')}))}
    })
    return respond({preview})
   }
   case 'submit':{
    let rows=c.submissions.filter(s=>s.batch===m.request)
    if(!rows.length){
     check(Array.isArray(m.rows)&&m.rows.length&&m.rows.length<=50,'无效提交')
     const seen=new Set()
     rows=m.rows.map(r=>{
      const a=answer(r.answer),ps=pages(a)
      check(!seen.has(a.id)&&typeof r.comment==='string'&&r.comment.length<=6000,'手稿重复或说明超过 6000 字')
      seen.add(a.id)
      check(ps.length===r.hashes.length&&ps.every((p,i)=>digest(p)===r.hashes[i]),'手稿已变更，请重新预览')
      const submissionId=id()
      const agent=r.agent||c.messages.find(x=>x.id===a.sourceMessageId)?.agent||'Codex'
      check(agents(c).includes(agent)&&mode(c,agent)!=='paused','请选已加入且未暂停的 Agent')
      return {agent,submissionId,batch:m.request,sessionId:c.id,answerId:a.id,sourceMessageId:a.sourceMessageId,sourceBlockId:a.sourceBlockId,sourceRange:a.sourceRange,
       quotedMarkdown:a.quotedMarkdown,quotedLatex:a.quotedLatex,userComment:r.comment,status:'pending',createdAt:now(),
       pages:ps.map((p,i)=>({id:p.id,revision:p.revision||0,...lineage(p),number:i+1,file:submissionId+'-'+(i+1)+'.png'}))}
     })
     for(const s of rows)pages(answer(s.answerId)).forEach((p,i)=>fs.writeFileSync(path.join(files,s.pages[i].file),snapshot(p),{flag:'wx'}))
     wake.prepare(c,rows,w)
     c.submissions.push(...rows)
     try{publish()}catch(e){c.submissions.splice(-rows.length);throw e}
     wake.enqueue(c,rows)
    }
    return respond({ids:rows.map(s=>s.submissionId)})
   }
   case 'receipt':{
    const s=c.submissions.find(s=>s.submissionId===m.id)
    receipts.editable(s)
    if(m.op==='reopen')return respond(receipts.reopen(s,publish))
    check(m.op==='resolve','未知处理方式')
    return respond(receipts.resolve(c,s,{by:'user',messageId:m.messageId},publish))
   }
   case 'images':{
    const sub=c.submissions.find(s=>s.submissionId===m.id)
    check(sub,'提交不存在')
    return respond({images:sub.pages.map(p=>fs.readFileSync(path.join(files,p.file),'base64'))})
   }
   case 'export':return respond({archive:{course:c,manuscriptTrash:(book.manuscriptTrash||[]).filter(p=>(p.course||'main')===c.id),trash:(book.trash||[]).filter(p=>(p.course||'main')===c.id),pages:book.pages.filter(p=>(p.course||'main')===c.id),
    snapshots:Object.fromEntries(c.submissions.flatMap(s=>s.pages.map(p=>[p.file,fs.readFileSync(path.join(files,p.file),'base64')])))}})
   default:throw Error('未知操作')
  }
  respond({ok:true})
 }
 function bridge(m){
  if(m.action==='status')return {online:peers().length,tablets:peers().filter(w=>!w.host).length,active:db.active,
   courses:db.courses.map(c=>({sessionId:c.id,name:c.name,agents:agents(c),participants:agentInfo(c),...receipts.counts(c.submissions)}))}
  if(m.queued){
   check(['take','reply'].includes(m.action)&&m.id&&!m.to,'请按通知编号领取或回复')
   m={...m,...wake.notificationTarget(m.thread,m.id),bound:true}
  }
  const c=course(m.session||'main')
  const agent=m.agent||c.defaultAgent||'Agent'
  check(valid(agent,40)&&!/[\r\n]/.test(agent),'Agent 名称不合法')
  const policy=mode(c,agent)
  check(policy!=='paused','此 Agent 已被电脑端暂停')
  const monitor=m.action==='standby'||m.action==='take'
  if(monitor)wake.checkMonitor(c,agent,m)
  if(m.action!=='standby')activity.set(lastKey(c,agent),now())
  const own=s=>(s.agent||'Codex')===agent
  const target=m.to??m.id
  const sub=c.submissions.find(s=>s.submissionId===target&&own(s))
  if(['board','draw','push'].includes(m.action)&&target!==undefined)receipts.editable(sub)
  if(m.action==='resolve')return receipts.resolve(c,sub,{by:'agent',messageId:m.messageId},publish)
  if(m.action==='join'){
   if(!agents(c).includes(agent)){(c.agents??=[]).push(agent);publish()}
   return {sessionId:c.id,agent,mode:policy,agents:agents(c)}
  }
  if(['board','draw','withdraw','point'].includes(m.action)){
   check(agents(c).includes(agent),'请先用 join 加入工作区')
   const key=m.pageId||sub?.pages[0]?.id
   const pg=key?views.lookup(key):current()
   check(db.active===c.id&&pg&&(sub||pg===current()||peers().some(p=>current(p)===pg)),'当前画板已切换，请在目标页重新读取 board')
   const version=sub?.pages.find(p=>p.id===pg.id)?.revision
   check([m.revision,version].every(v=>v===undefined||v===(pg.revision||0)),'画板版本已变化，请重新读取 board')
   if(m.action==='point'){
    check(pg.id===m.pageId&&policy==='draw','请核对画板编号和创作权限')
    return room.point(agent,pg,m)
   }
   if(m.action!=='withdraw'&&sub)check(sub.pages.some(p=>p.id===pg.id),'当前页不属于这条提交，请先核对原稿')
   if(m.action==='board'){
    const png=snapshot(pg).toString('base64')
    if(sub)receipts.acknowledge(sub,publish)
    const a=c.answers.find(x=>x.id===pg.answer)
    return {sessionId:c.id,pageId:pg.id,...sizeOf(pg),...lineage(pg),name:pg.name,revision:pg.revision||0,mode:policy,quote:a?.quotedMarkdown,anchors:anchors.boardLinks(c,pg),drawings:pg.art||[],png,requests:receipts.queue(c,agent,pg.id)}
   }
   check(policy==='draw','该 Agent 未开启画板创作')
   check(pg.id===m.pageId,'请指定 board 返回的 pageId')
   const previous={items:pg.items.length,groups:pg.art?.length||0,withdrawn:pg.art?.find(g=>g.id===m.id)?.withdrawn}
   const result=m.action==='draw'?addArt(pg,agent,m):setArt(pg,m.id,true,agent)
   const linked=m.action==='draw'&&sub
   if(!result.duplicate||linked){
    try{
     if(linked){
      const group=pg.art.find(g=>g.id===result.drawingId)
      check(!group.submissionId||group.submissionId===sub.submissionId,'这组创作已关联其他提交')
      check(!result.duplicate||group.submissionId===sub.submissionId,'请为这次作答使用独立的创作编号')
      if(!result.duplicate){
       check(receipts.open(sub),'该提交已有结果，请核对原提交')
       group.submissionId=sub.submissionId
       receipts.resolve(c,sub,{by:'drawing',drawingId:result.drawingId},publish)
      }
     }else save()
    }catch(e){
     pg.items.length=previous.items
     pg.art.length=previous.groups
     if(m.action==='withdraw')setArt(pg,m.id,previous.withdrawn)
     throw e
    }
    state()
   }
   return {...result,pageId:pg.id,agent,...linked&&{submissionId:sub.submissionId,status:sub.status}}
  }
  if(m.action==='history'){
   const list=c.messages.filter(own)
   const from=m.after?list.findIndex(x=>x.id===m.after)+1:0
   check(!m.after||from,'找不到游标')
   const messages=list.slice(from,from+30).map(x=>({...x,role:x.role||(x.key.startsWith('sync-user-')?'user':'assistant')}))
   return {agent,sessionId:c.id,messages,more:from+messages.length<list.length,cursor:messages.at(-1)?.id||m.after}
  }
  const details=s=>({...s,source:(!s.textOnly&&!s.references&&sourceMessage(book,c,s.sourceMessageId))||{text:s.quotedMarkdown},pages:s.pages.map(p=>({...p,path:path.join(files,p.file)}))})
  if(m.action==='inbox'){
   const submissions=receipts.queue(c,agent)
   return {sessionId:c.id,agent,submissions,...receipts.counts(submissions)}
  }
  if(m.action==='next'||monitor){
   const listening=monitor||m.listen===true
   const s=c.submissions.find(s=>own(s)&&receipts.open(s)&&s.status==='pending'&&(!listening||wake.canClaim(c,s)))
   if(m.action==='standby'){
    // A detached tool may have no continuation. Never claim on notification.
    if(s||m.listen)wake.listen(c,agent,s?.submissionId)
    return {sessionId:c.id,agent,...s?{submissionId:s.submissionId,notified:true}:{empty:true}}
   }
   if(m.action==='take'){
    check(target,'请指定收到通知的提交 ID')
    if(!s||s!==sub)return {sessionId:c.id,agent,empty:true}
   }else if(listening)wake.listen(c,agent)
   if(!s)return {sessionId:c.id,agent,empty:true}
   receipts.acknowledge(s,publish)
   return details(s)
  }
  if(sub&&wake.pending(sub)&&['read','reply'].includes(m.action))throw Error('自动唤醒正在处理此请求')
  if(m.action==='read'||m.action==='peek'){
   check(sub,'该工作区没有这条提交')
   if(m.action==='read')receipts.acknowledge(sub,publish)
   return details(sub)
  }
  check(['push','reply'].includes(m.action)&&valid(m.text),'消息不能为空或超过 250000 字符')
  if(m.action==='reply')check(sub,'该工作区没有这条提交')
  if(sub)check(m.role!=='user','用户消息不能作为 Agent 回复')
  check(valid(m.key,200),'需要去重键')
  const old=c.messages.find(x=>own(x)&&x.key===m.key)
  if(old){check(old.text===m.text&&old.to===sub?.submissionId,'去重键冲突');return {messageId:old.id,duplicate:true}}
  if(m.worker||m.queued)check(sub?.status==='received','提交已由其他方式处理')
  const msg={agent,role:m.action==='push'&&m.role==='user'?'user':'assistant',id:id(),text:m.text,key:m.key,createdAt:now(),to:sub?.submissionId}
  const oldStatus=sub?.status,oldReply=sub?.replyId,oldTime=sub?.repliedAt
  let chat
  c.messages.push(msg)
  if(sub){
   sub.status='replied';sub.replyId=msg.id;sub.repliedAt=msg.createdAt
   if(sub.pageRequest){
    const pg=book.pages.concat(book.trash||[],book.manuscriptTrash||[]).find(p=>p.id===sub.pages[0].id)
    if(pg){chat=pg.chat;chat.push({who:agent,agent,text:m.text,submissionId:sub.submissionId})}
   }
  }
  try{publish()}catch(e){
   c.messages.pop()
   if(sub){sub.status=oldStatus;sub.replyId=oldReply;sub.repliedAt=oldTime}
   if(chat)chat.pop()
   throw e
  }
  if(sub?.pageRequest)state()
  return {messageId:msg.id,sessionId:c.id,...sub?{submissionId:sub.submissionId,status:sub.status}:{openRequests:receipts.queue(c,agent).map(x=>x.submissionId)}}
 }
 return {client,bridge,publish,studyData,active:()=>db.active,workspace:()=>course(db.active)}
}
