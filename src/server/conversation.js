// Build a read-only conversation view. Requests and their replies already live
// in submissions/messages. The copies in page.chat only supply local CLI context.
function boardConversation(book,course){
 const boardMessages=[...(course.directMessages||[])],pageRefs=[],positions=new Map()
 const submissions=new Map(course.submissions.map(s=>[s.submissionId,s]))
 for(const pg of book.pages){
  if((pg.course||'main')!==course.id)continue
  const number=(positions.get(pg.answer)||0)+1
  positions.set(pg.answer,number)
  pageRefs.push({id:pg.id,answer:pg.answer,name:pg.name,number})
  let after
  for(const [i,item] of pg.chat.entries()){
   if(item.submissionId){
    after=submissions.get(item.submissionId)?.createdAt||after
    continue
   }
   if(!item.text)continue
   const direct=item.who==='我'||item.who==='Codex'
   const assistant=item.who==='Codex'||item.who==='电脑 Agent'
   after=item.createdAt||after
   // Legacy chats are append-only and have no message IDs or clock times.
   boardMessages.push({
    id:'page-'+pg.id+'-'+i,pageId:pg.id,text:item.text,who:item.who,
    kind:direct?'direct':'note',role:assistant?'assistant':'user',
    createdAt:item.createdAt,replyTo:item.replyTo,references:item.references,after
   })
  }
 }
 return {boardMessages,pageRefs}
}
function sourceMessage(book,c,id){
 return c.messages.find(m=>m.id===id)||boardConversation(book,c).boardMessages.find(m=>m.id===id)
}
module.exports={boardConversation,sourceMessage}
