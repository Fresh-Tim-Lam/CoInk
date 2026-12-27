// Preload only into the disposable server. Exercise real child-process I/O without
// launching an installed model, changing a user's thread, or spending quota.
const cp=require('child_process')
if(require.main!==module){
 const spawn=cp.spawn,execFile=cp.execFile
 cp.execFile=(cmd,args,options,cb)=>{
  if(cmd==='codex')return execFile(process.execPath,[__filename,...args],options,cb)
  if(cmd.endsWith('powershell.exe'))return execFile(process.execPath,[__filename,'desktop',...args],options,cb)
  throw Error('Unexpected program in mock test')
 }
 cp.spawn=(cmd,args,options)=>cmd==='codex'?spawn(process.execPath,[__filename,...args],options):spawn(cmd,args,options)
}else{
 const fs=require('fs'),path=require('path'),assert=require('assert/strict')
 const args=process.argv.slice(2)
 const threads=['频谱变换与时域反转','电路分析'].map((name,i)=>({
  name,id:'aa001100-2222-4444-5555-00000000000'+i,path:'fake',cwd:'Math',updatedAt:1777000000
 }))
 if(args[0]==='desktop'){
  assert(args.at(-1)==="Start-Process -FilePath 'codex://threads/"+threads[0].id+"' -ErrorAction Stop")
  fs.appendFileSync(path.join(process.env.COINK_DATA_DIR,'desktop.log'),args.at(-1)+'\n')
 }else if(args[0]==='queue'){
  const dir=process.env.COINK_DATA_DIR
  assert(args.length===5&&args[1]==='--thread'&&args[3]==='--message')
  assert(threads.some(t=>t.id===args[2]))
  fs.appendFileSync(path.join(dir,'queue.jsonl'),JSON.stringify(args)+'\n')
  if(fs.existsSync(path.join(dir,'ambiguous')))process.exit(1)
  const receipt=require('crypto').randomUUID()
  fs.writeFileSync(path.join(dir,'receipt-'+args[2]),receipt)
  console.log('Queued message '+receipt+' for thread '+args[2]+'.')
 }else if(args[0]==='app-server'){
  require('readline').createInterface({input:process.stdin}).on('line',line=>{
   const {method,id,params}=JSON.parse(line)
   if(!id)return
   const result=method==='thread/queue/list'?{data:[{id:fs.readFileSync(path.join(process.env.COINK_DATA_DIR,'receipt-'+params.threadId),'utf8')}]}
    :method==='thread/list'?{data:threads.filter(t=>(!params.includedThreadIds||params.includedThreadIds.includes(t.id))&&t.name.includes(params.searchTerm||''))}
    :method==='thread/read'?{thread:threads.find(t=>t.id===params.threadId)}
    :method==='thread/turns/list'?{data:[{status:'completed'}]}:{}
   console.log(JSON.stringify({id,result}))
  })
 }else{
  const prompt=fs.readFileSync(0,'utf8')
  const images=args.filter(a=>a.startsWith('--image=')).map(a=>a.slice(8))
  const thread=args.at(-2),out=args[args.indexOf('-o')+1]
  if(args.includes('--ephemeral')){
   assert(args.includes('read-only')&&args.includes('shell_tool'))
   const sizes=images.map(p=>{
    const png=fs.readFileSync(p)
    return [png.readUInt32BE(16),png.readUInt32BE(20)]
   })
   fs.writeFileSync(path.join(process.env.COINK_DATA_DIR,'direct.json'),JSON.stringify({sizes,prompt}))
   fs.writeFileSync(out,'收到独立提问')
   return
  }
  assert(threads.some(t=>t.id===thread))
  assert.equal(args.at(-1),'-')
  for(const f of ['exec','resume','--json','--ignore-user-config','read-only','shell_tool','multi_agent','memories'])assert(args.includes(f))
  assert(images.every(p=>fs.readFileSync(p).readUInt32BE(0)===0x89504e47))
  if(!images.length)assert(prompt.includes('纯文字提问')&&!prompt.includes('coink-draw'))
  const file=path.join(process.env.COINK_DATA_DIR,'calls.jsonl')
  const input=JSON.parse(prompt.split('\n').at(-1))
  const q=input.提问
  fs.appendFileSync(file,JSON.stringify({thread,q,count:images.length,quote:input.引用,region:input.选区})+'\n')
  if(q==='失败'&&fs.readFileSync(file,'utf8').split('失败').length===2)process.exit(1)
  const refuse=()=>{
   console.error('Error: thread/resume: thread/resume failed: thread '+thread+' already has an active writer (code -32600)')
   process.exitCode=1
  }
  if(q==='一直占用'||q==='占用一次'&&fs.readFileSync(file,'utf8').split(q).length===2)return refuse()
  console.log(JSON.stringify({type:'thread.started',thread_id:thread}))
  if(q==='已启动后报错')return refuse()
  let text='收到'+images.length+'页 · '+q
  if(q.includes('画图'))text+='\n\x60\x60\x60coink-draw\n{"page":1,"label":"时移示意","shapes":[{"type":"arrow","from":[90,100],"to":[260,200]}]}\n\x60\x60\x60'
  setTimeout(()=>{
   fs.writeFileSync(out,text)
   console.log(JSON.stringify({type:'turn.completed'}))
  },q==='长任务'?4000:440)
 }
}
