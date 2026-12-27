const {chromium}=require('playwright-core'),{spawn}=require('child_process'),assert=require('assert/strict')
const {once}=require('events'),fs=require('fs'),path=require('path'),os=require('os')
const port=27000+Math.floor(Math.random()*20000),dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-sidebar-'))
const server=spawn(process.execPath,['server.js'],{env:{...process.env,COINK_PORT:port,COINK_DATA_DIR:dir}})
;(async()=>{
 let browser
 try{
  await once(server.stdout,'data')
  browser=await chromium.launch({channel:'msedge'})
  const tablet=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820}})
  const errors=[]
  tablet.on('pageerror',e=>errors.push(e.message))
  await tablet.goto('http://127.0.0.1:'+port+'/?panel=chat')
  await tablet.waitForFunction(()=>ready&&classroom.workspace())
  const result=await tablet.evaluate(async()=>{
   const frame=()=>new Promise(r=>requestAnimationFrame(r))
   const course=structuredClone(classroom.workspace())
   const body='取 $x(t)$，比较时移前后的相位。\n\n$$X(j\\omega)=\\frac{1}{2+j\\omega}$$\n\n'
   course.messages=Array.from({length:89},(_,i)=>({id:'fixture'+i,agent:'测试',text:'## 第 '+i+' 份记录\n\n'+body.repeat(9),createdAt:new Date().toISOString()}))
   course.anchors=[{id:'a1',kind:'message',sourceMessageId:'fixture2',sourceBlockId:'fixture2-block2-math0'}]
   const stream=el('stream')
   const start=performance.now()
   classroom.receive({type:'study',course,courses:[course]})
   stream.scrollTop=stream.scrollHeight
   await frame();await frame();await document.fonts.ready;await frame();await frame()
   const result={loadMs:Math.round(performance.now()-start),total:stream.children.length,nodes:stream.querySelectorAll('*').length,
    formulas:stream.querySelectorAll('.formula').length,bottom:!!el('msg-fixture88').querySelector('.katex')}
   canvas.setPointerCapture=()=>{}
   const r=canvas.getBoundingClientRect()
   const changes=[]
   const observer=new MutationObserver(entries=>changes.push(...entries))
   observer.observe(stream,{subtree:true,childList:true,attributes:true,characterData:true})
   for(let j=0;j<8;j++){
    const event=(type,i)=>canvas.dispatchEvent(new PointerEvent('pointer'+type,{bubbles:true,pointerId:j+1,pointerType:'pen',button:0,
     clientX:r.left+20+i,clientY:r.top+20+35*j+8*Math.sin(i/10),pressure:.56}))
    event('down',0)
    for(let i=1;i<=85;i++)event('move',i)
    event('up',85);await frame()
   }
   await frame()
   observer.disconnect()
   result.mutations=changes.length
   return result
  })
  console.log(result)
  assert.equal(result.total,89)
  assert(result.bottom)
  if(!process.argv.includes('--baseline')){
   assert(result.formulas<200&&result.nodes<12000)
   assert.equal(result.mutations,0)
   const jump=await tablet.evaluate(async()=>{
    const a=classroom.workspace().anchors[0]
    const ok=await classroom.focusMessage(a.sourceMessageId,a)
    await new Promise(r=>setTimeout(r,180))
    const target=classroom.sourceNode(el('msg-fixture2'),a)
    const rect=target.getBoundingClientRect(),area=el('stream').getBoundingClientRect()
    return ok&&target.classList.contains('formula')&&rect.bottom>area.top&&rect.top<area.bottom
   })
   assert(jump,'jump to old, off-screen formula')
   await tablet.waitForSelector('.aPin.message:visible')
   await tablet.fill('#search','第 55 份记录')
   await tablet.waitForSelector('#msg-fixture55 .katex')
   assert.equal(await tablet.locator('#stream article').count(),1)
   await tablet.fill('#search','')
   await tablet.waitForSelector('#msg-fixture0 .katex')
   await tablet.evaluate(()=>{el('stream').scrollTop=el('stream').scrollHeight})
   await tablet.waitForSelector('#msg-fixture88 .katex')
   // Scroll back and forth. Old math subtrees must leave the live DOM.
   const memory=process.argv.includes('--memory')
   const cdp=memory&&await tablet.context().newCDPSession(tablet)
   const counts=[],samples=[]
   for(let i=0;i<(memory?100:6);i++){
    // Keep element references inside the page. Test handles can retain old KaTeX trees.
    const nodes=await tablet.evaluate(async i=>{
     const stream=el('stream')
     stream.scrollTop=i%2?stream.scrollHeight:0
     for(let frame=0;frame<60;frame++){
      await new Promise(requestAnimationFrame)
      if(el('msg-fixture'+(i%2?88:0)).querySelector('.katex')&&
         !el('msg-fixture'+(i%2?0:88)).querySelector('.katex'))return stream.querySelectorAll('*').length
     }
     throw Error('off-screen formula still mounted or destination missing')
    },i)
    counts.push(nodes)
    if(memory&&i%10===9){
     await cdp.send('HeapProfiler.collectGarbage')
     const {usedSize}=await cdp.send('Runtime.getHeapUsage')
     const {nodes}=await cdp.send('Memory.getDOMCounters')
     samples.push({scrolls:i+1,nodes,heapMiB:Number((usedSize/1048576).toFixed(2))})
    }
   }
   assert(Math.max(...counts)<12000)
   console.log('Max live stream nodes',Math.max(...counts))
   if(memory)console.table(samples)
   await tablet.click('#sidebarToggle')
   await tablet.click('#sidebarToggle')
   await tablet.waitForSelector('#msg-fixture88 .katex:visible')
   assert.equal(await tablet.evaluate(()=>page.items.length),8)
   assert.deepEqual(errors,[])
  }
 }finally{
  await browser?.close()
  if(server.exitCode===null){server.kill();await once(server,'exit')}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
})()
