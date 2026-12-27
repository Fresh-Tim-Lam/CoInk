const assert=require('assert/strict'),{chromium}=require('playwright-core')
const {spawn}=require('child_process'),{once}=require('events')
const fs=require('fs'),path=require('path'),os=require('os')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-standby-'))
const port=20000+Math.floor(Math.random()*33000),url='http://127.0.0.1:'+port
const agent='信号老师',other='电路搭档',first='aa001100-2222-4444-5555-000000000000',second=first.slice(0,-1)+'1'
const calls=()=>fs.readFileSync(path.join(dir,'calls.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line))
async function start(){
 const server=spawn(process.execPath,['--require','./tests/fake-codex.js','server.js'],{env:{...process.env,COINK_DATA_DIR:dir,COINK_PORT:port}})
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
  const run=async (thread,...args)=>{
   const {stdout}=await require('util').promisify(require('child_process').execFile)(
    process.execPath,['agent.js',...args,'--session','main','--agent',agent,'--bound'],
    {env:{...process.env,CODEX_THREAD_ID:thread,COINK_PORT:port},timeout:15000}
   )
   return JSON.parse(stdout)
  }
  await pc.goto(url+'/?panel=chat')
  await pc.waitForFunction(()=>ready)
  await config({op:'bind',thread:first,agent,paired:true})
  const [{link}]=await (await fetch(url+'/pair')).json()
  await tab.goto(link)
  await tab.waitForFunction(()=>ready&&!host)
  await tab.selectOption('#agentFilter','to:'+agent)
  const id=(await submit('一直占用')).submissionId
  await tab.waitForSelector('.wakeWait:has-text("桌面")')
  await pc.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>window.copied=text}}))
  await pc.click('.setupListener')
  await pc.selectOption('#listenerTimeout','28800')
  assert((await pc.inputValue('#listenerPrompt')).includes('--timeout 28800'))
  await pc.selectOption('#listenerTimeout','1800')
  await pc.click('#copyListenerPrompt')
  await pc.waitForFunction(()=>!!window.copied)
  const prompt=await pc.evaluate(()=>window.copied)
  for(const arg of ['standby','--bound','take','reply','--to','main',agent,String(port),'agent.js'])assert(prompt.includes(arg),arg)
  assert.equal(await pc.getAttribute('#listenerThread','href'),'codex://threads/'+first)
  assert.equal(await tab.locator('.setupListener').count(),0)
  assert(!(await tab.content()).includes(first))
  await pc.screenshot({path:'screenshots/standby.png'})
  await assert.rejects(run(second,'standby','--timeout','0'),/原 Codex/)
  const notice=await run(first,'standby','--timeout','1')
  assert.equal(notice.submissionId,id)
  assert.equal(notice.pages,undefined)
  assert.equal((await api('peek',{id})).status,'pending','detached notification is not a receipt')
  await pc.waitForSelector('#listenerState:has-text("待领取")')
  await tab.waitForSelector('.wakeWait:has-text("已通知")')
  await assert.rejects(run(second,'take','--id',id),/原 Codex/)
  const pair=await Promise.all([run(first,'take','--id',id),run(first,'take','--id',id)])
  assert.equal(pair.filter(x=>x.empty).length,1)
  const taken=pair.find(x=>x.status==='received')
  assert.equal(taken.submissionId,id)
  assert(fs.existsSync(taken.pages[0].path))
  await pc.waitForSelector('#listenerState:has-text("已领取")')
  await run(first,'reply','--to',id,'--text','已查看原图')
  await done(id)
  await pc.click('#closeListener')
  await pc.goto(url+'/?panel=listen&agent='+encodeURIComponent(agent))
  await pc.waitForSelector('#listenerDialog[open]')
  const wait=run(first,'standby','--timeout','8')
  await pc.waitForSelector('#listenerState:has-text("正在监听")')
  await tab.waitForSelector('#hint:has-text("监听中")')
  const next=await submit('原会话在线')
  const third=await submit('按顺序领取')
  assert.equal((await wait).submissionId,next.submissionId)
  assert.equal((await run(first,'take','--id',third.submissionId)).empty,true)
  await run(first,'take','--id',next.submissionId)
  assert.equal((await run(first,'standby','--timeout','0')).empty,true)
  await run(first,'reply','--to',next.submissionId,'--text','收到第二条')
  assert.equal((await run(first,'standby','--timeout','0')).submissionId,third.submissionId)
  await run(first,'take','--id',third.submissionId)
  await run(first,'reply','--to',third.submissionId,'--text','收到第三条')
  await done(third.submissionId)
  assert.equal(calls().length,1,'no duplicate external resume while listening')
  // A host that fails to continue after a monitor completes leaves the request
  // pending. After the grace interval, automatic delivery must be restored.
  const abandoned=run(first,'standby','--timeout','8')
  await pc.waitForSelector('#listenerState:has-text("正在监听")')
  const lost=await submit('等待工具未返回')
  assert.equal((await abandoned).submissionId,lost.submissionId)
  assert.equal((await api('peek',{id:lost.submissionId})).status,'pending')
  await pc.waitForFunction(id=>classroom.workspace().submissions.find(s=>s.submissionId===id)?.status==='replied',lost.submissionId,{timeout:55000})
  assert.equal(calls().length,2)
  assert.equal((await run(first,'take','--id',lost.submissionId)).empty,true)
  await pc.click('#closeListener')
  await pc.click('#status')
  await pc.click('#agents')
  await pc.locator('.participant').filter({hasText:agent}).locator('.copyListener').click()
  await pc.waitForSelector('#listenerDialog[open]')
  await pc.evaluate(agent=>classroom.call('policy',{agent,mode:'paused'}),agent)
  await assert.rejects(run(first,'standby','--timeout','0'),/暂停/)
  assert.deepEqual(errors,[])
  console.log('STANDBY PASS',port)
 }finally{
  await browser?.close()
  await stop(server)
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
})()
