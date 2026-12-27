// Isolated local Codex CLI + actual App Server. No account or real chat required.
const fs=require('fs'),os=require('os'),path=require('path'),http=require('http')
const {spawn,execFile}=require('child_process'),{once}=require('events')
const {createInterface}=require('readline'),assert=require('assert/strict')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const root=fs.mkdtempSync(path.join(os.tmpdir(),'coink-queue-'))
const env={...Object.fromEntries(['Path','SystemRoot','TEMP','TMP','LOCALAPPDATA','USERPROFILE','APPDATA','PATHEXT'].map(k=>[k,process.env[k]])),CODEX_HOME:root}
const opts={cwd:root,env,windowsHide:true}
const received=[]
const server=http.createServer(async(req,res)=>{
 const chunks=[]
 for await(const chunk of req)chunks.push(chunk)
 if(!req.url.endsWith('/responses')){res.writeHead(404);res.end();return}
 const body=JSON.parse(Buffer.concat(chunks))
 const n=received.push(JSON.stringify(body.input))
 res.writeHead(200,{'content-type':'text/event-stream'})
 const evt=(type,data)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n')
 const item={id:'msg_'+n,type:'message',role:'assistant',phase:'final_answer',content:[{type:'output_text',text:'Local answer '+n}]}
 evt('response.created',{response:{id:'resp_'+n}})
 evt('response.output_item.done',{output_index:0,item})
 evt('response.completed',{response:{id:'resp_'+n,status:'completed',output:[item]}})
 res.end()
})
async function start(){
 const child=spawn('codex',['app-server','--stdio'],opts)
 const wait=new Map(),turns=[]
 let id=0
 const send=obj=>child.stdin.write(JSON.stringify(obj)+'\n')
 const rpc=(method,params)=>new Promise((resolve,reject)=>{
  const seq=++id,timeout=setTimeout(()=>reject(Error('timeout '+method)),10000)
  wait.set(seq,msg=>{clearTimeout(timeout);msg.error?reject(Error(msg.error.message)):resolve(msg.result)})
  send({method,params,id:seq})
 })
 child.stderr.on('data',buf=>{if(buf.toString().includes('ERROR'))console.log(buf.toString().slice(-240))})
 createInterface({input:child.stdout}).on('line',line=>{
  const msg=JSON.parse(line)
  if(msg.id){wait.get(msg.id)?.(msg);wait.delete(msg.id)}
  if(msg.method==='turn/completed')turns.push(msg.params)
  if(msg.method==='error')console.log(msg.params?.error?.message)
 })
 try{
  await rpc('initialize',{clientInfo:{name:'coink_probe',version:'1.0'}})
  send({method:'initialized'})
  return {rpc,turns,close:async()=>{if(child.exitCode===null&&!child.killed){child.kill();await once(child,'exit')}}}
 }catch(e){child.kill();throw e}
}
async function queue(id,text,...flags){
 const result=await new Promise(resolve=>execFile('codex',['queue','--thread',id,'--message',text,...flags],{...opts,timeout:12000},
   (err,out,warn)=>resolve({code:err?.code||0,out:out.trim().slice(-280),warn:warn.trim().slice(-400)})))
 console.log(text,result)
 return result
}
async function until(test,ms=8000){
 const end=Date.now()+ms
 while(!test()&&Date.now()<end)await delay(100)
 return test()
}
;(async()=>{
 let app
 try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  fs.writeFileSync(path.join(root,'config.toml'),[
   'model="gpt-5.4"','model_provider="coink_local"','approval_policy="never"','sandbox_mode="read-only"',
   '[model_providers.coink_local]','name="CoInk Test"','wire_api="responses"',
   'base_url="http://127.0.0.1:'+server.address().port+'/v1"'
  ].join('\n'))
  app=await start()
  const {thread}=await app.rpc('thread/start',{cwd:root})
  assert.equal(thread.modelProvider,'coink_local')
  const threadId=thread.id
  await app.rpc('turn/start',{threadId,input:[{type:'text',text:'CoInk synthetic first turn'}]})
  assert(await until(()=>app.turns.length===1)&&received.length===1,'local turn failed')
  const mark=Date.now()
  const id=require('crypto').randomUUID()
  const {notify,notification,isPending}=require('../src/agent/queue')
  const prev=process.env.CODEX_HOME
  process.env.CODEX_HOME=root
  try{assert(await notify({thread:threadId,id}),'missing CLI queue receipt')}
  finally{if(prev===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=prev}
  const woke=await until(()=>app.turns.length>1,25000)
  console.log({woke,ms:Date.now()-mark,turns:app.turns.length,requests:received.length})
  assert(woke&&received.length===2&&received[1].includes(JSON.stringify(notification(id)).slice(1,-1)))
  assert(received[1].includes('CoInk synthetic first turn'))
  assert.equal(app.turns.at(-1).threadId,threadId)
  const list=await app.rpc('thread/turns/list',{threadId,limit:4,sortDirection:'desc'})
  assert.equal(list.data.length,2)
  assert.equal(list.data[0].status,'completed')
  assert(JSON.stringify(list.data[0].items).includes('Local answer 2'))
  await app.close()
  const deferred=await queue(threadId,'Queued after unload','--resume')
  assert.equal(deferred.code,0)
  assert.match(deferred.warn,/could not resume/i)
  const receipt=deferred.out.match(/Queued message ([a-f0-9-]+)/i)[1]
  process.env.CODEX_HOME=root
  assert.equal(await isPending(threadId,receipt),true)
  assert.equal(await isPending(threadId,id),false)
  await delay(1000)
  assert.equal(received.length,2)
  app=await start()
  const resumed=await app.rpc('thread/resume',{threadId,excludeTurns:true})
  assert.equal(resumed.thread.id,threadId)
  assert(await until(()=>app.turns.length>0,25000))
  assert.equal(received.length,3)
  assert(received.at(-1).includes('Queued after unload'))
  assert.equal(await isPending(threadId,receipt),false)
  console.log('LOCAL QUEUE PASS, dormant message delivered after load')
 }finally{
  await app?.close();server.close()
  fs.rmSync(root,{recursive:true,force:true,maxRetries:4})
 }
})()
