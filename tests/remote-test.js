// The default test never starts a public tunnel. --online tests an empty, disposable notebook.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const {fork}=require('node:child_process')
const {WebSocket}=require('ws')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const online=process.argv.includes('--online')
if(process.argv.includes('--serve')){
 if(!online)require('../src/server/relays').verify=async()=>true
 if(!online)require('../src/server/relays').pinggy=(port,issue)=>{
  process.send({port})
  issue('coink-test.invalid')
  return ()=>{}
 }
 require('../server')
}else main().catch(e=>{
 // Never print invitations to shared logs.
 console.error(online?e.name+' near '+e.stack?.split('\n').find(x=>x.includes('remote-test.js')):e)
 process.exitCode=1
})

async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-guest-'))
 const port=20000+Math.floor(Math.random()*30000),base='http://127.0.0.1:'+port
 const server=fork(__filename,['--serve',...(online?['--online']:[])],{stdio:['ignore','pipe','inherit','ipc'],env:{...process.env,COINK_PORT:port,COINK_DATA_DIR:dir}})
 const listening=new Promise((resolve,reject)=>{
  server.stdout.once('data',resolve)
  server.once('exit',()=>reject(Error('Test service stopped before startup')))
 })
 let listener,browser,host,guest,socket
 const deadline=setTimeout(()=>{console.error('Remote test deadline');server.kill();process.exit(2)},online?150000:75000)
 server.on('message',m=>listener=m.port)
 try{
  await listening
  browser=await chromium.launch({channel:'msedge'})
  host=await browser.newPage({viewport:{width:980,height:820}})
  host.setDefaultTimeout(7000)
  await host.goto(base+'/?panel=internet')
  await host.waitForSelector('#openInternet:visible')
  const report=()=>host.evaluate(()=>classroom.call('device',{op:'internetStatus'}).then(x=>x.internet))
  assert.equal((await report()).state,'off')
  assert(await host.isVisible('#internetPair'))
  await host.waitForTimeout(320)
  if(!online)await host.screenshot({path:'screenshots/remote.png'})
  console.log('Requesting tunnel')
  await host.click('#openInternet')
  await host.waitForFunction(()=>!el('internetInvite').hidden||el('internetInfo').classList.contains('warning'),null,{timeout:online?49000:7000})
  if(!await host.isVisible('#internetInvite'))console.log('Relay unavailable',await host.textContent('#internetInfo'))
  const {link,state,qr,expiresAt}=await report()
  assert.equal(state,'on');assert(qr.startsWith('data:image/png;'))
  assert(expiresAt>Date.now()&&expiresAt<=Date.now()+3600000)
  const url=new URL(link)
  assert.equal(url.protocol,'https:')
  assert.equal(url.hash.length,44)
  assert.equal(await host.innerText('#pairText'),'外网已开')
  if(!online){
   await host.click('#remoteQR summary')
   await host.waitForFunction(()=>el('internetQR').naturalWidth>0)
   for(const [width,height] of [[936,901],[412,620]]){
    await host.setViewportSize({width,height})
    const bounds=await host.evaluate(()=>{
     const dialog=el('pairDialog')
     dialog.scrollTop=dialog.scrollHeight
     const {top,bottom}=dialog.getBoundingClientRect()
     const close=el('dismiss').getBoundingClientRect()
     return {scrolled:dialog.scrollTop>0,fits:dialog.scrollWidth===dialog.clientWidth,
      reachable:el('closeInternet').getBoundingClientRect().bottom<=bottom&&close.top>=top&&close.bottom<=bottom,
      thumb:getComputedStyle(dialog,'::-webkit-scrollbar-thumb').backgroundColor}
    })
    assert(bounds.fits&&bounds.reachable&&bounds.scrolled)
    assert(['rgb(173, 201, 192)','rgb(107, 157, 141)'].includes(bounds.thumb))
   }
   await host.setViewportSize({width:980,height:820})
   await host.click('#remoteQR summary')
  }
  if(online){
   console.log('Opening guest in Edge with real HTTPS / WSS')
   guest=await browser.newPage({viewport:{width:1024,height:768},hasTouch:true})
   guest.setDefaultTimeout(28000)
   guest.on('pageerror',e=>console.warn('Guest error',e.name))
   guest.on('requestfailed',r=>console.log('Guest load error',r.resourceType(),r.failure()?.errorText?.split(' ')[0]))
   guest.on('response',r=>{
    if(r.request().isNavigationRequest()||r.status()>=400)console.log('Guest HTTP',r.status(),r.request().resourceType(),new URL(r.url()).pathname==='/')
   })
   const response=await guest.goto(link,{waitUntil:'domcontentloaded',timeout:45000})
   console.log('Remote HTTP',response.status(),'CoInk UI',await guest.locator('#status').count())
   if(!await guest.locator('#status').count()){
    // Pinggy shows a confirmation page in some browsers for its free addresses.
    assert.equal(new URL(guest.url()).origin,url.origin)
    const proceed=guest.getByRole('button',{name:/enter\s*site/i})
    await guest.waitForLoadState('load')
    await guest.waitForTimeout(1800)
    await proceed.tap()
    await guest.waitForTimeout(2000)
    if(await proceed.isVisible()){
     console.log('Reloading after accepting provider confirmation')
     try{await guest.reload({waitUntil:'domcontentloaded',timeout:45000})}
     catch{
      await guest.waitForTimeout(900)
      if(!await guest.locator('#status').count())await guest.goto(link,{waitUntil:'domcontentloaded',timeout:45000})
     }
    }
    await guest.waitForSelector('#status',{timeout:35000})
    console.log('Entered CoInk; invitation retained:',new URL(guest.url()).hash===url.hash)
   }
   await guest.waitForFunction(()=>typeof ready!=='undefined'&&ready&&!host)
   assert(!await guest.isVisible('#pair'))
   console.log('Guest synchronized')
   await guest.locator('#pen').tap()
   const r=await guest.locator('canvas').boundingBox()
   await guest.mouse.move(r.x+65,r.y+45)
   await guest.mouse.down()
   await guest.mouse.move(r.x+165,r.y+145,{steps:12})
   await guest.mouse.up()
   await host.waitForFunction(()=>page.items.length===1)
   await host.evaluate(()=>send({type:'note',text:'CoInk remote test'}))
   await guest.waitForFunction(()=>page.chat.some(m=>m.text==='CoInk remote test'))
   console.log('Both directions verified')
  }else{
   const client=()=>new WebSocket('ws://127.0.0.1:'+listener+'/',{origin:url.origin,headers:{Host:url.host}})
   const connect=(key,password)=>{
    const ws=client()
    const messages=[]
    ws.on('message',buf=>messages.push(JSON.parse(buf)))
    ws.on('open',()=>ws.send(JSON.stringify({type:'hello',key,password})))
    const closed=new Promise(resolve=>ws.once('close',resolve))
    return {ws,messages,closed}
   }
   const read=async target=>new Promise((resolve,reject)=>{
    require('node:http').get({host:'127.0.0.1',port:listener,path:target,headers:{Host:url.host}},r=>{r.resume();resolve(r.statusCode)}).on('error',reject)
   })
   assert.equal(await read('/'),200)
   for(const p of ['/pair','/snapshot','/bridge'])assert.equal(await read(p),404)
   const invalid=connect('')
   assert.equal(await invalid.closed,4003)
   assert.equal(invalid.messages.length,0)
   const localInfo=await host.evaluate(()=>classroom.call('device',{op:'passwordInfo'}))
   const remotePassword=await host.textContent('#internetPassword')
   assert(/^\d{10}$/.test(remotePassword))
   assert.equal(await host.textContent('#internetAddress'),url.origin)
   const wrongScope=connect('',localInfo.code)
   assert.equal(await wrongScope.closed,4003)
   assert.equal(wrongScope.messages.length,0)
   const viaPassword=connect('',remotePassword)
   for(let i=0;i<50&&!viaPassword.messages.length;i++)await host.waitForTimeout(30)
   assert.equal(viaPassword.messages[0]?.host,false)
   assert.equal(viaPassword.messages[0]?.type,'hello')
   viaPassword.ws.close(4004);await viaPassword.closed
   const session=connect(url.hash.slice(1))
   socket=session.ws
   await host.waitForFunction(()=>el('statusText').textContent.includes('2 台'))
   const until=async fn=>{for(let i=0;i<100;i++){if(fn())return;await host.waitForTimeout(30)}throw Error('Missing guest response')}
   await until(()=>session.messages.some(m=>m.type==='state'))
   assert.equal(session.messages[0].host,false)
   const course=session.messages.find(m=>m.type==='study').course
   socket.send(JSON.stringify({type:'study',action:'device',op:'internetStatus',request:'001',sessionId:course.id}))
   await until(()=>session.messages.some(m=>m.request==='001'&&m.error))
   const pg=session.messages.find(m=>m.type==='state').page
   socket.send(JSON.stringify({type:'note',page:pg.id,revision:pg.revision||0,text:'Test tablet'}))
   await host.waitForFunction(()=>page.chat[0]?.text==='Test tablet')
   assert.equal((await report()).state,'on')
  }
  const local=(await (await fetch(base+'/pair')).json())[0]?.link
  await host.click('#closeInternet')
  await host.waitForSelector('#openInternet:visible')
  assert.equal((await report()).state,'off')
  assert.equal(await host.innerText('#pairText'),'连接平板')
  assert.equal((await (await fetch(base+'/pair')).json())[0]?.link,local)
  if(guest)await guest.waitForFunction(()=>!ready)
  else assert.equal(socket.readyState,WebSocket.CLOSED)
  assert(await host.evaluate(()=>ready&&host))
  console.log(online?'ONLINE PASS':'REMOTE PASS')
 }catch(e){
  console.error('Failed',e.name,e.message.split(' at ')[0].split('\n')[0].replace(/https?:\S+/g,'[link]').slice(0,90),e.stack?.split('\n').find(x=>x.includes('remote-test.js')))
  throw e
 }finally{
  socket?.terminate()
  if(browser)await Promise.all(browser.contexts().map(c=>c.close().catch(()=>{})))
  server.kill()
  await browser?.close()
  clearTimeout(deadline)
 }
}
