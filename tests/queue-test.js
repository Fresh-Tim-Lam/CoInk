const assert=require('assert/strict'),{chromium}=require('playwright-core')
const {spawn}=require('child_process'),{once}=require('events')
const fs=require('fs'),path=require('path'),os=require('os')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-native-queue-'))
const port=20000+Math.floor(Math.random()*33000),url='http://127.0.0.1:'+port
const agent='信号老师',other='电路搭档',first='aa001100-2222-4444-5555-000000000000',second=first.slice(0,-1)+'1'
const log=path.join(dir,'queue.jsonl')
const notifications=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').map(line=>JSON.parse(line)):[]
async function start(...extra){
 const server=spawn(process.execPath,['--require','./tests/fake-codex.js','server.js',...extra],{env:{...process.env,COINK_DATA_DIR:dir,COINK_PORT:port}})
 server.stderr.pipe(process.stderr)
 await once(server.stdout,'data')
 return server
}
async function stop(server){
 if(server?.exitCode===null&&!server.killed){server.kill();await once(server,'exit')}
}
async function api(action,fields){
 const res=await fetch(url+'/bridge',{method:'POST',headers:{'X-CoInk':'agent'},body:JSON.stringify({action,agent,...fields})})
 const data=await res.json()
 if(!res.ok)throw Error(data.error)
 return data
}
;(async()=>{
 let server=await start(),browser
 try{
  await api('push',{text:'一个信号的频谱',key:'lesson'})
  await api('join',{agent:other})
  browser=await chromium.launch({channel:'msedge'})
  const pc=await browser.newPage({viewport:{width:936,height:901}})
  const tab=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820}})
  const errors=[]
  for(const p of [pc,tab]){p.setDefaultTimeout(9000);p.on('pageerror',e=>{errors.push(e);console.error(e)})}
  const config=fields=>pc.evaluate(fields=>classroom.call('wake',fields),fields)
  const submit=(text,name=agent,token)=>tab.evaluate(({text,name,token})=>classroom.call('request',{text,agent:name,pageId:page.id},token),{text,name,token})
  const done=(id,status='replied')=>pc.waitForFunction(([id,status])=>classroom.workspace().submissions.find(s=>s.submissionId===id)?.status===status,[id,status])
  const run=async(thread,action,id,...args)=>{
   const {stdout}=await require('util').promisify(require('child_process').execFile)(
    process.execPath,['agent.js',action,'--queued','--id',id,'--coink-port',String(port),...args],
    {env:{...process.env,CODEX_THREAD_ID:thread},timeout:12000}
   )
   return JSON.parse(stdout)
  }
  await pc.goto(url+'/?panel=agents')
  await pc.locator('.participant').filter({hasText:agent}).locator('.manageWake').click()
  await pc.click('.threadChoice:has-text("频谱变换")')
  await pc.selectOption('#wakeMethod','queue')
  assert.match(await pc.innerText('#wakeHelp'),/原会话/)
  assert(!await pc.isChecked('#wakeOpenDesktop'))
  await pc.screenshot({path:'screenshots/native-queue.png'})
  await pc.click('#wakeBind')
  await pc.waitForSelector('.wakeBadge:has-text("原生排队")')
  await pc.click('#closeConnections')
  const [{link}]=await (await fetch(url+'/pair')).json()
  await tab.goto(link)
  await tab.waitForFunction(()=>ready&&!host)
  await tab.selectOption('#agentFilter','to:'+agent)
  await tab.waitForSelector('#hint:has-text("原生排队")')
  await assert.rejects(tab.evaluate(({agent,thread})=>classroom.call('wake',{op:'bind',agent,thread,paired:true,delivery:'resume'}),{agent,thread:first}),/电脑端/)
  await assert.rejects(config({op:'bind',agent:other,thread:second,paired:true,delivery:'invalid'}),/投递方式/)
  await config({op:'bind',agent:other,thread:second,paired:false,delivery:'queue'})
  const noAccess=await submit('普通收件箱',other)
  const card=id=>'[data-submission="'+id+'"]'
  const note=(id,text)=>tab.waitForSelector(card(id)+' .delivery:has-text("'+text+'")',{timeout:13000})
  const secret='an unrelated tablet note, never in the command'
  const id=(await submit(secret,agent,'1234567890123')).submissionId
  await note(id,'已排入 Codex')
  assert.equal((await submit(secret,agent,'1234567890123')).submissionId,id)
  assert.equal(notifications().length,1)
  const [command]=notifications()
  assert.deepEqual(command.slice(0,4),['queue','--thread',first,'--message'])
  assert(!command[4].includes(secret)&&!command.includes('--resume'))
  for(const token of [id,'take --queued','reply --queued','--coink-port '+port])assert(command[4].includes(token))
  const turns=[{status:'completed',items:[{type:'userMessage',content:[{type:'text',text:command[4]}]},{type:'agentMessage',phase:'final_answer',text:'已完成'}]}]
  assert.deepEqual(require('../src/agent/thread').visibleTurns(turns,first),[])
  await pc.waitForSelector(card(id)+' .openQueuedThread')
  assert.equal(await tab.locator('.openQueuedThread').count(),0)
  assert.equal((await api('peek',{id})).status,'pending')
  assert.equal((await api('peek',{id})).receivedAt,undefined)
  assert(!(await tab.content()).includes(first))
  await assert.rejects(run(second,'take',id),/失效|不匹配/)
  await assert.rejects(run(second,'take',noAccess.submissionId),/失效|不匹配/)
  await assert.rejects(run(first,'reply',id,'--text','未经领取'),/其他方式/)
  await pc.goto('about:blank')
  await tab.goto('about:blank')
  await stop(server)
  server=await start()
  await pc.goto(url)
  await pc.waitForFunction(()=>ready)
  await tab.goto((await (await fetch(url+'/pair')).json())[0].link)
  await tab.waitForFunction(()=>ready&&!host)
  await note(id,'已排入 Codex')
  const next=(await submit('下一份')).submissionId
  await note(next,'等待原会话')
  assert.equal(notifications().length,1)
  const take=await run(first,'take',id)
  assert.equal(take.status,'received')
  await assert.rejects(config({op:'bind',agent,thread:first,paired:true,delivery:'resume'}),/领取/)
  assert.equal(take.userComment,secret)
  assert(fs.existsSync(take.pages[0].path))
  assert.equal((await run(first,'take',id)).empty,true)
  await assert.rejects(run(second,'reply',id,'--text','错发'),/失效/)
  await run(first,'reply',id,'--text','已检查图片')
  assert((await run(first,'reply',id,'--text','已检查图片')).duplicate)
  await done(id)
  await note(next,'已排入 Codex')
  assert.equal(notifications().length,2)
  await api('resolve',{id:next})
  assert.equal((await run(first,'take',next)).empty,true)
  fs.writeFileSync(path.join(dir,'ambiguous'),'')
  const uncertain=(await submit('模拟不确定结果')).submissionId
  await note(uncertain,'排队未确认')
  assert.equal(notifications().length,3)
  await api('resolve',{id:uncertain})
  await config({op:'bind',agent,thread:first,paired:true,delivery:'listen'})
  const manual=(await submit('等待原会话监听')).submissionId
  await note(manual,'等待原会话')
  assert.equal((await api('standby',{thread:first,bound:true})).submissionId,manual)
  assert.equal(notifications().length,3)
  assert(!fs.existsSync(path.join(dir,'calls.jsonl')),'queue cannot fall back to exec resume')
  await api('resolve',{id:manual})
  assert(!fs.existsSync(path.join(dir,'desktop.log')))
  fs.unlinkSync(path.join(dir,'ambiguous'))
  await pc.click('#status')
  await pc.click('#agents')
  await pc.locator('.participant').filter({hasText:agent}).locator('.manageWake').click()
  await pc.waitForSelector('.threadChoice[aria-pressed=true]')
  assert(await pc.isHidden('#openDesktopOption'))
  await pc.selectOption('#wakeMethod','queue')
  await pc.check('#wakeOpenDesktop')
  await pc.click('#wakeBind')
  await pc.waitForSelector('.wakeBadge:has-text("超时打开原会话")')
  await pc.click('#closeConnections')
  const canceled=(await submit('先取走，不应打开')).submissionId
  await note(canceled,'已排入 Codex')
  await api('resolve',{id:canceled})
  const sleeping=(await submit('等待打开原会话')).submissionId
  await tab.waitForSelector(card(sleeping)+' .wakeWait:has-text("已请求电脑打开")',{timeout:32000})
  assert.equal(fs.readFileSync(path.join(dir,'desktop.log'),'utf8').trim().split('\n').length,1)
  assert.equal(notifications().length,5)
  assert.equal((await api('peek',{id:sleeping})).status,'pending')
  await api('resolve',{id:sleeping})
  await config({op:'bind',agent,thread:first,paired:true,delivery:'resume'})
  const parked=(await submit('一直占用')).submissionId
  await note(parked,'等待原会话')
  const old=(await submit('勿重发')).submissionId
  await note(old,'等待原会话')
  const transfer={op:'bind',agent,thread:first,paired:true,delivery:'queue',transferId:parked}
  await assert.rejects(config({...transfer,transferId:old}),/状态已变化/)
  await assert.rejects(tab.evaluate(o=>classroom.call('wake',o),transfer),/电脑端/)
  await pc.goto('about:blank')
  await tab.goto('about:blank')
  await stop(server)
  server=await start('--hold-pending')
  await pc.goto(url)
  await pc.waitForSelector(card(parked)+' .delivery:has-text("已保留")')
  await stop(server)
  server=await start()
  for(const id of [old,parked]){
   const s=await api('peek',{id})
   assert.equal(s.status,'pending')
   assert.equal(s.wake.stage,'held')
  }
  assert.equal((await api('standby',{thread:first,bound:true})).empty,true)
  assert.equal(fs.readFileSync(path.join(dir,'calls.jsonl'),'utf8').trim().split('\n').length,1)
  await pc.goto(url+'/?panel=agents')
  await pc.locator('.participant').filter({hasText:agent}).locator('.manageWake').click()
  await pc.waitForSelector('.threadChoice[aria-pressed=true]')
  await pc.selectOption('#wakeMethod','queue')
  assert(await pc.isVisible('#transferOption'))
  assert(!await pc.isChecked('#wakeTransfer'))
  await pc.check('#wakeTransfer')
  await pc.click('#wakeBind')
  await pc.waitForSelector('.wakeBadge:has-text("原生排队")')
  await pc.click('#closeConnections')
  await pc.waitForSelector(card(parked)+' .delivery:has-text("已排入 Codex")')
  await assert.rejects(config(transfer),/状态已变化/)
  assert.equal((await api('peek',{id:old})).wake.stage,'held')
  assert.equal(notifications().length,6)
  assert(notifications().at(-1)[4].includes(parked))
  assert.equal((await run(first,'take',parked)).userComment,'一直占用')
  await run(first,'reply',parked,'--text','收到原稿')
  await done(parked)
  assert.equal((await api('peek',{id:old})).wake.stage,'held')
  assert.deepEqual(errors,[])
  console.log('NATIVE QUEUE PASS',port)
 }finally{
  await browser?.close()
  await stop(server)
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
})()
