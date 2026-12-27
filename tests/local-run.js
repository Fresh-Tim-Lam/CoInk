const fs=require('fs'),path=require('path'),http=require('http'),os=require('os')
const {spawn}=require('child_process')
const assert=require('assert/strict'),{resumeArgs}=require('../src/agent/codex')
const requests=[]
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-local-'))
const server=http.createServer(async(req,res)=>{
 let chunks=[];for await(const chunk of req)chunks.push(chunk)
 if(!req.url.endsWith('/responses')){res.writeHead(404);res.end();return}
 const body=JSON.parse(Buffer.concat(chunks))
 requests.push(body)
 res.writeHead(200,{'content-type':'text/event-stream'})
 const evt=(type,data)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n')
 const item={id:'msg_local',type:'message',role:'assistant',phase:'final_answer',content:[{type:'output_text',text:'CoInk local test OK'}]}
 evt('response.created',{response:{id:'resp_local'}})
 evt('response.output_item.done',{output_index:0,item})
 evt('response.completed',{response:{id:'resp_local',status:'completed',output:[item]}})
 res.end()
})
server.listen(0,'127.0.0.1',async()=>{
 const address='http://127.0.0.1:'+server.address().port+'/v1'
 const cfg=['-c','model_provider="coink_local"','-c','model_providers.coink_local.name="CoInk Test"','-c','model_providers.coink_local.base_url="'+address+'"','-c','model_providers.coink_local.wire_api="responses"','-m','gpt-5.4']
 function run(args,question){
  return new Promise(resolve=>{
   const env=Object.fromEntries(['Path','SystemRoot','TEMP','TMP','LOCALAPPDATA','USERPROFILE','APPDATA','PATHEXT'].map(k=>[k,process.env[k]]))
   const child=spawn('codex',['exec',...cfg,...args],{windowsHide:true,cwd:dir,env:{...env,CODEX_HOME:dir},timeout:20000})
   let err='',out=''
   child.stdout.on('data',d=>out+=d)
   child.stderr.on('data',d=>err+=d)
   child.on('error',e=>console.log(e.message))
   child.stdin.on('error',()=>{});child.stdin.end(question)
   child.on('close',code=>{
    if(code!==0)console.error(err.slice(-500))
    resolve(out.match(/"thread_id"\s*:\s*"([0-9a-f-]+)"/)?.[1])
   })
  })
 }
 try{
  const id=await run(['--json','--ignore-user-config','--skip-git-repo-check','-'],'CoInk integration example')
  assert(id,'Could not create the synthetic Codex test thread')
  if(id){
   const img=path.join(dir,'fake.png'),out=path.join(dir,'answer.md')
   fs.writeFileSync(img,require('@napi-rs/canvas').createCanvas(120,120).toBuffer('image/png'))
   const thread=await run(resumeArgs(id,[img],out).slice(1),'Second synthetic example')
   assert.equal(id,thread)
   assert.equal(fs.readFileSync(out,'utf8').trim(),'CoInk local test OK')
   const history=JSON.stringify(requests.at(-1).input)
   for(const item of ['CoInk integration example','input_image','Second synthetic example'])assert(history.includes(item))
   console.log('LOCAL CODEX CLI RESUME PASS')
  }
 }finally{server.close();fs.rmSync(dir,{force:true,recursive:true,maxRetries:2})}
})
