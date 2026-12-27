const {spawn}=require('child_process')
const {createInterface}=require('readline')
const fs=require('fs'),path=require('path'),os=require('os')
const isThread=id=>typeof id==='string'&&/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)

// Metadata stays on the PC. Never forward previews, turn bodies or tool events.
async function withServer(fn,{experimentalApi=false}={}){
 const child=spawn('codex',['app-server','--stdio'],{windowsHide:true,stdio:['pipe','pipe','ignore']})
 const requests=new Map()
 let n=0
 const send=obj=>child.stdin.write(JSON.stringify(obj)+'\n')
 const rpc=(method,params)=>new Promise((resolve,reject)=>{
  const id=++n
  const timer=setTimeout(()=>{requests.delete(id);reject(Error('Codex 未响应，请稍后重试'))},7000)
  requests.set(id,m=>{
   clearTimeout(timer)
   if(m.error)reject(Error('无法读取本机 Codex 会话，请检查登录或 CLI 版本'))
   else resolve(m.result)
  })
  send({method,params,id})
 })
 createInterface({input:child.stdout}).on('line',line=>{
  try{const m=JSON.parse(line);requests.get(m.id)?.(m);requests.delete(m.id)}catch{}
 })
 child.stdin.on('error',()=>{})
 function closed(){for(const cb of requests.values())cb({error:true});requests.clear()}
 child.on('error',closed);child.on('close',closed)
 try{
  await rpc('initialize',{clientInfo:{name:'coink',version:'1.0'},...experimentalApi&&{capabilities:{experimentalApi:true}}})
  send({method:'initialized'})
  return await fn(rpc)
 }finally{child.kill()}
}
const busyWriter=()=>Object.assign(Error('原会话正由桌面端使用'),{kind:'writer_busy'})
async function threads({thread,query='',cursor}={},checkIdle=false){
 if(thread!==undefined&&!isThread(thread))throw Error('请选择有效的 Codex 会话')
 if(typeof query!=='string'||query.length>120||cursor!=null&&(typeof cursor!=='string'||cursor.length>2048))throw Error('请缩短搜索内容')
 return withServer(async rpc=>{
  // An explicit thread link can be readable even if it is absent from the
  // current account's recent list. Look up only the provided ID, without turns.
  const {data,nextCursor}=thread
   ?{data:[(await rpc('thread/read',{threadId:thread,includeTurns:false})).thread]}
   :await rpc('thread/list',{currentAccountOnly:true,useStateDbOnly:true,sortKey:'updated_at',
     limit:25,cursor,searchTerm:query.trim()||undefined})
  const list=data.filter(t=>t&&isThread(t.id)&&!t.parentThreadId&&!t.ephemeral&&t.path&&(!thread||t.id===thread))
  if(thread&&!list.length)throw Error('未找到此会话，请检查当前账号或重新绑定')
  if(checkIdle&&thread){
   const turns=await rpc('thread/turns/list',{threadId:thread,limit:1,sortDirection:'desc',itemsView:'notLoaded'})
   if(list[0].status?.type==='active'||turns.data[0]?.status==='inProgress')throw busyWriter()
  }
  return {threads:list.map(t=>({id:t.id,title:(t.name||'未命名会话').slice(0,100),project:path.basename(t.cwd||''),updated:t.updatedAt*1000})),nextCursor}
 })
}

// Resume rejects the fresh-prompt flags --no-subagents and --no-read-memories.
function resumeArgs(thread,images,out){
 return ['exec','--disable','shell_tool','--disable','plugins','--ignore-user-config',
  '--disable','memories','--disable','multi_agent','--disable','goals','--disable','view_image','--disable','image_generation',
  '--sandbox','read-only','--web-search','disabled','resume','--skip-git-repo-check',
  '--json','-o',out,...images.map(img=>'--image='+img),thread,'-']
}

// The thread ID is resolved by the host, never taken from a submission.
// Use a separate working directory and consume only the final response.
async function resume({thread,images,prompt,signal,onStart}){
 await threads({thread},true)
 signal?.throwIfAborted()
 const work=fs.mkdtempSync(path.join(os.tmpdir(),'coink-wake-'))
 const out=path.join(work,'reply.md')
 const args=resumeArgs(thread,images,out)
 try{
  await new Promise((resolve,reject)=>{
   const child=spawn('codex',args,{cwd:work,windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:240000,signal})
   let matched=false,mismatch=false,diagnostic='',started=false
   // Never relay CLI diagnostics. Only a definitive refusal before the turn
   // starts is eligible for an unattended retry.
   child.stderr.setEncoding('utf8')
   child.stderr.on('data',chunk=>{diagnostic=(diagnostic+chunk).slice(-4096)})
   child.stdin.on('error',()=>{})
   child.on('error',()=>reject(Error('无法启动 Codex，请检查安装和登录')))
   createInterface({input:child.stdout}).on('line',line=>{
    let event
    try{event=JSON.parse(line)}catch{return}
    if(event.type==='turn.started'||event.type==='turn.completed')started=true
    if(event.type==='thread.started'){
     if(event.thread_id===thread){
      if(!matched)onStart?.()
      matched=true
     }
     else{mismatch=true;child.kill()}
    }
   })
   child.on('close',code=>{
    if(code===1&&!matched&&!mismatch&&!started&&!signal?.aborted&&
       diagnostic.includes('thread '+thread+' already has an active writer'))return reject(busyWriter())
    if(mismatch||!matched||code!==0)reject(Error('续接未确认，请先核对原会话再重试'))
    else resolve()
   })
   child.stdin.end(prompt)
  })
  const text=fs.existsSync(out)&&fs.readFileSync(out,'utf8').trim()
  if(!text||text.length>250000)throw Error('未收到有效回复，请核对原会话')
  return text
 }finally{
  try{fs.unlinkSync(out)}catch{}
  try{fs.rmdirSync(work)}catch{}
 }
}
module.exports={threads,resume,withServer,isThread,resumeArgs}
