function startClassroom(){
 const pane=el('classroom'),stream=el('stream'),review=el('review')
 const md=markdownit({html:false,linkify:false,breaks:true})
 md.disable(['image','link','autolink'])
 const mathDelim=[['$$','$$'],['\\[','\\]'],['\\(','\\)'],['$','$']]
 function formula(src,pos){
  for(const [open,close] of mathDelim){
   if(!src.startsWith(open,pos))continue
   let end=src.indexOf(close,pos+open.length)
   while(end>0&&src[end-1]==='\\')end=src.indexOf(close,end+1)
   if(end<=pos+open.length)return
   const raw=src.slice(pos,end+close.length)
   return {raw,tex:src.slice(pos+open.length,end),display:open==='$$'||open==='\\['}
  }
 }
 md.inline.ruler.before('escape','math',(state,silent)=>{
  const f=formula(state.src,state.pos)
  if(!f)return false
  if(!silent)state.push('math','span',0).meta=f
  state.pos+=f.raw.length;return true
 })
 md.block.ruler.before('fence','display_math',(state,start,end,silent)=>{
  const at=state.bMarks[start]+state.tShift[start]
  const f=formula(state.src,at)
  if(!f?.display)return false
  const next=start+f.raw.split('\n').length
  if(next>end||state.src.slice(at+f.raw.length,state.eMarks[next-1]).trim())return false
  if(!silent){
   const token=state.push('math','span',0)
   token.meta=f;token.map=[start,next];state.line=next
  }
  return true
 },{alt:['paragraph','reference','blockquote','list']})
 md.renderer.rules.math=(tokens,i,opts,env)=>'<span data-eq="'+(env.formulas.push(tokens[i].meta)-1)+'"></span>'
 function node(tag,cls,text){
  const n=document.createElement(tag)
  if(cls)n.className=cls
  if(text!=null)n.textContent=text
  return n
 }
 function btn(text,cb,cls){
  const n=node('button',cls,text)
  n.onclick=()=>Promise.resolve().then(cb).catch(e=>toast(e.message))
  return n
 }
 function markdown(text,onFormula){
  const root=node('div','markdown'),env={formulas:[]}
  const html=md.render(text,env)
  root.innerHTML=DOMPurify.sanitize(html,{ALLOWED_TAGS:['span','p','strong','em','s','br','hr','pre','code','blockquote','table','thead','tbody','tr','th','td','ol','ul','li','h1','h2','h3','h4','h5','h6'],ALLOWED_ATTR:['data-eq','start']})
  for(const span of root.querySelectorAll('[data-eq]')){
   const f=env.formulas[Number(span.dataset.eq)]
   span.className=f.display?'formula display':'formula'
   span.dataset.raw=f.raw
   try{katex.render(f.tex,span,{displayMode:f.display,trust:false,throwOnError:true,strict:'ignore',maxSize:30,maxExpand:1000,output:'html'})}
   catch{span.textContent=f.raw}
   if(onFormula){
    span.tabIndex=0;span.title='选取这个公式'
    span.onclick=e=>{e.stopPropagation();if(!getSelection().toString())onFormula(f,span.dataset.eq)}
    span.onkeydown=e=>{if(e.key==='Enter')onFormula(f,span.dataset.eq)}
   }
  }
  return root
 }
 let course,tab='lectures',lastAnswer,first=true
 const tabs=['lectures','records']
 const toggle=el('sidebarToggle'),search=el('search'),filter=el('agentFilter')
 const narrow=matchMedia('(max-width: 899px)')
 const views={lectures:{},records:{}}
 let savedWidth=0,starred=false
 const requests=new Map()
 function call(action,fields={},request=uid()){
  if(!ready)return Promise.reject(Error('连接中断，请重连后再试'))
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{requests.delete(request);reject(Error('尚未收到确认，请重试'))},18000)
   requests.set(request,m=>{clearTimeout(timer);requests.delete(request);m.error?reject(Error(m.error)):resolve(m)})
   raw({type:'study',action,request,sessionId:course.id,originId:page?.id,originRevision:page?.revision||0,...fields})
  })
 }
 function updateBadge(){
  toggle.classList.toggle('badge',pane.hidden&&tabs.some(k=>el(k).classList.contains('badge')))
 }
 function present(){
  el('entry').hidden=tab!=='lectures'
  for(const id of tabs){
   el(id).setAttribute('aria-selected',String(id===tab))
   el(id).tabIndex=id===tab?0:-1
  }
  if(!pane.hidden)el(tab).classList.remove('badge')
  updateBadge();anchors.schedule()
 }
 function setPane(open){
  pane.hidden=!open
  el('shade').hidden=!open||!narrow.matches
  toggle.setAttribute('aria-expanded',String(open))
  toggle.title=open?'收起侧栏':'打开侧栏'
  toggle.setAttribute('aria-label',toggle.title)
  present()
  layout()
  if(open)queueWindow()
 }
 function show(){setPane(true)}
 function hide(){stopTravel();setPane(false)}
 function switchTab(next){
  if(tab===next)return
  stopTravel()
  views[tab]={query:search.value,agent:filter.value,top:stream.scrollTop}
  resetRecords()
  tab=next
  present()
  search.value=views[next].query||''
  filter.value=views[next].agent||''
  if(filter.selectedIndex<0)filter.value=''
  render()
  stream.scrollTop=views[next].top??(next==='lectures'?stream.scrollHeight:0)
  if(tab==='lectures'){syncDraft();el('unread').hidden=true}
 }
 function refName(a){return a.name||'手稿 '+(course.answers.findIndex(x=>x.id===a.id)+1)}
 function sourceNode(card,a){
  if(!card||!a)return card
  const key=a.sourceBlockId.slice(a.sourceMessageId.length+1)
  const match=/^(block\d+)(?:-math(\d+))?$/.exec(key)
  if(!match)return card
  const wrap=card.querySelector('[data-block="'+match[1]+'"]')
  return (match[2]&&wrap?.querySelector('[data-eq="'+match[2]+'"]'))||wrap||card
 }
 // The message, text selection and pin share one destination in the sidebar.
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)')
 let travel=null,glow=null
 function stopTravel(){
  if(!travel)return
  cancelAnimationFrame(travel.frame)
  queueWindow()
  travel.resolve(false)
  travel=null
 }
 for(const type of ['pointerdown','touchstart','wheel','keydown']){
  document.addEventListener(type,stopTravel,{capture:true,passive:true})
 }
 window.addEventListener('resize',stopTravel)
 function scrollToReference(top){
  stopTravel()
  const start=stream.scrollTop
  const end=Math.max(0,Math.min(top,stream.scrollHeight-stream.clientHeight))
  const distance=Math.abs(end-start)
  if(distance<2||reducedMotion.matches){stream.scrollTop=end;return true}
  const duration=Math.min(600,205+205*Math.sqrt(distance/Math.max(1,stream.clientHeight)))
  return new Promise(resolve=>{
   let began
   function step(time){
    began??=time
    const t=Math.min(1,(time-began)/duration)
    // Accelerate from rest and taper off gently, without overshooting the line.
    const progress=t*t*(6-8*t+3*t*t)
    stream.scrollTop=start+(end-start)*progress
    if(t<1)travel.frame=requestAnimationFrame(step)
    else{travel=null;queueWindow();resolve(true)}
   }
   travel={resolve,frame:requestAnimationFrame(step)}
  })
 }
 async function focusMessage(id,a){
  if(pane.hidden)show()
  switchTab('lectures')
  if(!el('msg-'+id)){
   if(filter.value!==route(findMessage(id)))filter.value=''
   search.value='';syncDraft();render()
  }
  const card=el('msg-'+id)
  if(!card)return false
  const target=sourceNode(materialize(card),a)
  if(!target)return false
  glow?.cancel()
  CSS.highlights?.delete('origin-text')
  const range=a&&anchors.locateRange(a)
  const box=(range||target).getBoundingClientRect(),viewport=stream.getBoundingClientRect()
  const line=box.top+Math.min(16,box.height/2)
  const offset=a?.kind==='message'||box.height>viewport.height
   ?line-viewport.top-viewport.height*.4
   :box.top-viewport.top-(viewport.height-box.height)/2
  if(!await scrollToReference(stream.scrollTop+offset)||!target.isConnected)return false
  if(a?.sourceRange&&range&&CSS.highlights&&window.Highlight&&range.toString().trim()===a.quotedMarkdown){
   const highlight=new Highlight(range)
   CSS.highlights.set('origin-text',highlight)
   setTimeout(()=>{if(CSS.highlights.get('origin-text')===highlight)CSS.highlights.delete('origin-text')},2200)
  }else if(!reducedMotion.matches){
   glow=target.animate([{backgroundColor:'#ffe4a0'},{backgroundColor:'#fff2cb',offset:.65},{backgroundColor:'transparent'}],1500)
  }
  return true
 }
 function fail(e){toast(e.message)}
 let creating=false
 function quote(msg,raw,block,latex='',fresh=false,sourceRange){
  if(!raw.trim()||creating)return
  const sourceBlockId=msg.id+'-'+block
  const existing=!fresh&&course.answers.slice().reverse().find(a=>!a.deletedAt&&a.sourceBlockId===sourceBlockId&&a.quotedMarkdown===raw&&a.sourceRange?.start===sourceRange?.start)
  if(existing){
   getSelection().removeAllRanges()
   return openPage(existing.id).catch(fail)
  }
  creating=true
  const tex=latex||Array.from(markdown(raw).querySelectorAll('[data-raw]'),n=>n.dataset.raw).join('\n')
  getSelection().removeAllRanges()
  call('quote',{sourceMessageId:msg.id,sourceBlockId,sourceRange,quotedMarkdown:raw,quotedLatex:tex}).then(()=>{
   if(narrow.matches)hide()
   select('pen')
  }).catch(fail).finally(()=>{creating=false})
 }
 function pick(msg,raw,block,latex='',sourceRange){
  const tex=latex||(/[$\\]/.test(raw)?Array.from(markdown(raw).querySelectorAll('[data-raw]'),n=>n.dataset.raw).join('\n'):'')
  anchors.text({kind:'message',sourceMessageId:msg.id,sourceBlockId:msg.id+'-'+block,quotedMarkdown:raw,quotedLatex:tex,sourceRange})
 }
 function scope(){return (tab==='lectures'?filter.value:views.lectures.agent)||''}
 function route(m){
  if(m?.kind==='note')return 'note'
  if(m?.kind==='direct')return 'quick'
  return 'to:'+(m?.agent||'Codex')
 }
 function findMessage(id){
  return course.messages.find(m=>m.id===id)||course.boardMessages.find(m=>m.id===id)
 }
 function author(m){
  if(m?.kind==='direct')return 'Codex CLI'
  if(m?.kind==='note')return m.who
  return m?.agent||'Codex'
 }
 function timeline(){
  const rows=[...course.messages,...course.boardMessages,...course.submissions]
  return rows.sort((a,b)=>(a.createdAt||a.after||'').localeCompare(b.createdAt||b.after||''))
 }
 function pageLink(pageId){
  const ref=course.pageRefs.find(r=>r.id===pageId)
  if(!ref)return
  const manuscript=course.answers.find(a=>a.id===ref.answer)
  const label=(manuscript?refName(manuscript):'自由画板')+' · '+(ref.name||'第 '+ref.number+' 页')
  const link=btn('',async()=>{
   await call('openSource',{pageId})
   if(narrow.matches)hide()
  },'sourcePage')
  link.append(node('span','',label))
  link.title='回到画板 · '+label;icon(link,'notebook-text')
  return link
 }
 function stamp(item){
  return node('small','',item.createdAt?new Date(item.createdAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'')
 }
 function quoteLabel(ref){
  const raw=ref.quotedMarkdown.trim(),f=formula(raw,0)
  const label=node('span','quoteLabel',raw)
  if(f?.raw===raw&&raw.length<=600){
   try{katex.render(f.tex.trim(),label,{displayMode:false,trust:false,strict:'ignore',output:'html'})}
   catch{label.textContent=raw}
  }
  return label
 }
 function addReferences(card,rows,history=false){
  for(const ref of rows||[]){
   const pair=node('section','quotePair')
   const b=btn('',()=>focusMessage(ref.sourceMessageId,ref),'parentText sentQuote')
   icon(b,'quote');b.append(quoteLabel(ref))
   b.title=ref.quotedMarkdown
   pair.append(b)
   if(ref.imageNumbers?.length)pair.append(node('small','linkedNumbers','关联选区 · 图 '+ref.imageNumbers.join('、')))
   if(ref.comment)pair.append(node('p','quoteComment',ref.comment))
   if(history&&course.anchors?.some(a=>a.id===ref.id)){
    const cite=btn('再次引用',()=>{
     const source=course.anchors?.find(a=>a.id===ref.id)
     if(!source)return toast('锚点已删除，请重新划选原文')
     citeMessage(source)
    },'reuseQuote')
    icon(cite,'quote');pair.append(cite)
   }
   card.append(pair)
  }
 }
 const expandedQuotes=new Set()
 function quoteHistory(card,key,refs){
  const group=node('div','quoteHistory')
  const toggle=btn('',()=>{
   if(expandedQuotes.has(key))expandedQuotes.delete(key)
   else expandedQuotes.add(key)
   display()
   queueWindow();anchors.schedule()
  },'showQuotes')
  function display(){
   const expanded=expandedQuotes.has(key)
   toggle.setAttribute('aria-expanded',String(expanded))
   toggle.textContent=expanded?'收起引用':'引用 '+refs.length
   group.replaceChildren()
   group.hidden=!expanded
   if(expanded)addReferences(group,refs,true)
  }
  display()
  card.append(group)
  return toggle
 }
 function waitNote(s){
  if(s.wake?.stage==='held')return '重启时已保留这份提交，未重发。可手动查收或标记已处理。'
  if(s.wake.notification==='sending')return '正在提交原会话通知，消息仍在本机。'
  if(s.wake.desktop==='scheduled')return '若通知在队列里停留 20 秒，电脑会尝试打开原会话。'
  if(s.wake.desktop==='requested')return '已请求电脑打开原会话，等待领取。无需重复发送。'
  if(s.wake.desktop==='consumed')return '通知已离开 Codex 队列，消息尚未领取。请查看原会话。'
  if(s.wake.desktop==='unconfirmed')return '未能确认自动打开，请在电脑查看原会话。无需重复发送。'
  if(s.wake.notification==='sent')return '通知已排入 Codex。若仍未领取，请打开原会话，无需再发送。'
  if(s.wake.notification==='unknown')return '无法确认通知是否已排入，已停止重试。请在原会话核对。'
  const lease=course.listeners?.find(l=>l.agent===s.agent)
  if(lease?.offer===s.submissionId)return '已通知监听程序，等待原会话领取。'
  if(s.wake?.reason==='previous')return '同一会话还有更早的请求，按发送顺序处理。'
  if(lease)return '监听在线，正在等待领取。'
  if(s.wake.reason==='manual')return '等待原会话查收。可在电脑端复制监听提示词。'
  if(s.wake?.reason==='writer')return '桌面会话暂时无法通过 CLI 续接，尚未排入 Codex。可在电脑「管理绑定」切换到原生排队。'
  return '会自动重试。'+(host?'也可让原会话主动领取。':'可在电脑端开启原会话监听。')
 }
 function dispatchCard(s){
  const card=node('article','dispatch')
  card.dataset.submission=s.submissionId
  const settled=s.status==='replied'||s.status==='resolved'
  const top=node('div','msgTop'),title=node('b','','我 → '+(s.agent||'Codex'))
  icon(title,'user-round')
  top.append(title,stamp(s));card.append(top)
  if(s.replyTo){
   const parent=btn('',()=>focusMessage(s.replyTo),'parentText')
   icon(parent,'reply');parent.append(node('span','',(findMessage(s.replyTo)?.text||s.quotedMarkdown).slice(0,120)))
   card.append(parent)
  }
  if(!settled){
   addReferences(card,s.references)
   if(s.userComment)card.append(markdown(s.userComment))
  }
  const type=s.regionCount?(s.pageRequest?'本页 + ':'')+'选区 '+s.regionCount:s.textOnly?'纯文字':s.region?'选区':s.pageRequest?'本页':'手稿 · '+s.pages.length+' 页'
  const open=btn(type+(s.pageRequest&&!s.regionCount?'快照':''),()=>view(s),'snapshot')
  open.title=s.textOnly?'查看消息和进度':'查看发送时的快照';icon(open,s.textOnly?'message-square':'image')
  const actions=node('div','actions')
  const delivery=btn(status(s),()=>s.replyId?focusMessage(s.replyId):view(s),'delivery')
  delivery.title=s.replyId?'定位对应回复':'查看进度与处理方式'
  if(settled){
   // Keep a compact entry at the original point in the conversation.
   card.classList.add('settled')
   const original=s.userComment&&s.userComment!=='请查看这块手写选区及关联内容。'?s.userComment:''
   const auto=original==='请回答引用中的批注。'||original==='请按引用顺序逐条回复批注。'
   const caption=(auto&&s.references?.find(r=>r.comment)?.comment)||original||type+(s.pageRequest?'快照':'')
   const summary=!s.references?.length&&!scope()&&agentNames().length>1?(s.agent||'Codex')+' · '+caption:caption
   open.replaceChildren(node('span','',summary))
   icon(open,s.textOnly?'message-square':s.region||s.regionCount?'scan':s.pageRequest?'image':'notebook-pen')
   open.title='我 → '+(s.agent||'Codex')+' · '+stamp(s).textContent+' · '+caption
   open.setAttribute('aria-label',open.title+(s.textOnly?'，查看消息和进度':'，查看快照和进度'))
   const link=pageLink(s.pages[0]?.id)
   if(link){link.title=link.textContent;link.setAttribute('aria-label',link.title);actions.append(link)}
   icon(delivery,s.replyId?'corner-down-right':'check')
   actions.append(open,delivery)
   card.replaceChildren(actions)
   if(s.references?.length)actions.prepend(quoteHistory(card,s.submissionId,s.references))
   return card
  }
  icon(delivery,'chevron-right')
  delivery.classList.toggle('waiting',s.status==='pending')
  delivery.classList.toggle('reading',s.wake?.stage==='running')
  actions.append(open,delivery)
  card.append(actions)
  if(host&&s.status==='pending'&&!s.wake&&autoWake(s.agent)){
   actions.append(btn('唤醒处理',async()=>{
    if(confirm('把'+(s.textOnly?'这条文字消息':'这次提交的原始快照和问题')+'交给「'+s.agent+'」现已绑定的会话？将使用一次电脑账号额度，只返回文字。'))await call('wake',{op:'sendPending',agent:s.agent,id:s.submissionId})
   },'wakePending'))
  }
  if(s.wake?.stage==='waiting'&&s.status==='pending'){
   card.append(node('small','wakeWait',waitNote(s)))
   if(host&&!s.wake.notification)card.append(btn('原会话监听 ↗',()=>center.setupListener(s.agent),'setupListener'))
   if(host&&['sent','unknown'].includes(s.wake.notification))card.append(btn('打开原会话 ↗',async()=>{
    const data=await call('connections')
    const route=data.agents.find(a=>a.name===s.agent)?.wake
    if(data.sessionId!==course.id||!route?.thread||route.delivery!=='queue')return toast('会话绑定已变更，请在 Agent 管理核对')
    location.href='codex://threads/'+encodeURIComponent(route.thread)
   },'setupListener openQueuedThread'))
  }
  if(s.wake?.stage==='held'&&s.status==='pending')card.append(node('small','wakeWait',waitNote(s)))
  if(s.wake?.stage==='failed'&&s.status==='pending'){
   const info=node('div','wakeError',s.wake.error)
   if(host&&!s.wake.notification&&autoWake(s.agent))info.append(btn('重试',async()=>{
    if(confirm('请先核对原 Codex 会话是否已有回答。重试会再用一次电脑账号额度，继续吗？'))await call('wake',{op:'retry',agent:s.agent,id:s.submissionId})
   },'wakeRetry'))
   card.append(info)
  }
  const link=pageLink(s.pages[0]?.id)
  if(link)card.append(link)
  return card
 }
 function intro(){
  stream.append(el('intro').content.cloneNode(true))
  el('desc').textContent=scope().startsWith('to:')?'直接提问，或附上当前页一起讨论。':'选择接收人，直接提问或附上当前页。'
  for(const [name,q] of [['list-checks','整理这页笔记'],['lightbulb','帮我拓展思路'],['scan-text','识别手写内容']]){
   const b=btn(q,()=>{input.value=q;overallQuestion()})
   icon(b,name);el('suggest').append(b)
  }
 }
 function showBusy(value){
  const show=value&&tab==='lectures'&&(!scope()||scope()==='quick')
  if(!show){el('busyNotice')?.remove();return}
  if(el('busyNotice'))return
  const text=node('small','','Codex CLI 正在回答…')
  text.id='busyNotice';text.setAttribute('role','status')
  stream.append(text)
 }
 function endOfStream(){
  stream.scrollTop=stream.scrollHeight
  el('unread').hidden=true
 }
 function sent(){
  if(tab!=='lectures')return
  if(search.value){search.value='';render()}
  endOfStream()
 }
 function article(msg){
  const card=node('article','lesson');card.id='msg-'+msg.id
  card.dataset.replyTo=msg.to||''
  const top=node('div','msgTop')
  const me=msg.role==='user'||!!msg.key?.startsWith('sync-user-')
  card.classList.toggle('student',me)
  const sender=msg.kind==='note'?author(msg):(me?'我 · ':'')+author(msg)+(msg.to?' · 回复':'')
  top.append(node('b','',sender),stamp(msg))
  icon(top.firstElementChild,me?'user-round':'sparkles')
  card.append(top)
  if(msg.replyTo){
   const original=findMessage(msg.replyTo)
   if(original){
    const parent=btn('',()=>focusMessage(original.id),'parentText')
    icon(parent,'reply');parent.append(node('span','',original.text.slice(0,120)))
    card.append(parent)
   }
  }
  const originPage=msg.pageId&&pageLink(msg.pageId)
  if(msg.references?.length&&anchors.directAnswered(msg.id))top.insertBefore(quoteHistory(card,msg.id,msg.references),top.lastChild)
  else addReferences(card,msg.references)
  if(originPage)card.append(originPage)
  const sub=course.submissions.find(s=>s.submissionId===msg.to)
  if(sub){
   const back=btn(sub.textOnly?'查看原问题 ↗':'查看引用快照 ↗',()=>view(course.submissions.find(s=>s.submissionId===msg.to)||sub),'linkBtn receiptBack')
   card.append(back)
  }
  const lines=msg.text.replace(/\r\n?/g,'\n').split('\n')
  const tokens=md.parse(lines.join('\n'),{})
  let count=0
  for(const t of tokens){
   if(!t.map||t.level!==0||t.nesting<0)continue
   const raw=lines.slice(...t.map).join('\n')
   const block='block'+count++
   const wrap=node('div','lessonBlock');wrap.dataset.block=block
   const body=markdown(raw,(f,i)=>pick(msg,f.raw,block+'-math'+i,f.tex.trim()))
   wrap.append(body)
   if(!t.type.startsWith('heading')&&t.type!=='hr'&&t.type!=='math'){
    const q=btn('',()=>pick(msg,raw,block),'blockQuote')
    q.title='选取此段';icon(q,'quote');wrap.append(q)
   }
   card.append(wrap)
  }
  const actions=node('div','actions')
  actions.append(btn('选取整条',()=>pick(msg,msg.text,'all'),'quoteAll'))
  icon(actions.firstElementChild,'pen-line')
  if(!me){
   if(!msg.kind||msg.kind==='direct'){
    const follow=btn('追问',()=>followUp(msg),'followUp')
    follow.title='引用这条消息并追问 '+author(msg);icon(follow,'reply');actions.append(follow)
   }
   const write=btn('',()=>writeToBoard(msg.text),'toBoard')
   write.title='写到画板';icon(write,'notebook-pen');actions.append(write)
  }else if(host&&msg.who==='平板'){
   actions.append(btn('引用到输入框',()=>{input.value=msg.text;overallQuestion()}))
  }
  card.append(actions)
  return card
 }
 function linkManuscripts(card,msg){
  const linked=course.answers.filter(a=>!a.deletedAt&&a.sourceMessageId===msg.id)
  for(const entry of card.querySelectorAll('.backlink')){
   const a=linked.find(row=>row.id===entry.dataset.answer)
   if(!a||entry.textContent!==refName(a))entry.remove()
  }
  for(const a of linked){
   if(card.querySelector('[data-answer="'+a.id+'"]'))continue
   const link=btn('',()=>openPage(a.id),'backlink')
   link.append(node('span','',refName(a)))
   link.dataset.answer=a.id
   link.classList.toggle('active',a.id===page?.answer)
   link.title='继续书写 · '+a.quotedMarkdown.slice(0,60)
   icon(link,'notebook-pen')
   const wrap=sourceNode(card,a).closest('.lessonBlock')
   ;(wrap||card.querySelector('.actions')).append(link)
  }
  return card
 }
 // Use rendered text offsets for positioning and keep the original LaTeX for the Agent.
 // A formula counts as one selectable unit, even if a drag ends inside its KaTeX spans.
 function pickRange(input){
  const r=input.cloneRange()
  const element=n=>n.nodeType===1?n:n.parentElement
  const card=element(r.startContainer)?.closest('.lesson')
  if(!card?.id||!card.contains(r.endContainer))return
  const msg=findMessage(card.id.slice(4))
  if(!msg)return
  const startFormula=element(r.startContainer).closest('.formula')
  const endFormula=element(r.endContainer).closest('.formula')
  if(startFormula)r.setStartBefore(startFormula)
  if(endFormula)r.setEndAfter(endFormula)
  const root=element(r.startContainer).closest('.markdown')
  const endRoot=element(r.endContainer).closest('.markdown')
  const block=root?.closest('.lessonBlock')?.dataset.block
  if(!block||!endRoot||r.collapsed)return
  const bounds=r.getBoundingClientRect(),area=stream.getBoundingClientRect()
  if(!bounds.width||bounds.bottom<area.top||bounds.top>area.bottom)return
  const clone=r.cloneContents()
  clone.querySelectorAll('.blockQuote,.actions,.msgTop,.backlink').forEach(n=>n.remove())
  clone.querySelectorAll('[data-raw]').forEach(n=>n.replaceWith(n.dataset.raw))
  const text=clone.textContent.trim()
  if(!text)return
  const head=new Range(),tail=new Range()
  head.selectNodeContents(root);head.setEnd(r.startContainer,r.startOffset)
  tail.selectNodeContents(endRoot);tail.setEnd(r.endContainer,r.endOffset)
  const sourceRange={start:head.toString().length,end:tail.toString().length}
  if(root!==endRoot)sourceRange.endBlock=endRoot.closest('.lessonBlock').dataset.block
  if(root===endRoot&&sourceRange.end<=sourceRange.start)return
  pick(msg,text,block,'',sourceRange)
 }
 document.addEventListener('selectionchange',()=>{
  const sel=getSelection()
  if(!sweep&&sel.rangeCount&&!sel.isCollapsed)pickRange(sel.getRangeAt(0))
 })

 // In lasso mode a horizontal pen or touch sweep selects words directly.
 // Keep vertical panning native, including pointercancel when the browser takes over.
 let sweep=null,suppressTap=false
 function caret(e,card){
  const p=document.caretPositionFromPoint?.(e.clientX,e.clientY)
  const r=p?new Range():document.caretRangeFromPoint?.(e.clientX,e.clientY)
  if(p)r.setStart(p.offsetNode,p.offset)
  if(!r||!card.contains(r.startContainer))return
  r.collapse(true)
  return r
 }
 stream.addEventListener('pointerdown',e=>{
  suppressTap=false
  if(tool!=='lasso'||e.pointerType==='mouse'||e.button!==0||!e.isPrimary||!CSS.highlights||!window.Highlight)return
  const card=e.target.closest('.lessonBlock .markdown')?.closest('.lesson')
  if(!card)return
  const start=caret(e,card)
  if(start){
   e.preventDefault()
   sweep={id:e.pointerId,card,start,x:e.clientX,y:e.clientY}
  }
 })
 stream.addEventListener('pointermove',e=>{
  const s=sweep
  if(!s||s.id!==e.pointerId)return
  if(!suppressTap){
   const dx=Math.abs(s.x-e.clientX),dy=Math.abs(s.y-e.clientY)
   if(e.pointerType==='touch'&&dy>5&&dy>dx){sweep=null;return}
   if(dx<5)return
  }
  const end=caret(e,s.card)
  if(!end)return
  if(!suppressTap){
   stream.setPointerCapture(e.pointerId)
   suppressTap=true
  }
  const [from,to]=s.start.compareBoundaryPoints(Range.START_TO_START,end)<=0?[s.start,end]:[end,s.start]
  const span=from.cloneRange()
  span.setEnd(to.startContainer,to.startOffset)
  if(!span.collapsed)pickRange(span)
 })
 // A horizontal swipe handled by us must not start browser inertia,
 // which would consume the user's next tap as a request to stop scrolling.
 stream.addEventListener('touchmove',e=>{
  if(sweep&&suppressTap&&e.cancelable)e.preventDefault()
 },{passive:false})
 for(const type of ['pointerup','pointercancel'])stream.addEventListener(type,e=>{
  if(sweep?.id===e.pointerId)sweep=null
 })
 stream.addEventListener('click',e=>{
  if(suppressTap&&e.detail){e.preventDefault();e.stopPropagation();suppressTap=false}
 },true)
 async function openPage(answer){
  await call('open',{answer})
  if(narrow.matches)hide()
 }
 let showBin=false,managing=false,visibleRecords=[]
 const selectedRecords=new Set()
 function resetRecords(){
  managing=false
  selectedRecords.clear()
 }
 function refreshBatch(){
  const total=visibleRecords.length,n=selectedRecords.size
  const all=el('selectRecords')
  all.checked=!!total&&total===n
  all.indeterminate=n>0&&n<total
  all.disabled=!total
  el('selectionCount').textContent='已选 '+n
  const fav=el('favoriteRecords')
  fav.hidden=showBin
  fav.disabled=!n
  fav.textContent=n&&visibleRecords.every(a=>!selectedRecords.has(a.id)||a.star)?'取消收藏':'收藏'
  el('moveRecords').disabled=!n
  el('moveRecords').textContent=showBin?'恢复':'删除'
  el('moveRecords').classList.toggle('recordRemove',!showBin)
  el('manageRecords').textContent=managing?'完成':'管理'
  el('manageRecords').disabled=!total&&!managing
  el('manageRecords').setAttribute('aria-pressed',String(managing))
  el('recordBatch').hidden=!managing
 }
 async function changeRecords(op,ids,extra={}){
  if(!ids.length)return
  if(op==='trash'){
   const label=ids.length===1?'「'+refName(course.answers.find(a=>a.id===ids[0]))+'」':ids.length+' 份手稿'
   if(!confirm('将'+label+'和其中的全部页面移至回收站？可随时恢复。已发送的快照和回复会保留。'))return
  }
  const workspace=course.id
  await call('manuscript',{op,ids,...extra})
  if(course.id!==workspace)return
  if(managing){resetRecords();render()}
  const result={trash:'已移至回收站',restore:'已恢复到手稿',rename:'名称已更新',favorite:extra.value?'已收藏':'已取消收藏'}
  toast(result[op])
 }
 function renameRecord(a){
  const name=prompt('手稿名称（最多 60 字，留空恢复默认名称）',a.name||refName(a))
  if(name!==null&&name.trim()!==refName(a))return changeRecords('rename',[a.id],{name})
 }
 el('manageRecords').onclick=()=>{selectedRecords.clear();managing=!managing;render()}
 el('recordTrash').onclick=()=>{
  resetRecords();showBin=!showBin;starred=false;filter.value='';search.value=''
  render();stream.scrollTop=0
 }
 el('selectRecords').onchange=e=>{
  selectedRecords.clear()
  if(e.target.checked)for(const a of visibleRecords)selectedRecords.add(a.id)
  render()
 }
 el('moveRecords').onclick=()=>changeRecords(showBin?'restore':'trash',[...selectedRecords]).catch(fail)
 el('favoriteRecords').onclick=()=>{
  const value=visibleRecords.some(a=>selectedRecords.has(a.id)&&!a.star)
  changeRecords('favorite',[...selectedRecords],{value}).catch(fail)
 }
 function historyCard(a){
  const box=node('article','lesson manuscript')
  box.dataset.id=a.id
  box.classList.toggle('current',page?.answer===a.id)
  const top=node('div','msgTop')
  const source=findMessage(a.sourceMessageId)
  const origin=btn('',()=>focusMessage(a.sourceMessageId,a),'source')
  origin.title=refName(a)+' · 定位引用原文'
  icon(origin,'link')
  origin.append(node('span','',refName(a)))
  const date=new Date(a.deletedAt||a.createdAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
  if(managing){
   const check=node('input','recordCheck')
   check.type='checkbox'
   check.setAttribute('aria-label','选择 '+refName(a))
   check.checked=selectedRecords.has(a.id)
   check.onchange=()=>{
    if(check.checked)selectedRecords.add(a.id)
    else selectedRecords.delete(a.id)
    refreshBatch()
   }
   box.onclick=e=>{if(!e.target.closest('input,button'))check.click()}
   top.append(check,node('b','recordName',refName(a)))
  }else{
   top.append(origin)
   if(!showBin){
    const star=btn('',()=>call('star',{answer:a.id,star:!a.star}),'star')
    star.title=a.star?'取消收藏':'收藏手稿'
    star.setAttribute('aria-pressed',String(!!a.star))
    icon(star,'star')
    top.append(star)
   }
  }
  const meta=node('small','recordMeta',author(source)+' · '+a.pageCount+' 页 · '+(showBin?'删除于 ':'')+date)
  box.append(top,meta,markdown(a.quotedMarkdown))
  if(managing)return box
  const actions=node('div','actions')
  if(showBin){
   const restore=btn('恢复手稿',()=>changeRecords('restore',[a.id]),'recordRestore')
   icon(restore,'rotate-ccw')
   actions.append(restore)
  }else{
   const open=btn('打开手稿',()=>openPage(a.id),'quoteAll')
   icon(open,'notebook-pen')
   const rename=btn('',()=>renameRecord(a),'recordRename')
   rename.title='重命名手稿';icon(rename,'pencil')
   const remove=btn('',()=>changeRecords('trash',[a.id]),'recordRemove')
   remove.title='删除手稿';icon(remove,'trash-2')
   actions.append(open,btn('另写一份',()=>quote({id:a.sourceMessageId},a.quotedMarkdown,a.sourceBlockId.slice(a.sourceMessageId.length+1),a.quotedLatex,true,a.sourceRange)),rename,remove)
  }
  box.append(actions)
  const attempts=course.submissions.filter(s=>s.answerId===a.id)
  for(const [i,s] of attempts.entries()){
   const row=node('div','attempt')
   const previous=btn('第 '+(i+1)+' 次 · '+s.pages.length+' 页',()=>view(s))
   previous.title='查看提交快照'
   icon(previous,'file-text')
   row.append(previous,node('small','',s.agent||'Codex'))
   if(s.replyId)row.append(btn('查看回复',()=>focusMessage(s.replyId),'feedback'))
   else row.append(node('small','pending',status(s)))
   box.append(row)
  }
  return box
 }
 const status=s=>s.status==='resolved'?(s.resolvedBy==='drawing'?'已在画板作答':'已处理'):s.status==='replied'?'已回复':s.wake?.stage==='running'?(s.textOnly?'正在回答':'正在读图'):s.wake?.stage==='queued'?'唤醒排队中':s.wake?.stage==='waiting'&&s.status==='pending'?({sending:'正在投递',sent:'已排入 Codex',unknown:'排队未确认'})[s.wake.notification]||'等待原会话':s.wake?.stage==='held'&&s.status==='pending'?'已保留':s.wake?.stage==='failed'&&s.status==='pending'?'唤醒未完成':({pending:'等待接收',received:'已接收',replied:'已回复'})[s.status]
 // Keep a lightweight, addressable row for each older message. Full markup
 // is built only near the viewport or for an explicit jump to a reference.
 const rowInfo=new Map(),heights=new Map()
 let windowed=false,windowFrame=0,afterInput
 const fontRange=el('fontRange'),sizeTools=el('sizeTools'),sizeButton=el('chatSize')
 let fontSize=15
 function adjustFont(value,persist=true){
  const size=Math.max(12,Math.min(24,Math.round(Number(value))||15))
  const box=stream.getBoundingClientRect()
  const atEnd=stream.scrollTop+stream.clientHeight>=stream.scrollHeight-3
  const row=!atEnd&&Array.from(stream.children).find(n=>n.getBoundingClientRect().bottom>box.top)
  const keep=row&&(Array.from(row.querySelectorAll('.lessonBlock')).find(n=>n.getBoundingClientRect().bottom>box.top)||row)
  const y=keep&&keep.getBoundingClientRect().top
  const scale=size/fontSize
  fontSize=size
  fontRange.value=size
  el('fontValue').value=size
  el('fontLess').disabled=size<=12
  el('fontMore').disabled=size>=24
  pane.style.setProperty('--chat-font',size+'px')
  if(!persist)return
  try{localStorage.setItem('coink-chat-size',String(size))}catch{}
  heights.clear()
  for(const card of stream.querySelectorAll('.deferred'))card.style.height=parseFloat(card.style.height)*scale+'px'
  if(atEnd)stream.scrollTop=stream.scrollHeight
  else if(keep)stream.scrollTop+=keep.getBoundingClientRect().top-y
  queueWindow();anchors.schedule()
 }
 let initialSize
 try{initialSize=localStorage.getItem('coink-chat-size')}catch{}
 adjustFont(initialSize,false)
 function fontPanel(open){
  const atEnd=stream.scrollTop+stream.clientHeight>=stream.scrollHeight-3
  sizeTools.hidden=!open
  sizeButton.setAttribute('aria-expanded',String(open))
  if(atEnd)stream.scrollTop=stream.scrollHeight
  anchors.schedule()
 }
 sizeButton.onclick=()=>fontPanel(sizeTools.hidden)
 fontRange.oninput=()=>adjustFont(fontRange.value)
 el('fontLess').onclick=()=>adjustFont(fontSize-1)
 el('fontMore').onclick=()=>adjustFont(fontSize+1)
 el('fontReset').onclick=()=>adjustFont(15)
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!sizeTools.hidden){fontPanel(false);e.preventDefault()}
 })
 function placeholder(msg,height){
  const card=node('article','lesson deferred')
  card.id='msg-'+msg.id
  card.classList.toggle('student',msg.role==='user'||!!msg.key?.startsWith('sync-user-'))
  const lines=msg.text.split('\n').reduce((sum,line)=>sum+Math.ceil(line.length/27),0)
  const estimate=100+(lines*30+(msg.text.match(/\$\$|\\\[/g)||[]).length*18)*fontSize/15
  card.style.height=(height||heights.get(msg.id)||estimate)+'px'
  card.setAttribute('aria-label',author(msg)+' · '+msg.text.slice(0,72))
  return card
 }
 function messageCard(msg,previous,adjacent){
  const card=previous&&!msg.kind&&previous.dataset.replyTo===(msg.to||'')?previous:article(msg)
  const back=card.querySelector('.receiptBack')
  if(back)back.hidden=adjacent
  return linkManuscripts(card,msg)
 }
 function materialize(card){
  if(!card.classList.contains('deferred'))return card
  const info=rowInfo.get(card.id)
  if(!info)return card
  const next=messageCard(info.msg,null,info.adjacent)
  card.replaceWith(next)
  return next
 }
 function queueWindow(){
  if(windowed&&!pane.hidden&&!windowFrame)windowFrame=requestAnimationFrame(syncWindow)
 }
 function syncWindow(){
  windowFrame=0
  if(!windowed||pane.hidden||travel)return
  clearTimeout(afterInput)
  if(stroke||drag||rubbing||gesture||lasso.active()){
   afterInput=setTimeout(queueWindow,100)
   return
  }
  const box=stream.getBoundingClientRect()
  if(!box.height)return
  const margin=Math.max(480,box.height*1.25)
  const atEnd=stream.scrollTop+stream.clientHeight>=stream.scrollHeight-3
  // Read first and then write as a batch. Preserve the first visible row
  // when the measured height of an earlier message replaces an estimate.
  const add=[],drop=[],selection=getSelection()
  let keep
  for(const card of stream.children){
   const r=card.getBoundingClientRect()
   if(!keep&&r.bottom>box.top)keep={card,top:r.top}
   const info=rowInfo.get(card.id)
   if(!info)continue
   if(card.classList.contains('deferred')){
    if(r.bottom>=box.top-margin&&r.top<=box.bottom+margin)add.push(card)
   }else{
    heights.set(info.msg.id,r.height)
    if(r.bottom>=box.top-2*margin&&r.top<=box.bottom+2*margin)continue
    if(card.contains(document.activeElement)||anchors.editing(info.msg.id)||
      selection&&!selection.isCollapsed&&selection.containsNode(card,true))continue
    drop.push({card,msg:info.msg,height:r.height})
   }
  }
  if(!add.length&&!drop.length)return
  for(const {card,msg,height} of drop)card.replaceWith(placeholder(msg,height))
  for(const card of add){
   const shown=materialize(card)
   if(keep?.card===card)keep.card=shown
  }
  if(atEnd)stream.scrollTop=stream.scrollHeight
  else if(keep?.card.isConnected){
   const delta=keep.card.getBoundingClientRect().top-keep.top
   if(Math.abs(delta)>.5)stream.scrollTop+=delta
  }
  anchors.schedule()
  if(add.length)queueWindow()
 }
 stream.addEventListener('scroll',queueWindow,{passive:true})
 new ResizeObserver(queueWindow).observe(stream)
 function render(){
  if(!course)return
  const records=tab==='records'
  el('library').setAttribute('aria-labelledby',tab)
  el('bookmarks').hidden=!records||showBin
  sizeButton.hidden=records
  if(records&&!sizeTools.hidden)fontPanel(false)
  el('bookmarks').setAttribute('aria-pressed',String(starred))
  el('manuscriptTools').hidden=!records
  if(records)el('unread').hidden=true
  visibleRecords=[]
  if(records){
   el('recordTrash').textContent=showBin?'返回手稿':'回收站 · '+course.answers.filter(a=>a.deletedAt).length
   el('recordTrash').setAttribute('aria-pressed',String(showBin))
  }
  search.placeholder=records?(showBin?'搜索回收站':'搜索手稿'):'搜索会话'
  search.setAttribute('aria-label',search.placeholder)
  const term=search.value.trim().toLowerCase()
  const entries=records?course.answers.filter(a=>!!a.deletedAt===showBin&&(!starred||a.star)).slice().reverse():timeline()
  windowed=!records&&(entries.length>24||entries.reduce((sum,x)=>sum+(x.text?.length||0),0)>28000)
  stream.classList.toggle('windowed',windowed)
  rowInfo.clear()
  const top=stream.scrollTop
  const saved=new Map(Array.from(stream.querySelectorAll('article[id]'),a=>[a.id,a]))
  stream.replaceChildren()
  for(const x of entries){
   const origin=records?findMessage(x.sourceMessageId):x
   if(filter.value&&route(origin)!==filter.value)continue
   const text=records?refName(x)+' '+x.quotedMarkdown:x.submissionId?x.userComment+' '+x.quotedMarkdown:x.text
   if(!(author(origin)+' '+text).toLowerCase().includes(term))continue
   if(records){
    visibleRecords.push(x)
    stream.append(historyCard(x))
   }else if(x.submissionId){
    stream.append(dispatchCard(x))
   }else{
    const id='msg-'+x.id,previous=saved.get(id)
    const adjacent=!!x.to&&stream.lastElementChild?.dataset.submission===x.to
    if(windowed)rowInfo.set(id,{msg:x,adjacent})
    const deferred=previous?.classList.contains('deferred')
    if(windowed&&(!previous||deferred))stream.append(previous||placeholder(x))
    else stream.append(messageCard(x,deferred?null:previous,adjacent))
   }
  }
  if(records){
   const visible=new Set(visibleRecords.map(a=>a.id))
   for(const id of selectedRecords)if(!visible.has(id))selectedRecords.delete(id)
   refreshBatch()
  }
  if(!stream.childElementCount&&!records&&!term)intro()
  if(!stream.childElementCount){
   const empty=node('div','empty')
   const filtering=term||filter.value
   const label=filtering?'没有匹配的内容':showBin?'回收站为空':starred?'还没有收藏':'还没有引用手稿'
   const hint=filtering?'试试其他关键词或会话。':showBin?'删除的整份手稿可以在这里恢复。':starred?'在手稿中点收藏，就能在这里找到。':'在会话中引用消息，手稿会保存在这里。'
   empty.append(node('b','',label),node('p','',hint));icon(empty,filtering?'search':'notebook-pen')
   if(records&&!filtering&&!showBin)empty.append(btn(starred?'查看全部手稿':'打开会话',()=>starred?el('bookmarks').click():switchTab('lectures')))
   stream.append(empty)
  }
  showBusy(busy)
  stream.scrollTop=top
  queueWindow();anchors.schedule()
 }
 function update(pageCount){
  if(!course||!page)return
  const a=course.answers.find(a=>!a.deletedAt&&a.id===page.answer)
  if(a&&pageCount&&a.pageCount!==pageCount){
   a.pageCount=pageCount
   if(tab==='records')render()
  }
  for(const card of stream.querySelectorAll('.manuscript'))card.classList.toggle('current',card.dataset.id===a?.id)
  el('question').hidden=!a
  for(const link of stream.querySelectorAll('.backlink'))link.classList.toggle('active',link.dataset.answer===a?.id)
  if(lastAnswer!==a?.id){
   lastAnswer=a?.id
   el('question').classList.remove('compact');el('collapse').title='折叠引用'
   if(a){
    el('prompt').replaceChildren(markdown(a.quotedMarkdown))
    el('origin').onclick=()=>focusMessage(a.sourceMessageId,a)
    el('prompt').scrollTop=0
   }
  }
  if(a){
   el('refNumber').textContent=refName(a)
   el('origin').title=refName(a)+' · 定位引用原文'
   const s=course.submissions.filter(s=>s.answerId===a.id&&!s.pageRequest).at(-1)
   el('submit').textContent=s?status(s)+' · 再发':'发送手稿'
  }
 }
 function pictures(parent,images,submission){
  for(const [i,png] of images.entries()){
   if(submission?.regionCount){
    const refs=submission.references.flatMap((ref,j)=>ref.imageNumbers?.includes(i+1)?[j+1]:[])
    parent.append(node('small','linkedNumbers','图 '+(i+1)+' · '+(refs.length?'引用 '+refs.join('、')+' 的选区':'整页快照')))
   }
   const img=node('img');img.src='data:image/png;base64,'+png
   parent.append(img)
  }
 }
 function modal(title){
  delete review.dataset.submission
  el('reviewTitle').textContent=title;el('reviewStatus').textContent=''
  el('paperList').replaceChildren();el('confirmSubmit').hidden=true
  if(!review.open)review.showModal()
  return el('paperList')
 }
 function progress(s){
  const box=el('receiptProgress')
  if(!box||review.dataset.submission!==s.submissionId)return
  const agent=s.agent||'Codex',responses=course.messages.filter(m=>m.to===s.submissionId)
  el('reviewTitle').textContent=agent+' · '+status(s)
  const timeline=node('div','receiptTimes')
  function step(text,time){
   if(!time)return
   const label=node('span','',text)
   label.append(node('small','',new Date(time).toLocaleTimeString('zh-CN',{hour12:false})))
   label.title=new Date(time).toLocaleString()
   timeline.append(label)
  }
  step('已发送',s.createdAt)
  if(s.receivedAt&&(!s.wake||s.wake.stage!=='failed'||s.status==='received'||s.status==='replied'))step(s.wake?.stage==='running'?status(s):'已接收',s.receivedAt)
  if(s.status==='replied')step('已回复',s.repliedAt||responses.at(-1)?.createdAt)
  else if(s.status==='resolved')step(status(s),s.resolvedAt)
  const tools=node('div','receiptTools')
  const update=async(op,messageId)=>{
   try{
    await call('receipt',{op,id:s.submissionId,messageId,sessionId:s.sessionId||course.id})
    if(review.dataset.submission===s.submissionId)review.close()
   }catch(e){el('reviewStatus').textContent=e.message}
  }
  if(s.replyId){
   const jump=btn('定位回复',()=>{review.close();return focusMessage(s.replyId)},'receiptJump')
   icon(jump,'corner-down-right');tools.append(jump)
  }else if(s.status==='resolved'){
   if(s.resolvedBy==='user')tools.append(btn('撤销已处理标记',()=>update('reopen'),'receiptReopen'))
  }else if(!['running','queued'].includes(s.wake?.stage)){
   const candidates=course.messages.filter(m=>!m.to&&(m.agent||'Codex')===agent&&m.role!=='user'&&!m.key?.startsWith('sync-user-')&&m.createdAt>=s.createdAt)
   if(candidates.length){
    const choose=node('select','receiptLink')
    choose.setAttribute('aria-label','选择同一会话的已有回复')
    choose.add(new Option('选择已有回复…',''))
    for(const msg of candidates.reverse())choose.add(new Option(stamp(msg).textContent+' · '+msg.text.slice(0,90),msg.id))
    const link=btn('关联回复',()=>update('resolve',choose.value),'receiptAttach')
    link.disabled=true
    choose.onchange=()=>{link.disabled=!choose.value}
    tools.append(choose,link)
   }
   if(host)tools.append(btn(s.status==='received'?'复制继续处理指令':'复制查收指令',async()=>{
    const {folder}=await call('connections')
    const text='请使用 '+folder.replaceAll('\\','/')+'/COINK_AGENT_GUIDE.md 的接口，处理工作区 '+JSON.stringify(s.sessionId||course.id)+' 中发给 '+JSON.stringify(agent)+' 的提交 '+s.submissionId+'。仅处理这一条。先用 read 核对。'+(s.textOnly?'本次仅发了文字，请勿读取画板。用 reply 回答。':'查看提交快照，文字答复用 reply 回到原提交，画板作答用 draw --to 关联提交。')+'已答复或已处理就停止。'
    try{await navigator.clipboard.writeText(text);el('reviewStatus').textContent='已复制这条提交的处理指令'}
    catch{prompt('复制给对应的 Agent',text)}
   },'receiptCopy'))
   tools.append(btn('标记已处理',()=>update('resolve'),'receiptResolve'))
   tools.append(node('small','','若已在其他地方答复，可标记已处理。保留原稿，也可以撤销。'))
  }
  box.replaceChildren(timeline,tools)
  const result=el('receiptReplies')
  result.replaceChildren(...responses.map(m=>markdown(m.text)))
 }
 async function view(s){
  const list=modal('提交记录')
  review.dataset.submission=s.submissionId
  const box=node('div'),pics=node('div'),replies=node('div')
  box.id='receiptProgress';replies.id='receiptReplies'
  list.append(box)
  if(s.quotedMarkdown)list.append(markdown(s.quotedMarkdown))
  list.append(node('p','',s.userComment),pics,replies)
  progress(s)
  if(!s.pages.length)return
  const {images}=await call('images',{id:s.submissionId})
  if(pics.isConnected)pictures(pics,images,s)
 }
 async function prepare(){
  const sessionId=course.id
  const list=modal('预览引用手稿')
  const chosen=new Map()
  const confirm=el('confirmSubmit')
  let request=uid(),loading=0
  const candidates=course.answers.filter(a=>!a.deletedAt).sort((a,b)=>Number(b.id===page.answer)-Number(a.id===page.answer))
  for(const a of candidates){
   const box=node('div','previewBox'),label=node('label'),check=node('input'),body=node('div')
   check.type='checkbox';check.checked=a.id===page.answer
   label.append(check,markdown(a.quotedMarkdown));if(a.name)box.append(node('b','',a.name));box.append(label,body);list.append(box)
   check.onchange=async()=>{
    request=uid();chosen.delete(a.id);body.replaceChildren()
    confirm.disabled=!chosen.size||!!loading
    if(!check.checked)return
    loading++;check.disabled=true;confirm.disabled=true
    try{
     const {preview}=await call('preview',{answers:[a.id]})
     const pages=preview[0].pages
     pictures(body,pages.map(p=>p.png))
     const comment=node('textarea');comment.placeholder='补充说明（可选），例如：我从第二步开始不确定';comment.maxLength=6000
     comment.oninput=()=>{request=uid()}
     const target=node('select','recipient')
     const source=course.messages.find(m=>m.id===a.sourceMessageId)?.agent||'Codex'
     for(const agent of agentNames()){
      const opt=new Option('提交给 '+agentOption(agent),agent,false,source===agent)
      if(paused(agent)){opt.disabled=true;opt.textContent+='（暂停）'}
      target.add(opt)
     }
     if(target.selectedOptions[0]?.disabled)target.selectedIndex=Array.from(target.options).findIndex(o=>!o.disabled)
     target.onchange=()=>{request=uid()}
     body.append(comment,target)
     chosen.set(a.id,{hashes:pages.map(p=>p.hash),comment,target})
    }catch(e){check.checked=false;el('reviewStatus').textContent=e.message}
    finally{check.disabled=false;loading--;confirm.disabled=!chosen.size||!!loading}
   }
   if(check.checked)check.onchange()
  }
  confirm.hidden=false
  el('reviewStatus').textContent='「自动唤醒」会尝试续接。「原生排队」会通知原会话，若未领取请打开它。处理手稿会使用电脑账号额度。'
  confirm.onclick=async()=>{
   confirm.disabled=true
   const rows=Array.from(chosen,([answer,r])=>({answer,agent:r.target.value,hashes:r.hashes,comment:r.comment.value}))
   try{
    if(sessionId!==course.id)throw Error('工作区已切换')
    if(Array.from(chosen.values()).some(r=>!r.target.value))throw Error('暂无可接收的 Agent')
    const result=await call('submit',{rows},request)
    review.close();toast('已提交 '+result.ids.length+' 份手稿，可在会话中查看进度')
   }catch(e){el('reviewStatus').textContent='提交未确认 · '+e.message;confirm.disabled=false}
  }
 }
 el('submit').onclick=()=>prepare().catch(fail)
 el('cancelReview').onclick=()=>review.close()
 el('collapse').onclick=()=>{
  const compact=el('question').classList.toggle('compact')
  el('collapse').title=compact?'展开引用':'折叠引用'
 }
 new ResizeObserver(()=>{el('question').parentElement.style.setProperty('--q',el('question').offsetHeight+'px')}).observe(el('question'))
 toggle.onclick=()=>setPane(pane.hidden)
 el('shade').onclick=hide
 for(const k of tabs){
  el(k).onclick=()=>switchTab(k)
  el(k).onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight'].includes(e.key))return
   e.preventDefault()
   const direction=e.key==='ArrowRight'?1:-1
   switchTab(tabs[(tabs.indexOf(k)+direction+tabs.length)%tabs.length])
   el(tab).focus()
  }
 }
 el('bookmarks').onclick=()=>{starred=!starred;render();stream.scrollTop=0}
 el('renameWorkspace').onclick=()=>{
  const name=window.prompt('工作区名称',course.name)
  if(name?.trim())call('renameWorkspace',{name:name.trim()}).catch(fail)
 }
 el('backToBoard').onclick=()=>openPage('').catch(fail)
 el('freeboard').onclick=()=>openPage('').catch(fail)
 el('createCourse').onclick=()=>{const name=window.prompt('新工作区名称');if(name?.trim())call('create',{name:name.trim()}).then(show).catch(fail)}
 el('courses').onchange=e=>call('switch',{sessionId:e.target.value}).then(show).catch(fail)
 search.oninput=()=>{el('unread').hidden=true;render();stream.scrollTop=0}
 filter.onchange=()=>{
  search.value='';render()
  if(tab==='lectures'){syncDraft();endOfStream()}
  else stream.scrollTop=0
 }
 el('archive').onclick=async()=>{
  try{
   const {archive}=await call('export')
   const link=node('a')
   link.href=URL.createObjectURL(new Blob([JSON.stringify(archive)],{type:'application/json'}))
   link.download='CoInk-'+course.name+'.json';link.click()
   setTimeout(()=>URL.revokeObjectURL(link.href),10000)
  }catch(e){fail(e)}
 }
 const grip=el('grip')
 function resizePane(){
  if(savedWidth)pane.style.width=Math.max(300,Math.min(innerWidth-440,savedWidth))+'px'
  el('shade').hidden=pane.hidden||!narrow.matches
 }
 grip.onpointerdown=e=>grip.setPointerCapture(e.pointerId)
 grip.onpointermove=e=>{
  if(grip.hasPointerCapture(e.pointerId)){savedWidth=e.clientX;resizePane()}
 }
 window.addEventListener('resize',resizePane)
 narrow.addEventListener('change',()=>{if(narrow.matches&&(tool!=='lasso'||innerWidth<760))hide()})
 el('unread').onclick=()=>{search.value='';render();endOfStream()}
 function agentNames(){return [...new Set([...(course.agents||[]),...course.messages.map(m=>m.agent||'Codex'),...course.submissions.map(s=>s.agent||'Codex')])]}
 function paused(agent){return course.policies?.some(p=>p.agent===agent&&p.mode==='paused')}
 function receive(m){
  if(m.type==='result'){requests.get(m.request)?.(m);return true}
  if(m.type==='listeners'){
   if(m.sessionId!==course?.id)return true
   // A lease change must not rebuild the Markdown stream or reset the draft.
   course.listeners=m.listeners
   for(const select of [filter,destination])for(const opt of select.options){
    if(opt.value.startsWith('to:'))opt.textContent=agentOption(opt.value.slice(3))
   }
   for(const note of stream.querySelectorAll('.wakeWait')){
    const s=course.submissions.find(s=>s.submissionId===note.closest('.dispatch').dataset.submission)
    if(s)note.textContent=waitNote(s)
   }
   refreshMode()
   center.listenerStatus()
   if(el('connections').open)center.refresh()
   return true
  }
  if(m.type!=='study')return false
  const changed=course?.id!==m.course.id
  const refresh=changed||JSON.stringify(course)!==JSON.stringify(m.course)
  const atEnd=stream.scrollTop+stream.clientHeight>=stream.scrollHeight-36
  const old=changed?null:course
  if(old===null){heights.clear();expandedQuotes.clear();stopTravel();storeDraft()}
  course=m.course
  course.boardMessages??=[];course.pageRefs??=[]
  if(refresh)anchors.syncReferences()
  const selected=changed?'':filter.value,names=agentNames()
  filter.replaceChildren(new Option('全部会话',''),
   ...names.map(n=>new Option(agentOption(n),'to:'+n)),
   new Option('独立提问 · Codex CLI','quick'),new Option('共享留言','note'))
  filter.value=selected
  if(filter.selectedIndex<0)filter.value=''
  el('courses').replaceChildren(...m.courses.map(c=>new Option(c.name,c.id,false,c.id===course.id)))
  if(changed){
   views.lectures={};views.records={};starred=false;showBin=false;resetRecords()
   tab='lectures';search.value='';review.close()
   el('unread').hidden=true
   for(const k of tabs)el(k).classList.remove('badge')
   present()
  }
  if(refresh){
   if(review.open&&review.dataset.submission){
    const target=course.submissions.find(s=>s.submissionId===review.dataset.submission)
    if(target)progress(target)
   }
   updateRecipients(names.filter(n=>!paused(n)),changed)
   render()
  }
  anchors.update(changed)
  if(first&&!narrow.matches&&(host||course.messages.length))show()
  if(changed)stream.scrollTop=stream.scrollHeight
  if(first){
   const url=new URL(location.href)
   const panel=url.searchParams.get('panel')
   if(panel==='manuscripts'||panel==='chat'){
    show();switchTab(panel==='chat'?'lectures':'records')
    url.searchParams.delete('panel')
    history.replaceState(null,'',url)
   }
  }
  if(old&&refresh){
   const previous=new Set(old.boardMessages.map(m=>m.id))
   const arrivals=[...course.messages.slice(old.messages.length),...course.submissions.slice(old.submissions.length),
    ...course.boardMessages.filter(x=>!previous.has(x.id))]
   const visible=arrivals.some(m=>!scope()||scope()===route(m))
   if(arrivals.length&&(pane.hidden||tab!=='lectures'))el('lectures').classList.add('badge')
   if(visible&&tab==='lectures'){
    if(atEnd&&!search.value&&!pane.hidden&&!travel)endOfStream()
    else el('unread').hidden=false
   }
   updateBadge()
  }
  first=false
  center.listenerStatus()
  update()
  return true
 }
 function separate(a){
  const block=a.sourceBlockId.slice(a.sourceMessageId.length+1)
  quote({id:a.sourceMessageId},a.quotedMarkdown,block,a.quotedLatex,false,a.sourceRange)
 }
 return {receive,update,call,hide,scope,showBusy,sent,findMessage,markdown,separate,agentNames,paused,focusMessage,sourceNode,
  manuscriptName(id){
   const a=course.answers.find(a=>a.id===id)
   return a?refName(a):'引用手稿'
  },
  openMessages(){show();switchTab('lectures')},
  quoteLabel,allMessages(){filter.value='';filter.onchange()},
  workspace:()=>course,reading:()=>tab==='lectures'&&!pane.hidden,disconnect(){for(const cb of requests.values())cb({error:'已断线，重连后可重试'})}}
}
