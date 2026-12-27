const {createHash}=require('crypto')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function bridge(action,{session='main',agent,after,role,id,to,messageId,pageId,revision,points,shapes,label,text,key,listen,worker,bound,queued,timeout=90}={}){
 const until=Date.now()+Number(timeout)*1000
 if(!Number.isFinite(until))throw Error('无效超时')
 const watching=action==='standby'
 const thread=queued||watching||action==='take'?process.env.CODEX_THREAD_ID:undefined
 if(watching&&(Number(timeout)<0||Number(timeout)>28800))throw Error('待命超时应为 0 到 28800 秒')
 if(action==='listen'){
  if(Number(timeout)<0||Number(timeout)>300)throw Error('监听超时应为 0 到 300 秒')
  do{
   const result=await bridge('next',{session,agent,listen:true})
   if(!result.empty)return result
   if(Date.now()>=until)return {...result,timeout:true}
   await sleep(Math.min(1000,until-Date.now()))
  }while(true)
 }
 if(action==='draw'&&!key)key=createHash('sha256').update(JSON.stringify(id||to?[pageId,label,shapes,id??to]:[pageId,label,shapes])).digest('hex')
 if(text&&!key)key=createHash('sha256').update(JSON.stringify([action,id??to,role,text])).digest('hex')
 const body=JSON.stringify({action:action==='wait'?'inbox':action,session,agent,after,role,id,to,messageId,pageId,revision,points,shapes,label,text,key,listen:watching?Number(timeout)>0:listen,worker,bound,queued,thread})
 const port=Number(process.env.COINK_PORT||4786)
 let tries=0
 while(true){
  let r,data
  try{
   r=await fetch('http://127.0.0.1:'+port+'/bridge',{method:'POST',headers:{'X-CoInk':'agent','Content-Type':'application/json'},body,signal:AbortSignal.timeout(5000)})
   data=await r.json()
  }catch{
   if(action==='next'||action==='take')throw Error('查收未确认，请先检查 inbox 中的已接收消息')
   if(action==='wait'?Date.now()>=until:++tries>=(watching?10:3))throw Error('CoInk 服务未连接，请启动新版 Start.cmd')
   await sleep(700);continue
  }
  if(!r.ok)throw Error(data.error)
  if(watching){
   if(!data.empty)return data
   if(Date.now()>=until)return {...data,timeout:true}
   tries=0
   await sleep(Math.min(1000,until-Date.now()))
   continue
  }
  if(action!=='wait')return data
  const pending=data.submissions.filter(s=>s.status==='pending')
  if(pending.length||Date.now()>=until)return {sessionId:session,submissions:pending,timeout:!pending.length}
  await sleep(900)
 }
}
module.exports=bridge
