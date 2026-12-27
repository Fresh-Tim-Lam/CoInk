const {chromium}=require('playwright-core')
const cp=require('child_process'),fs=require('fs'),path=require('path'),assert=require('assert/strict')
const {EventEmitter,once}=require('events')

// Exercise the real transport and PNG creation without starting a model.
if(process.argv.includes('--serve')){
 const spawn=cp.spawn
 cp.spawn=(cmd,args,opts)=>{
  if(cmd!=='codex')return spawn(cmd,args,opts)
  assert.equal(args[0],'exec')
  assert(args.includes('read-only')&&args.includes('shell_tool')&&args.includes('plugins'))
  const image=args.find(arg=>arg.startsWith('--image='))
  if(image)assert(fs.statSync(image.slice(8)).size>50)
  const child=new EventEmitter()
  child.stderr=new EventEmitter()
  child.stdin=new EventEmitter()
  child.stdin.end=prompt=>{
   assert(prompt.includes('测试读图'))
   if(!image){
    assert(prompt.includes('纯文字提问')&&!prompt.includes('"history"')&&!prompt.includes('"quote"'))
    assert(!fs.existsSync(path.join(opts.cwd,'page.png')))
   }
   if(prompt.includes('追问测试读图'))assert(prompt.includes('"followUp":"模拟回复已收到本页图像"'))
   fs.writeFileSync(args[args.indexOf('-o')+1],image?'模拟回复已收到本页图像':'模拟文字回复')
   setTimeout(()=>child.emit('close',0),150)
  }
  return child
 }
 require('../server')
}else run().catch(e=>{console.error(e);process.exitCode=1})

