const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const scrypt=require('node:util').promisify(crypto.scrypt)
const temporary=()=>crypto.randomInt(100000000).toString().padStart(8,'0')
const derive=(password,salt)=>scrypt(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024})

module.exports=function pairing(dir){
 const file=path.join(dir,'lan-password.json')
 let saved=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null
 let code=temporary(),revision=0,editing=false,checks=0
 const tickets=new Map(),failures=new Map()
 const info=()=>saved?{custom:true}:{custom:false,code}
 const kind=session=>session?'internet':saved?'custom':'temporary'
 function renew(){
  revision++;code=temporary()
  for(const [id,t] of tickets)if(!t.session)tickets.delete(id)
  for(const id of failures.keys())if(id!=='internet')failures.delete(id)
 }
 async function change(password){
  if(editing)throw Error('正在更新密码，请稍候')
  if(password!==null&&(typeof password!=='string'||password.trim().length<8||password.length>128))
   throw Error('固定密码请使用 8 至 128 个字符')
  editing=true
  try{
   if(password===null){
    if(saved)fs.unlinkSync(file)
    saved=null
   }else{
    const salt=crypto.randomBytes(16).toString('hex')
    const hash=(await derive(password,salt)).toString('hex')
    const record={salt,hash}
    fs.writeFileSync(file+'.tmp',JSON.stringify(record),{mode:0o600})
    fs.renameSync(file+'.tmp',file)
    saved=record
   }
   renew()
  }finally{editing=false}
 }
 // Only an interrupted socket can reconnect with its one-use ticket.
 function remember(w){
  if(!w.ticket||!w.remote&&w.passwordRevision!==revision)return
  tickets.set(w.ticket,{session:w.remote,until:Date.now()+300000})
  if(tickets.size>128)tickets.delete(tickets.keys().next().value)
 }
 function reconnect(ticket,session){
  const record=tickets.get(ticket)
  if(!record||record.session!==session)return false
  tickets.delete(ticket)
  return record.until>Date.now()
 }
 function forgetRemote(session){
  for(const [id,t] of tickets)if(t.session===session)tickets.delete(id)
  failures.delete('internet')
 }
 async function verify(password,address,session){
  const version=revision,record=saved
  const now=Date.now()
  for(const [id,f] of failures)if(f.until<=now)failures.delete(id)
  const id=session?'internet':address
  const bucket=failures.get(id)||{count:0,until:now+60000}
  if(bucket.count>=5)return {retry:Math.ceil((bucket.until-now)/1000)}
  if(checks>=3)return {retry:2}
  if(!session&&Array.from(failures.values()).reduce((n,v)=>n+v.count,0)>=40)return {retry:10}
  failures.set(id,bucket);bucket.count++;checks++
  try{
   if(typeof password!=='string'||!password.length||password.length>128)return {}
   let actual,expected
   if(!session&&record){
    actual=await derive(password,record.salt)
    expected=Buffer.from(record.hash,'hex')
   }else{
    actual=Buffer.from(password)
    expected=Buffer.from(session?session.password:code)
   }
   if(!session&&version!==revision||actual.length!==expected.length||!crypto.timingSafeEqual(actual,expected))return {}
   failures.delete(id)
   return {ok:true}
  }finally{checks--}
 }
 return {info,kind,change,renew,verify,remember,reconnect,forgetRemote,
  issue(w){
   w.passwordRevision=revision
   w.ticket=crypto.randomBytes(24).toString('base64url')
   return w.ticket
  }}
}
