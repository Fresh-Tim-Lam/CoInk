const {chromium}=require('playwright-core'),{spawn}=require('child_process'),assert=require('assert/strict')
const {once}=require('events'),fs=require('fs'),path=require('path'),os=require('os')
const port=27000+Math.floor(Math.random()*20000),dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-local-ink-'))
const server=spawn(process.execPath,['server.js'],{env:{...process.env,COINK_PORT:port,COINK_DATA_DIR:dir}})
;(async()=>{
 let browser
 try{
  await once(server.stdout,'data')
  browser=await chromium.launch({channel:'msedge'})
  const tablet=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820}})
  await tablet.goto('http://127.0.0.1:'+port+'/?panel=chat')
  await tablet.waitForFunction(()=>ready&&classroom.workspace())
  const result=await tablet.evaluate(async()=>{
   const frame=()=>new Promise(r=>requestAnimationFrame(r))
   const course=structuredClone(classroom.workspace())
   course.messages=Array.from({length:79},(_,i)=>({id:'fixture'+i,agent:'测试',text:'推导 '+i+' $x(t)=3e^{2t}$',at:new Date().toISOString()}))
   course.anchors=Array.from({length:6},(_,i)=>[
    {id:'a'+i,kind:'message',sourceMessageId:'fixture'+(78-i),sourceBlockId:'fixture'+(78-i)+'-all'},
    {id:'b'+i,kind:'ink',pageId:page.id,points:[[110+i*50,220],[130+i*50,225],[125+i*50,255]]}
   ]).flat()
   classroom.receive({type:'study',course,courses:[course]})
   await document.fonts.ready;await frame();await frame()
   const stream=el('stream'),r=canvas.getBoundingClientRect()
   let full=0,partial=0,movingArea=0,reads=0,layouts=0
   const copy=ctx.drawImage.bind(ctx),rect=canvas.getBoundingClientRect.bind(canvas),query=stream.querySelectorAll.bind(stream)
   ctx.drawImage=(...args)=>{if(args.length===3)full++;else if(stroke)movingArea+=args[3]*args[4];else partial++;copy(...args)}
   const commit=baseCtx.drawImage.bind(baseCtx)
   baseCtx.drawImage=(...args)=>{if(args.length===3)full++;else partial++;commit(...args)}
   canvas.getBoundingClientRect=()=>{reads++;return rect()}
   stream.querySelectorAll=q=>{if(q==='.lessonBlock.anchored')layouts++;return query(q)}
   // Include capture, target and bubbling listeners, as on a real pen-down.
   const capture=canvas.setPointerCapture
   canvas.setPointerCapture=()=>{}
   const pen=(type,fields)=>canvas.dispatchEvent(new PointerEvent('pointer'+type,{bubbles:true,cancelable:true,isPrimary:true,...fields}))
   for(let i=0;i<60;i++){
    const event=j=>({button:0,pointerId:i+1,pointerType:'pen',clientX:r.left+55*(i%10)+j,clientY:r.top+40*Math.floor(i/10)+20+10*Math.sin(j/4),pressure:.7})
    width=[2,4,8,14][i%4]
    pen('down',event(0))
    for(let j=1;j<=30;j++)pen('move',event(j))
    pen('up',event(30))
    await frame()
   }
   canvas.setPointerCapture=capture
   const end=performance.now()+4000
   while(pending.length&&performance.now()<end)await frame()
   await frame();await frame()
   const same=ctx.getImageData(0,0,canvas.width,canvas.height).data
   const expected=baseCtx.getImageData(0,0,canvas.width,canvas.height).data
   return {full,partial,movingArea,reads,layouts,confirmed:confirmed.length,matched:same.every((v,i)=>v===expected[i]),cards:stream.querySelectorAll('article').length}
  })
  console.log(result)
  assert(result.matched&&result.confirmed===60&&result.cards===79)
  if(!process.argv.includes('--baseline')){
   assert.equal(result.full,0);assert.equal(result.partial,60)
   assert(result.movingArea<12*1600*1100)
   assert(result.reads<=65&&result.layouts<=1)
  }
 }finally{
  await browser?.close()
  if(server.exitCode===null){server.kill();await once(server,'exit')}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
})()
