// A public message, a board edit and a handled request are different events.
// Associate them only by an explicit submission ID within the same participant.
const owner=s=>s.agent||'Codex'
const active=s=>['queued','running'].includes(s.wake?.stage)
const open=s=>!active(s)&&['pending','received'].includes(s.status)
const now=()=>new Date().toISOString()

function counts(submissions){
 const total={pending:0,received:0,processing:0}
 for(const s of submissions){
  if(active(s))total.processing++
  else if(open(s))total[s.status]++
 }
 return total
}
function queue(c,agent,pageId){
 return c.submissions.filter(s=>owner(s)===agent&&open(s)&&(!pageId||s.pages.some(p=>p.id===pageId)))
  .map(s=>({submissionId:s.submissionId,status:s.status,createdAt:s.createdAt,receivedAt:s.receivedAt,
   sourceMessageId:s.sourceMessageId,kind:s.textOnly?'text':s.region||s.regionCount?'region':s.pageRequest?'page':'manuscript',
   pages:s.pages.length,summary:s.userComment?.slice(0,120)}))
}
function editable(s){
 if(!s)throw Error('该工作区或会话没有这条提交')
 if(active(s))throw Error('自动唤醒正在处理此请求')
}
function change(s,fields,publish,message){
 const before={...s},oldTo=message?.to
 try{
  Object.assign(s,fields)
  if(s.wake?.stage==='waiting'&&s.status!=='pending'){
   s.wake={...s.wake,stage:s.status==='received'?'claimed':'done'}
  }
  if(message)message.to=s.submissionId
  publish()
 }catch(e){
  for(const k of Object.keys(fields))if(!Object.hasOwn(before,k))delete s[k]
  Object.assign(s,before)
  if(message)message.to=oldTo
  throw e
 }
}
function acknowledge(s,publish){
 editable(s)
 if(s.status==='pending')change(s,{status:'received',receivedAt:now()},publish)
}
function resolve(c,s,{messageId,drawingId,by},publish){
 editable(s)
 const receipt={submissionId:s.submissionId}
 if(messageId!==undefined){
  const msg=c.messages.find(m=>m.id===messageId&&owner(m)===owner(s))
  if(!msg||msg.role==='user'||msg.key?.startsWith('sync-user-')||msg.createdAt<s.createdAt)
   throw Error('请选择提交之后同一会话中的 Agent 回复')
  if(msg.to===s.submissionId&&s.replyId===msg.id)return {...receipt,status:s.status,duplicate:true}
  if(msg.to||s.status==='replied')throw Error('回复已关联，请检查所选消息')
  change(s,{status:'replied',replyId:msg.id,repliedAt:msg.createdAt,linkedAt:now()},publish,msg)
  return {...receipt,status:s.status,replyId:msg.id}
 }
 if(s.status==='replied')return {...receipt,status:s.status,replyId:s.replyId,duplicate:true}
 if(s.status==='resolved'){
  if(drawingId&&drawingId!==s.drawingId)throw Error('提交已处理，请先核对原提交')
  return {...receipt,status:s.status,duplicate:true}
 }
 change(s,{status:'resolved',resolvedAt:now(),resolvedBy:by,drawingId},publish)
 return {...receipt,status:s.status}
}
function reopen(s,publish){
 editable(s)
 if(s.status!=='resolved'||s.resolvedBy!=='user')throw Error('只能撤销手动标记的已处理状态')
 change(s,{status:s.receivedAt?'received':'pending',resolvedAt:undefined,resolvedBy:undefined},publish)
 return {submissionId:s.submissionId,status:s.status}
}
module.exports={counts,queue,open,editable,acknowledge,resolve,reopen}
