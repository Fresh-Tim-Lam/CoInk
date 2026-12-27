const {spawn}=require('node:child_process')
const {setTimeout:sleep}=require('node:timers/promises')
const bridge=require('./bridge')

// Only the operator supplies the executable and argv. The entire request,
// including all handwritten content, travels as JSON over stdin.
async function invoke([command,...args],request){
 return new Promise((resolve,reject)=>{
  const child=spawn(command,args,{windowsHide:true,shell:false,timeout:300000,stdio:['pipe','pipe','ignore']})
  let stdout='',oversized=false
  child.stdin.on('error',()=>{})
  child.stdout.setEncoding('utf8')
  child.stdout.on('data',data=>{
   if(oversized)return
   stdout+=data
   if(stdout.length>1000000){oversized=true;child.kill()}
  })
  child.once('error',()=>reject(Error('无法启动适配器')))
  child.once('close',code=>{
   if(code!==0||oversized)return reject(Error('适配器退出或输出过大'))
   try{
    const {text}=JSON.parse(stdout)
    if(typeof text!=='string'||!text.trim()||text.length>250000)throw Error()
    resolve(text)
   }catch{reject(Error('适配器应输出含 text 的 JSON 对象'))}
  })
  child.stdin.end(JSON.stringify(request)+'\n')
 })
}

module.exports=async function worker({agent,session},adapter,print){
 if(!agent||!adapter.length)throw Error('用法：node agent.js worker --agent 名称 --session main -- 可执行文件 参数')
 await bridge('join',{session,agent})
 print({event:'listening',agent,session})
 let delay=1000
 for(;;){
  let request
  try{
   request=await bridge('listen',{session,agent,timeout:60})
   delay=1000
   if(request.empty)continue
  }catch(e){
   print({event:'waiting',reason:e.message})
   await sleep(delay)
   delay=Math.min(delay*2,30000)
   continue
  }
  const id=request.submissionId
  try{
   print({event:'received',id})
   const text=await invoke(adapter,request)
   const latest=await bridge('peek',{session,agent,id})
   if(latest.status!=='received'){print({event:'already-handled',id});continue}
   const reply=await bridge('reply',{session,agent,id,text,worker:true,key:'worker-'+id})
   print({event:'replied',id,messageId:reply.messageId})
  }catch(e){
   // Don't infer whether a paid request ran. Keep it in the received list.
   print({event:'needs-review',id,reason:e.message})
  }
 }
}