async function run(){
 const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'coink-manuscripts-'))
 const port=20000+Math.floor(Math.random()*35000),base='http://127.0.0.1:'+port
 const env={...process.env,COINK_PORT:String(port),COINK_DATA_DIR:dir}
 async function agent(action,args={}){
  const result=await fetch(base+'/bridge',{method:'POST',headers:{'X-CoInk':'agent'},body:JSON.stringify({action,agent:'研习搭档',session:'main',...args})})
  const data=await result.json()
  if(data.error)throw Error(data.error)
  return data
 }
 async function start(){
  const proc=cp.fork(__filename,['--serve'],{env,silent:true})
  proc.stderr.pipe(process.stderr)
  await once(proc.stdout,'data')
  return proc
 }
 let server=await start(),browser
 try{
  browser=await chromium.launch({channel:'msedge'})
  const host=await browser.newPage({viewport:{width:936,height:901}})
  const guest=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820}})
  const errors=[]
  for(const p of [host,guest]){p.setDefaultTimeout(6000);p.on('pageerror',e=>{errors.push(e);console.log(e)})}
  await host.goto(base+'/?panel=manuscripts');await host.waitForFunction(()=>ready)
  assert(await host.isVisible('#recordTrash'))
  await host.click('#pair');await host.waitForSelector('#pairDialog[open]')
  const url=await host.textContent('#pairDialog a')
  await host.click('#dismiss');await guest.goto(url)
  await guest.waitForFunction(()=>ready&&!host)
  const free=await host.evaluate(()=>page.id)
  const source=await agent('push',{key:'source',text:'讨论卷积的几何意义'})
  const ref={sourceMessageId:source.messageId,sourceBlockId:source.messageId+'-block0',quotedMarkdown:'讨论卷积的几何意义',quotedLatex:''}
  const quote=()=>host.evaluate(async ref=>{await classroom.call('quote',ref);return page.answer},ref)
  const first=await quote()
  await host.click('#add')
  await host.waitForFunction(()=>indices.length===2)
  await require('./visit')(guest,host)
  await guest.waitForFunction(()=>indices.length===2)
  const last=(await agent('board')).pageId
  await host.waitForFunction(id=>page.id===id,last)
  await agent('draw',{pageId:last,key:'line',shapes:[{type:'line',from:[130,180],to:[320,350]}]})
  await host.waitForFunction(()=>page.items.length>0)
  await host.evaluate(ref=>classroom.call('anchor',{op:'pair',a:{kind:'message',...ref},b:{kind:'ink',points:[[100,100],[360,120],[360,430],[100,430]],pageId:page.id}}),ref)
  const sub=await host.evaluate(async()=>{
   const {preview}=await classroom.call('preview',{answers:[page.answer]})
   const {ids}=await classroom.call('submit',{rows:[{agent:'研习搭档',answer:page.answer,comment:'看手稿',hashes:preview[0].pages.map(p=>p.hash)}]})
   return ids[0]
  })
  await host.click('#status');await host.click('#agents')
  await host.waitForSelector('.copyInbox')
  await host.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.copied=t}}}))
  await host.click('.copyInbox')
  assert.match(await host.evaluate(()=>window.copied),/main.*研习搭档.*reply/)
  await host.click('#closeConnections')
  host.once('dialog',d=>d.accept('几何推导'))
  await host.click('.recordRename')
  await host.waitForFunction(()=>el('refNumber').textContent==='几何推导')
  assert((await host.textContent('.recordMeta')).includes('2 页'))
  await host.screenshot({path:'screenshots/manuscript-library.png'})
  host.once('dialog',d=>d.dismiss());await host.click('.manuscript .recordRemove')
  assert.equal(await host.evaluate(()=>page.answer),first)
  host.once('dialog',d=>d.accept());await host.click('.manuscript .recordRemove')
  await guest.waitForFunction(id=>page.id===id&&classroom.workspace().pairs.length===0,free)
  assert.equal(await guest.locator('.backlink').count(),0)
  await assert.rejects(host.evaluate(answer=>classroom.call('open',{answer}),first),/回收站/)
  await assert.rejects(host.evaluate(id=>classroom.call('preview',{answers:[id]}),first),/回收站/)
  assert.equal((await agent('peek',{id:sub})).pages.length,2)
  await agent('reply',{id:sub,key:'review',text:'手稿反馈'})
  await host.click('#recordTrash')
  await host.waitForSelector('.manuscript .feedback')
  await host.click('.recordRestore')
  await guest.waitForFunction(()=>classroom.workspace().pairs.length===1)
  await host.click('#recordTrash')
  await host.click('.manuscript .quoteAll')
  await host.waitForFunction(id=>page.id===id,last)
  await require('./visit')(guest,host)
  await guest.waitForFunction(id=>page.id===id&&page.items.length>0&&indices.length===2,last)
  await quote()
  await host.fill('#search','几何推导')
  assert.equal(await host.locator('.manuscript').count(),1)
  await host.click('#manageRecords');await host.check('#selectRecords')
  await host.click('#favoriteRecords')
  await host.waitForSelector('.star[aria-pressed=true]')
  await host.fill('#search','')
  assert.equal(await host.locator('.manuscript').count(),2)
  await host.click('#manageRecords');await host.check('#selectRecords')
  await host.screenshot({path:'screenshots/manuscript-batch.png'})
  host.once('dialog',d=>d.accept());await host.click('#moveRecords')
  await host.waitForFunction(()=>!page.answer&&classroom.workspace().answers.every(a=>a.deletedAt))
  const archive=await host.evaluate(async()=>{const {archive}=await classroom.call('export');return [archive.pages.length,archive.manuscriptTrash.length]})
  assert.deepEqual(archive,[1,3])

  // A host must grant each connection access before a guest can invoke the CLI.
  const ask=()=>guest.evaluate(()=>classroom.call('directQuestion',{pageId:page.id,q:'测试读图'}))
  await assert.rejects(ask(),/允许提问/)
  await assert.rejects(guest.evaluate(()=>classroom.call('device',{op:'quickAccess',allow:true})),/只有电脑/)
  await host.click('#status');await host.click('#devices')
  await host.waitForSelector('.quickAccess')
  await host.screenshot({path:'screenshots/device-grant.png'})
  const grant=async()=>{
   host.once('dialog',d=>d.accept())
   await host.click('.quickAccess')
   await guest.waitForFunction(()=>!!el('recipientMode').querySelector('[value=quick]'))
  }
  await grant()
  if(!await guest.isVisible('#lectures'))await guest.tap('#sidebarToggle')
  await guest.tap('#lectures');await guest.tap('#askNow')
  assert.equal(await guest.inputValue('#recipientMode'),'quick')
  await guest.fill('#chatInput','测试读图')
  await guest.tap('#attachPage')
  guest.once('dialog',d=>d.dismiss())
  await guest.tap('#send')
  assert.equal(await guest.inputValue('#chatInput'),'测试读图')
  assert.equal(await guest.getAttribute('#attachPage','aria-pressed'),'true')
  assert.equal(await host.evaluate(()=>page.chat.length),0)
  guest.once('dialog',d=>d.accept())
  await guest.tap('#send')
  await host.waitForFunction(()=>page.chat.at(-1)?.text==='模拟回复已收到本页图像'&&!busy)
  await guest.waitForSelector('#stream .lesson .followUp')
  await guest.tap('#stream .lesson:has-text("模拟回复已收到本页图像") .followUp')
  assert(await guest.isVisible('#replyContext'))
  await guest.fill('#chatInput','追问测试读图')
  assert.equal(await guest.getAttribute('#attachPage','aria-pressed'),'false')
  guest.once('dialog',d=>{assert(!d.message().includes('当前页图片')&&!d.message().includes('本页最近'));return d.accept()})
  await guest.tap('#send')
  await host.waitForFunction(()=>classroom.workspace().boardMessages.some(m=>m.text==='模拟文字回复'&&!m.pageId)&&!busy)
  assert.equal(await host.evaluate(()=>page.chat.length),2)
  assert(await guest.isVisible('#stream .lesson .parentText'))
  assert.equal((await agent('inbox')).submissions.length,0)
  await host.click('.quickAccess[aria-pressed=true]')
  await guest.waitForFunction(()=>el('recipientMode').value==='note')
  await assert.rejects(ask(),/允许提问/)
  await grant()
  await guest.reload();await guest.waitForFunction(()=>ready)
  await assert.rejects(ask(),/允许提问/)
  await guest.close()
  await host.goto('about:blank')
  server.kill();await once(server,'exit');server=await start()
  await host.goto(base+'/?panel=manuscripts');await host.waitForFunction(()=>ready)
  await host.click('#recordTrash')
  assert.equal(await host.locator('.manuscript').count(),2)
  await host.click('#manageRecords');await host.check('#selectRecords');await host.click('#moveRecords')
  await host.waitForFunction(()=>classroom.workspace().answers.every(a=>!a.deletedAt))
  await host.click('#recordTrash')
  await host.locator('.manuscript:has-text("几何推导") .quoteAll').click()
  await host.waitForFunction(id=>page.id===id&&page.items.length>0&&indices.length===2&&classroom.workspace().pairs.length===1,last)
  assert.equal(await host.locator('.manuscript .feedback').count(),1)
  assert.deepEqual(errors,[])
  console.log('MANUSCRIPTS & DIRECT QUESTION PASS',port)
 }finally{
  await browser?.close()
  if(server.exitCode==null){server.kill();await once(server,'exit')}
  fs.rmSync(dir,{recursive:true,force:true})
 }
}
