const http=require('node:http')
const {randomBytes,randomInt}=require('node:crypto')
const qr=require('qrcode')

// The public-facing guest listener never runs the desktop HTTP handler.
// Its WebSockets keep a reference to the specific live invitation that admitted them.
module.exports=function remoteAccess({serve,upgrade,ended,changed,relays=require('./relays')}){
 let active=null,error=''
 function stop(reason=''){
  const s=active
  active=null;error=reason
  if(!s)return
  clearTimeout(s.expiry);clearTimeout(s.startup)
  s.key=null;s.invite=null;s.password=null
  ended(s)
  s.listener.close()
  s.listener.closeAllConnections()
  // Give the WebSocket close frame a chance to reach the remote browser.
  if(s.disconnect)setTimeout(s.disconnect,220)
  changed()
 }
 function valid(s){
  return !!s&&active===s&&!!s.invite&&Date.now()<s.expiresAt
 }
 function status(){
  if(active&&Date.now()>=active.expiresAt)stop('外网链接已到期。')
  if(!active)return {state:'off',error}
  const {provider,expiresAt,invite}=active
  return {state:invite?'on':'starting',provider,expiresAt,...invite}
 }
 function start(provider){
  if(active)return status()
  if(!['cloudflare','pinggy'].includes(provider))throw Error('请选择外网连接方式')
  const duration=provider==='pinggy'?60*60000:12*3600000
  const s={provider,expiresAt:Date.now()+duration,key:randomBytes(32).toString('base64url')}
  const probe=randomBytes(16).toString('hex')
  active=s;error=''
  const fail=reason=>{if(active===s)stop(reason)}
  const matches=req=>valid(s)&&req.headers.host===s.host
  const guest=s.listener=http.createServer((req,res)=>{
   if(s===active&&s.host&&!s.invite&&req.method==='GET'&&req.headers.host===s.host&&req.url==='/coink-check'){
    res.setHeader('Cache-Control','no-store')
    return res.end(probe)
   }
   if(!matches(req)||req.method!=='GET'){res.writeHead(404);return res.end()}
   res.setHeader('X-Robots-Tag','noindex, nofollow')
   res.setHeader('X-Content-Type-Options','nosniff')
   res.setHeader('Cache-Control','no-store')
   res.setHeader('X-Frame-Options','DENY')
   res.setHeader('Referrer-Policy','no-referrer')
   serve(req,res)
  })
  guest.maxConnections=64
  guest.on('upgrade',(req,socket,head)=>{
   if(!matches(req)||req.url!=='/'||req.headers.origin!=='https://'+s.host)return socket.destroy()
   upgrade(s,req,socket,head)
  })
  guest.on('error',()=>fail('无法启动外网接入端口。'))
  s.expiry=setTimeout(()=>fail('外网链接已到期。'),duration)
  s.startup=setTimeout(()=>fail('建立外网连接超时，请换一条线路或检查电脑网络。'),45000)
  async function issued(host){
   if(active!==s||s.host)return
   s.host=host
   const link='https://'+host+'/#'+s.key
   try{
    if(!await relays.verify(host,probe))return fail('外网地址暂时不能连回电脑，请检查网络或换一条线路。')
    if(active!==s)return
    const image=await qr.toDataURL(link,{margin:3,width:320})
    if(active!==s)return
    clearTimeout(s.startup)
    s.password=randomInt(10000000000).toString().padStart(10,'0')
    s.invite={link,qr:image,password:s.password}
    changed()
   }catch{fail('外网二维码生成失败。')}
  }
  guest.listen(0,'127.0.0.1',()=>{
   if(active!==s){guest.close();return}
   try{s.disconnect=relays[provider](guest.address().port,issued,fail)}
   catch(e){fail(e.code?'无法加载外网组件，请检查安装。':e.message)}
  })
  changed()
  return status()
 }
 function shutdown(){active?.disconnect?.()}
 process.once('exit',shutdown)
 return {start,stop,status,valid,open:()=>valid(active)}
}
