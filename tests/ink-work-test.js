const {chromium}=require('playwright-core'),{spawn}=require('child_process'),assert=require('assert/strict')
const {once}=require('events'),fs=require('fs'),path=require('path'),os=require('os')
const port=27000+Math.floor(Math.random()*20000),dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-ink-work-'))
const server=spawn(process.execPath,['server.js'],{env:{...process.env,COINK_PORT:port,COINK_DATA_DIR:dir}})
;(async()=>{
 let browser
 try{
  await once(server.stdout,'data')
  browser=await chromium.launch({channel:'msedge'})
  const tablet=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820}})
  await tablet.goto('http://127.0.0.1:'+port)
  await tablet.waitForFunction(()=>ready)
  const result=await tablet.evaluate(async()=>{
   const frame=()=>new Promise(r=>requestAnimationFrame(r))
   const xyz=i=>[10+i,600+100*Math.sin(i/50),1]
   const poly=(id,start,n)=>({type:'pen',id,width:4,p:Array.from({length:n},(_,k)=>xyz(start+k)),color:'#197c68'})
   stroke=poly('local',0,600)
   paint(true)
   let curves=0,copies=0,area=0
   for(const layer of [ctx,curveCtx]){
    const curve=layer.quadraticCurveTo.bind(layer),copy=layer.drawImage.bind(layer)
    layer.quadraticCurveTo=(...args)=>{curves++;curve(...args)}
    layer.drawImage=(...args)=>{
     if(args.length!==9||args[3]*args[4]>=canvas.width*canvas.height)copies++
     else area+=args[3]*args[4]
     copy(...args)
    }
   }
   const receive=msg=>ws.onmessage({data:JSON.stringify(msg)})
   for(let i=0;i<40;i++){
    receive({type:'preview',by:'remote',page:page.id,from:i*20,s:poly('r',i*20,20)})
    await frame()
   }
   const counts={curves,copies,area,remotePoints:remote.remote.p.length,localPoints:stroke.p.length}
   receive({type:'end',by:'remote'});await frame()
   counts.cleared=!remote.remote
   return counts
  })
  console.log(result)
  assert(result.cleared&&result.remotePoints===800&&result.localPoints===600)
  if(!process.argv.includes('--baseline')){
   assert(result.copies<=1,'unexpected full canvas copies during previews')
   assert(result.area<1600*1100,'only small patches should be copied')
   assert(result.curves<=900,'growing strokes must not be replayed on every update')
  }
 }finally{
  await browser?.close()
  if(server.exitCode===null){server.kill();await once(server,'exit')}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
})()
