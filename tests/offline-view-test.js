const {chromium}=require('playwright-core'),{spawn}=require('child_process'),assert=require('assert/strict')
const {once}=require('events'),fs=require('fs'),path=require('path'),os=require('os')
const port=27000+Math.floor(Math.random()*20000),dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-offline-view-'))
const server=spawn(process.execPath,['server.js'],{env:{...process.env,COINK_PORT:port,COINK_DATA_DIR:dir}})
;(async()=>{
 let browser
 try{
  await once(server.stdout,'data')
  browser=await chromium.launch({channel:'msedge'})
  const mouse=await run('mouse'),pen=await run('pen')
  assert.deepEqual(mouse,pen)
 }finally{
  await browser?.close()
  if(server.exitCode===null){server.kill();await once(server,'exit')}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
 async function run(device){
  const tablet=await browser.newPage({hasTouch:device==='pen',viewport:{width:1180,height:820}})
  await tablet.goto('http://127.0.0.1:'+port+'/?panel=chat')
  await tablet.waitForFunction(()=>ready&&classroom.workspace())
  await tablet.context().setOffline(true)
  await tablet.evaluate(()=>ws.close(4000,'simulated interruption'))
  await tablet.waitForFunction(()=>!ready)
  const result=await tablet.evaluate(async input=>{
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
   const capture=canvas.setPointerCapture
   canvas.setPointerCapture=stage.setPointerCapture=()=>{}
   const event=(type,x,y,device=input,id=3)=>canvas.dispatchEvent(new PointerEvent('pointer'+type,{
    bubbles:true,cancelable:true,isPrimary:true,pointerId:id,pointerType:device,button:0,pressure:.5,clientX:r.left+x,clientY:r.top+y
   }))
   // Fast corners and a loop. Every prefix should already have its final geometry.
   const ref=document.createElement('canvas')
   ref.width=canvas.width;ref.height=canvas.height
   const expected=ref.getContext('2d')
   const snapper=document.createElement('canvas')
   snapper.width=700;snapper.height=520
   const g=snapper.getContext('2d',{willReadFrequently:true})
   const read=c=>{g.clearRect(0,0,700,520);g.drawImage(c.canvas,0,0);return g.getImageData(0,0,700,520).data}
   // Compare coverage with a tolerance for hardware antialiasing when the
   // same curve is drawn on separate transparent layers. Release must be exact.
   const changed=(a,b)=>a.reduce((n,v,i)=>n+(i%4===3&&Math.abs(v-b[i])>64?1:0),0)
   event('down',50,50)
   const errors=[]
   let live
   for(const [x,y] of [[125,50],[125,120],[70,145],[130,70],[150,145],[180,80],[225,120],[200,140],[175,80]]){
    event('move',x,y)
    expected.clearRect(0,0,ref.width,ref.height)
    draw(expected,stroke)
    live=read(ctx)
    errors.push(changed(live,read(expected)))
   }
   event('up',175,80)
   const snap=read(ctx).reduce((n,v,i)=>n+(v!==live[i]?1:0),0)
   const query=stream.querySelectorAll.bind(stream),getRect=stage.getBoundingClientRect.bind(stage)
   const range=Range.prototype.getBoundingClientRect
   let scans=0,measure=0,rangeReads=0
   stream.querySelectorAll=q=>{if(q==='.lessonBlock.anchored')scans++;return query(q)}
   stage.getBoundingClientRect=()=>{measure++;return getRect()}
   Range.prototype.getBoundingClientRect=function(){rangeReads++;return range.call(this)}
   const pin=el('anchorPins').querySelector('[data-anchor="b0"]')
   const start=pin.getBoundingClientRect()
   event('down',70,60,'touch')
   for(let frameNumber=0;frameNumber<30;frameNumber++){
    for(let j=1;j<=4;j++)event('move',70+frameNumber*4+j,60,'touch')
    await frame()
   }
   const moving={scans,measure,rangeReads,pinShift:Math.round(pin.getBoundingClientRect().x-start.x)}
   event('up',190,60,'touch')
   await frame();await frame()
   const shift=Math.round(canvas.getBoundingClientRect().x-r.x)
   const settled=Math.round(pin.getBoundingClientRect().x-start.x)
   canvas.setPointerCapture=capture
   return {input,lowLatency:ctx.getContextAttributes?.().desynchronized,offline:!ready&&ws.readyState!==WebSocket.OPEN,held:pending.length,errors,snap,shift,settled,moving,layoutsAfter:scans}
  },device)
  console.log(result)
  if(!process.argv.includes('--baseline')){
   assert(result.offline&&result.held===1)
   assert.equal(result.shift,120)
   assert.equal(result.settled,120)
   assert.equal(result.moving.pinShift,120)
   assert(result.moving.scans===0&&result.moving.rangeReads===0&&result.moving.measure<=1&&result.layoutsAfter<=1)
   assert(result.errors.every(n=>n===0)&&result.snap===0)
  }
  await tablet.context().setOffline(false)
  await tablet.waitForFunction(()=>ready&&pending.length===0&&page.items.length===1)
  const points=await tablet.evaluate(()=>page.items[0].p)
  await tablet.evaluate(()=>el('undo').click())
  await tablet.waitForFunction(()=>!pending.length&&!page.items.length)
  await tablet.close()
  return points
 }
})()
