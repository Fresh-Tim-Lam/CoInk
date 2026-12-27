const {chromium}=require('playwright-core'),{spawn}=require('child_process'),assert=require('assert/strict')
const {once}=require('events'),fs=require('fs'),path=require('path'),os=require('os')
const port=27000+Math.floor(Math.random()*20000),dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-pen-response-'))
const server=spawn(process.execPath,['server.js'],{env:{...process.env,COINK_PORT:port,COINK_DATA_DIR:dir}})
;(async()=>{
 let browser
 try{
  await once(server.stdout,'data')
  browser=await chromium.launch({channel:'msedge'})
  const tablet=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820}})
  await tablet.goto('http://127.0.0.1:'+port+'/?panel=chat')
  await tablet.waitForFunction(()=>ready&&classroom.workspace())
  const result=await tablet.evaluate(()=>{
   canvas.setPointerCapture=()=>{}
   const r=canvas.getBoundingClientRect()
   const pointAt=(i,x,y,pressure)=>({pointerId:8,pointerType:'pen',button:0,clientX:r.left+50+x,clientY:r.top+50+y,pressure,timeStamp:10+i})
   const samples=[pointAt(0,0,0,.25),pointAt(1,20,0,.9),pointAt(2,20,21,.65),pointAt(3,45,42,.2),pointAt(4,95,10,.5)]
   const trace=[]
   let tip
   for(const layer of [ctx,curveCtx]){
    const quad=layer.quadraticCurveTo.bind(layer)
    layer.quadraticCurveTo=(...args)=>{
     if(layer===ctx)tip=[layer.lineWidth,...args]
     else trace.push([layer.lineWidth,...args])
     quad(...args)
    }
   }
   function sketch(input,kind){
    trace.length=0
    canvas.onpointerdown(input[0])
    const tail=input.slice(1)
    if(kind==='raw'){
     for(const p of tail){
      const e=new PointerEvent('pointerrawupdate',p)
      Object.defineProperty(e,'getCoalescedEvents',{value:()=>[p]})
      canvas.dispatchEvent(e)
     }
    }
    const count=stroke.p.length
    if(kind==='single')tail.forEach(event=>canvas.onpointermove(event))
    else canvas.onpointermove({...tail.at(-1),getCoalescedEvents:()=>tail})
    const result={count,curve:[...trace,tip],points:stroke.p.slice()}
    canvas.onpointerup({...tail.at(-1),type:'pointerup'})
    return result
   }
   const batch=sketch(samples,'batch'),single=sketch(samples,'single')
   const raw='onpointerrawupdate' in window?sketch(samples,'raw'):null
   const noisy=Array.from({length:35},(_,i)=>pointAt(i,i*.7,(i%2?.22:-.22),i%2?.69:.55))
   const fixed=sketch(noisy,'batch').points
   const gap=sketch([pointAt(0,0,0,.9),pointAt(1,1,0,0),pointAt(2,2,1,.9)],'batch').points
   const variation=(list,k)=>list.slice(1).reduce((v,p,i)=>v+Math.abs(p[k]-list[i][k]),0)
   const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
   const unfiltered=noisy.map(p=>point(p,r))
   return {
    sameCurve:same(batch.curve,single.curve),fastPath:same(batch.points,samples.map(p=>point(p,r))),
    rawCount:raw?.count,rawMatches:!raw||same(raw.points,batch.points),
    verticalRatio:variation(fixed,1)/variation(unfiltered,1),pressureRatio:variation(fixed,2)/variation(unfiltered,2),
    gapOK:gap[0][2]===gap[1][2],samples:fixed.length,lowLatency:ctx.getContextAttributes?.().desynchronized
   }
  })
  console.log(result)
  if(!process.argv.includes('--baseline')){
   assert(result.sameCurve&&result.fastPath&&result.gapOK&&result.samples===35)
   assert(result.verticalRatio<.8&&result.pressureRatio<.8)
   assert(result.rawMatches&&(result.rawCount===undefined||result.rawCount===5))
  }
 }finally{
  await browser?.close()
  if(server.exitCode===null){server.kill();await once(server,'exit')}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
})()
