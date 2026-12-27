// Only the private, ephemeral CoInk guest listener is passed to these providers.
const {spawn}=require('node:child_process')
const {createHash}=require('node:crypto')
const fs=require('node:fs')
const net=require('node:net')
const path=require('node:path')

function pinggy(port,ready,failed,host='a.pinggy.io'){
 const {Client}=require('ssh2')
 const client=new Client()
 let closed=false,issued=false,retry
 const fail=e=>{
  if(closed)return
  const code=e?.code||e?.level
  if(!issued&&host==='a.pinggy.io'&&['client-timeout','ETIMEDOUT','ECONNREFUSED','ENOTFOUND','EAI_AGAIN'].includes(code)){
   closed=true
   client.destroy()
   retry=pinggy(port,ready,failed,'free.pinggy.io')
   return
  }
  const reason=code&&/^[a-z0-9_-]{2,35}$/i.test(code)?'（'+code+'）':''
  failed('Pinggy 连接已断开'+reason+'，请检查网络后重新开启。')
 }
 client.on('error',fail).on('close',fail)
 client.on('tcp connection',(_,accept,reject)=>{
  if(closed)return reject()
  const channel=accept()
  if(!channel)return
  const local=net.connect({host:'127.0.0.1',port})
  channel.on('error',()=>local.destroy()).on('close',()=>local.destroy())
  local.on('error',()=>channel.destroy()).on('close',()=>channel.destroy())
  channel.pipe(local).pipe(channel)
 })
 client.on('ready',()=>{
  client.forwardIn('localhost',0,err=>{
   if(err||closed)return fail(err)
   client.exec('x:https',(err,stream)=>{
    if(err||closed)return fail(err)
    let buffer=''
    const read=chunk=>{
     if(closed)return
     buffer=(buffer+chunk).slice(-4096)
     const match=buffer.match(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)*\.pinggy(?:-free)?\.(?:net|link|online))(?=\s|\/)/i)
     if(match&&!issued){issued=true;ready(match[1].toLowerCase())}
    }
    stream.on('data',read).on('error',fail).on('close',fail)
    stream.stderr.on('data',read)
   })
  })
 })
 // Public guest settings from https://pinggy.io/docs/usages/ and https://pinggy.io/help/
 // No local SSH keys, account, user config or SSH agent are used.
 client.connect({host,port:443,username:'auth',password:'0000',
  readyTimeout:16000,keepaliveInterval:15000,keepaliveCountMax:3,
  hostVerifier:key=>createHash('sha256').update(key).digest('base64')==='nFd5rfJMGuZXvfeRzJ/BtT3TfksAxTWMajcrHRcI7AM='})
 return ()=>{closed=true;retry?.();client.destroy()}
}

function cloudflare(port,ready,failed){
 const exe=path.resolve(__dirname,'../../.runtime/cloudflared.exe')
 if(!fs.existsSync(exe))throw Error('请先在电脑运行 tools/install-tunnel.ps1 安装 Cloudflare 组件。')
 const proc=spawn(exe,['tunnel','--no-autoupdate','--protocol','http2','--url','http://127.0.0.1:'+port],{windowsHide:true,stdio:['ignore','pipe','pipe']})
 let buffer='',closed=false
 function read(chunk){
  if(closed)return
  buffer=(buffer+chunk).slice(-16384)
  if(/status(?: code)? 429/i.test(buffer))return failed('Cloudflare 正在限流，请稍后重试，或改用 Pinggy。')
  const match=buffer.match(/https:\/\/([a-z0-9-]+\.trycloudflare\.com)\b/i)
  if(match&&buffer.includes('Registered tunnel connection'))ready(match[1].toLowerCase())
 }
 proc.stdout.on('data',read);proc.stderr.on('data',read)
 proc.on('error',()=>failed('无法启动 Cloudflare 组件，请检查安装。'))
 proc.on('close',()=>{if(!closed)failed('Cloudflare 未能保持连接，请检查网络或改用 Pinggy。')})
 return ()=>{closed=true;if(proc.exitCode===null)proc.kill()}
}

// A URL in the relay's output alone doesn't mean it is reachable yet.
// Only a random health marker crosses the route before it is usable.
async function verify(host,marker){
 for(let i=0;i<3;i++){
  if(i)await new Promise(resolve=>setTimeout(resolve,1200))
  try{
   const response=await fetch('https://'+host+'/coink-check',{redirect:'error',signal:AbortSignal.timeout(5000)})
   if(response.ok&&await response.text()===marker)return true
  }catch{}
 }
 return false
}
module.exports={pinggy,cloudflare,verify}
