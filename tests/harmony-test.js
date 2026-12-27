// Run the client's actual non-visual ArkTS code. Only the HarmonyOS platform
// APIs are substituted. This is not an SDK build or a tablet performance test.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {once}=require('node:events'),{spawn}=require('node:child_process')
const {stripTypeScriptTypes}=require('node:module')
const {createCanvas}=require('@napi-rs/canvas')
const {setTimeout:delay}=require('node:timers/promises')
const WebSocket=require('ws')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-harmony-'))
const port=24000+Math.floor(Math.random()*30000),base='http://127.0.0.1:'+port
const project=path.join(__dirname,'..','tablet','harmony')
const read=file=>fs.readFileSync(path.join(project,file),'utf8')
const entry='entry/src/main/'
const code=file=>read(entry+'ets/'+file+'.ets')
const agent='测试助手'
async function api(action,fields={}){
 const response=await fetch(base+'/bridge',{method:'POST',headers:{'X-CoInk':'agent'},body:JSON.stringify({agent,action,...fields})})
 const body=await response.json()
 if(!response.ok)throw Error(body.error)
 return body
}
const until=async condition=>{
 const start=Date.now()
 while(!condition()){
  if(Date.now()-start>6000)throw Error('Timeout: '+condition)
  await delay(20)
 }
}
function checkManifest(){
 const profile=JSON.parse(read('build-profile.json5'))
 assert.equal(profile.app.products[0].targetSdkVersion,'6.1.0(23)')
 const mod=JSON.parse(read(entry+'module.json5')).module
 assert.deepEqual(mod.deviceTypes,['tablet'])
 assert.deepEqual(mod.requestPermissions,[{name:'ohos.permission.INTERNET'}])
 const pages=JSON.parse(read(entry+'resources/base/profile/main_pages.json')).src
 assert(read(entry+mod.abilities[0].srcEntry).includes(pages[0]))
 assert(code(pages[0]).includes('SourceTool.Pen'))
}
class Transport {
 handlers={}
 on(name,callback){this.handlers[name]=callback}
 async connect(url,{header}){
  this.ws=new WebSocket(url,{headers:header})
  this.ws.on('open',()=>this.handlers.open())
  this.ws.on('message',data=>this.handlers.message(undefined,data.toString()))
  this.ws.on('close',code=>this.handlers.close(undefined,{code}))
  this.ws.on('error',e=>this.handlers.error(e))
  return true
 }
 async close(){this.ws?.close();return true}
 async send(data){this.ws.send(data);return true}
}
function canvasShim(){return createCanvas(1600,1100).getContext('2d')}
function tablet(){
 const ui=code('pages/Index').split('  @Builder')[0]
  .replace('@Entry','').replace('@Component','').replace('struct Index','class Index')
  .replaceAll('@State ','')+'\n}'
 const source=[code('core/Board'),code('core/Ink'),code('core/Link'),ui].join('\n')
  .replace(/^import .*$/gm,'').replace(/^export /gm,'')
 const js=stripTypeScriptTypes(source)
 const factory=Function('webSocket','CanvasRenderingContext2D','RenderingContextSettings','Scroller','SourceTool','TouchType',js+'\nreturn { endpoint, app:new Index() }')
 return factory({createWebSocket:()=>new Transport()},canvasShim,class {},class {},{Pen:'pen'},{Down:'down',Up:'up',Move:'move',Cancel:'cancel'})
}
async function main(){
 checkManifest()
 const {endpoint,app}=tablet()
 for(const bad of ['192.168.1.1:99999','10.1.2.3/#secret','8.8.8.8','127.0.0.1','1.1.1.1:1@10.0.0.1','172.32.0.2'])
  assert.equal(endpoint(bad),'')
 assert.equal(endpoint('http://192.168.1.10/'),'192.168.1.10:4786')
 assert.equal(endpoint('172.20.1.2:9123'),'172.20.1.2:9123')
 const server=spawn(process.execPath,['server.js'],{env:{...process.env,COINK_PORT:port,COINK_DATA_DIR:dir}})
 server.stderr.pipe(process.stderr)
 let host
 try{
  await once(server.stdout,'data')
  await api('join')
  host=new WebSocket('ws://127.0.0.1:'+port,{origin:base})
  const received=[]
  host.on('message',data=>received.push(JSON.parse(data)))
  await once(host,'open')
  host.send(JSON.stringify({type:'hello',pages:1,ink:2}))
  await until(()=>received.some(m=>m.type==='state'))
  const first=received.find(m=>m.type==='state').page.id
  host.send(JSON.stringify({type:'study',sessionId:'main',request:'100000000123',action:'device',op:'passwordInfo'}))
  await until(()=>received.some(m=>m.code))
  const addr=new URL((await (await fetch(base+'/pair')).json())[0].link).host
  app.address=addr
  app.password=received.find(m=>m.code).code
  app.board.view.screenW=1600
  app.board.view.screenH=1100
  app.login()
  await until(()=>app.online&&app.board.sheet===first)
  assert.equal(app.password,'')
  assert.equal(app.agent,agent)
  const touch=(tool,type,x,y,x2)=>{
   const t={id:1,x,y}
   const touches=type==='up'?[]:x2?[t,{id:2,x:x2,y}]:[t]
   app.touch({type,sourceTool:tool,pressure:.7,touches,changedTouches:[t]})
  }
  touch('finger','down',200,200)
  touch('finger','move',300,300)
  touch('finger','up',300,300)
  assert.equal(app.board.view.dx,100)
  touch('finger','down',300,300,500)
  touch('finger','move',200,300,600)
  assert.equal(app.zoom,200)
  touch('finger','up',200,300)
  assert(!app.board.items.length)
  app.board.view.reset()
  app.ink.repaint()
  touch('pen','down',300,220)
  touch('pen','move',420,333)
  touch('pen','move',535,260)
  touch('pen','up',650,210)
  await until(()=>!app.pending&&received.some(m=>m.type==='add'))
  assert(received.some(m=>m.type==='preview'))
  const saved=received.find(m=>m.type==='add').s
  assert.equal(saved.p.length,4)
  assert.equal(saved.p[0][2],1.22)
  const pixels=app.ink.paper.canvas.toBuffer('image/png')
  assert(pixels.equals(Buffer.from((await api('board')).png,'base64')))
  app.turn(0)
  await until(()=>app.total===2&&!app.turning)
  const second=app.board.sheet
  assert.notEqual(first,second)
  assert.equal(received.filter(m=>m.type==='state').at(-1).page.id,first)
  app.turn(-1)
  await until(()=>app.board.sheet===first&&!app.turning)
  app.text='只发文字'
  app.sendQuestion()
  await until(()=>!app.sending&&app.delivery==='已投递')
  const submissions=()=>JSON.parse(fs.readFileSync(path.join(dir,'classroom.json'))).learning.courses[0].submissions
  assert.equal(submissions()[0].pages.length,0)
  app.text='看这一页'
  app.attached=true
  app.sendQuestion()
  await until(()=>!app.sending&&app.delivery==='已投递')
  const sub=submissions()[1]
  assert.equal(sub.pages[0].id,first)
  assert(pixels.equals(fs.readFileSync(path.join(dir,'submissions',sub.pages[0].file))))
  assert.equal(app.attached,false)
  await api('reply',{id:sub.submissionId,text:'手写已收到',key:'one'})
  await until(()=>app.board.recent(agent).some(r=>r.text==='手写已收到'))

  // Disconnect after a pen-down, switch the host away, then replay once.
  touch('pen','down',310,230)
  app.link.socket.ws.close(4000,'network')
  await until(()=>!app.online)
  touch('pen','up',310,250)
  assert.equal(app.pending,1)
  assert.equal(app.board.turn(1),'')
  host.send(JSON.stringify({type:'goto',page:first,revision:0,target:second}))
  await until(()=>app.online&&!app.pending)
  assert.equal(app.board.sheet,first)
  assert.equal(app.board.items.length,2)
  assert.equal((await api('board')).pageId,second)
  assert.equal(submissions().length,2)
  app.link.send(app.board.undo())
  await until(()=>!app.board.pending())
  assert.equal(app.board.items.length,1)
  assert.equal(app.board.items[0].id,saved.id)
  // One remote commit was ordered before an unacknowledged local stroke.
  const local={...saved,id:'local'},remote={...saved,id:'remote'}
  const op=app.board.commit(local)
  app.board.receive(JSON.stringify({type:'add',page:first,revision:0,s:remote}))
  app.board.receive(op)
  assert.deepEqual(app.board.items.map(s=>s.id),[saved.id,'remote','local'])
  assert.equal(app.board.pending(),0)
  console.log('HARMONY CLIENT LOGIC PASS',port)
 }finally{
  app.aboutToDisappear()
  host?.close()
  if(server.exitCode===null){server.kill();await once(server,'exit')}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
