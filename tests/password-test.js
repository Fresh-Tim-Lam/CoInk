const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'coink-pairing-'))
const port=20000+Math.floor(Math.random()*16000),base='http://127.0.0.1:'+port
async function start(){
 const server=spawn(process.execPath,['server.js'],{env:{...process.env,COINK_PORT:port,COINK_DATA_DIR:dir}})
 server.stderr.pipe(process.stderr)
 await once(server.stdout,'data')
 return server
}
async function stop(server){
 if(server.exitCode===null){server.kill();await once(server,'exit')}
}
;(async()=>{
 let server=await start(),browser
 try{
  browser=await chromium.launch({channel:'msedge'})
  const host=await browser.newPage({viewport:{width:936,height:901}})
  const guest=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820}})
  const errors=[]
  for(const p of [host,guest]){
   p.setDefaultTimeout(7500)
   p.on('pageerror',e=>{errors.push(e);console.log(e.message)})
  }
  const open=async()=>{
   await host.goto(base+'/?panel=pair')
   await host.waitForSelector('#localPair')
  }
  await open()
  const address=await host.textContent('#lanAddress'),code=await host.textContent('#lanPassword')
  assert.equal(new URL(address).port,String(port))
  assert(!address.includes('#')&&!address.includes('?'))
  assert(/^\d{8}$/.test(code))
  assert(await host.isHidden('#localQR img'))
  await host.screenshot({path:'screenshots/connection-settings.png',mask:[host.locator('#lanPassword')]})
  const gate=async()=>guest.waitForSelector('#passwordGate[open]')
  const submit=async password=>{
   await guest.fill('#boardPassword',password)
   await guest.tap('#joinButton')
  }
  const connected=async()=>{
   await guest.waitForFunction(()=>ready&&!host)
   assert(await guest.isHidden('#passwordGate'))
   assert.equal(new URL(guest.url()).hash,'')
   assert.equal(await guest.inputValue('#boardPassword'),'')
  }
  await guest.goto(address);await gate()
  assert(await guest.evaluate(()=>!ready&&!page&&!classroom.workspace()))
  await guest.waitForTimeout(340)
  await guest.screenshot({path:'screenshots/password-login.png'})
  await submit('invalid')
  await guest.waitForSelector('#passwordError:text("不正确")')
  assert(await guest.evaluate(()=>!ready&&!page))
  await submit(code);await connected()
  assert.equal(await guest.evaluate(()=>sessionStorage.length),0)
  assert(await guest.evaluate(()=>classroom.call('device',{op:'passwordInfo'}).then(()=>false,()=>true)))
  assert(await guest.evaluate(()=>classroom.call('device',{op:'passwordChange',password:null}).then(()=>false,()=>true)))
  await guest.evaluate(()=>ws.close(4000,'temporary interruption'))
  await guest.waitForFunction(()=>!ready)
  await connected()
  await host.click('#editPassword')
  const fixed='only-this-demo-笔记'
  await host.fill('#newPassword',fixed)
  await host.fill('#confirmPassword',fixed+'x')
  await host.click('#savePassword')
  await host.waitForSelector('#passwordStatus:text("不一致")')
  await host.fill('#confirmPassword',fixed)
  host.once('dialog',d=>d.accept())
  await host.click('#savePassword')
  await host.waitForSelector('#lanPassword.fixed')
  await gate()
  await submit(code)
  await guest.waitForSelector('#passwordError:text("不正确")')
  await submit(fixed);await connected()
  const file=path.join(dir,'lan-password.json')
  assert(!fs.readFileSync(file,'utf8').includes(fixed))
  assert(!fs.readFileSync(path.join(dir,'classroom.json'),'utf8').includes(fixed))
  await guest.goto('about:blank');await host.goto('about:blank')
  await stop(server);server=await start()
  await open()
  assert(await host.isVisible('#lanPassword.fixed'))
  await guest.goto(address);await gate()
  assert.equal(await guest.getAttribute('#boardPassword','inputmode'),'text')
  await submit(fixed);await connected()
  await guest.evaluate(()=>send({type:'note',text:'已连接测试画板'}))
  await host.waitForFunction(()=>page.chat[0]?.text==='已连接测试画板')
  host.once('dialog',d=>d.accept())
  await host.click('#resetPassword')
  await host.waitForSelector('#lanPassword:not(.fixed)')
  await gate()
  assert(!fs.existsSync(file))
  await submit(await host.textContent('#lanPassword'));await connected()
  assert.deepEqual(errors,[])
  console.log('PASSWORD PAIRING PASS',port)
 }finally{
  await browser?.close();await stop(server)
  fs.rmSync(dir,{force:true,recursive:true})
 }
})()
