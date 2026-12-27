// Explicit navigation when an integration test needs both clients on one page.
module.exports=async function visit(visitor,owner){
 const id=await owner.evaluate(()=>page.id)
 await visitor.evaluate(pageId=>classroom.call('openSource',{pageId}),id)
 await visitor.waitForFunction(id=>page.id===id,id)
}
