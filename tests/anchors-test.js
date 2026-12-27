const {chromium}=require('playwright-core')
const {spawn}=require('child_process')
const fs=require('fs'),assert=require('assert/strict')
const dir=fs.mkdtempSync(require('path').join(require('os').tmpdir(),'coink-anchors-'))
const port=20000+Math.floor(Math.random()*35000),base='http://127.0.0.1:'+port
const env={...process.env,COINK_PORT:String(port),COINK_DATA_DIR:dir}
async function agent(action,args={}){
 const result=await fetch(base+'/bridge',{method:'POST',headers:{'X-CoInk':'agent'},body:JSON.stringify({action,agent:'设计搭档',session:'main',...args})})
 const data=await result.json()
 if(data.error)throw Error(data.error)
 return data
}
;(async()=>{
 const server=spawn(process.execPath,['server.js'],{env,stdio:'inherit'})
 let browser
 try{
  browser=await chromium.launch({channel:'msedge'})
  const host=await browser.newPage({viewport:{width:936,height:901}})
  const guest=await browser.newPage({viewport:{width:1180,height:820},hasTouch:true})
  const errors=[]
  for(const p of [host,guest]){p.setDefaultTimeout(6000);p.on('pageerror',e=>{errors.push(e);console.log(e)})}
  await host.goto(base);await host.waitForFunction(()=>ready)
  await host.click('#pair');await host.waitForSelector('#pairDialog[open]')
  const url=await host.textContent('#pairDialog a')
  await host.click('#dismiss')
  guest.on('requestfailed',req=>console.log('failed',new URL(req.url()).pathname,req.failure().errorText))
  await guest.goto(url)
  await guest.waitForSelector('#status.ok',{timeout:12000})
  await guest.waitForFunction(()=>ready)
  await agent('join')

  const text='## 时间反转与平移\n\n原始信号从第 0 格开始，在第 2 格结束。\n\n先左右翻转，再向右平移 3 格。\n\n$$y(t)=x(3-t)$$\n\n检查 $2$ 个端点的位置，比较斜率的变化。'
  const source=await agent('push',{key:'origin',text})
  await host.waitForSelector('.lessonBlock')
  const wait=ms=>host.waitForTimeout(ms)
  const center=async(p,sel)=>{const b=await p.locator(sel).first().boundingBox();return [b.x+b.width/2,b.y+b.height/2]}
  const snapshot=label=>host.screenshot({path:'screenshots/'+label+'.png'})
  const pg=(await agent('board')).pageId
  const shapes=[
   {type:'text',x:300,y:355,text:'x(t)'},{type:'text',x:930,y:355,text:'x(3−t)'},
   {type:'arrow',from:[190,670],to:[690,670]},
   {type:'arrow',from:[840,670],to:[1340,670]},
   {type:'line',from:[240,420],to:[240,700]},
   {type:'line',from:[890,420],to:[890,700]},
   {type:'text',x:230,y:730,text:'0'},{type:'text',x:550,y:730,text:'2'},
   {type:'text',x:990,y:730,text:'1'},{type:'text',x:1310,y:730,text:'3'},
   {type:'stroke',color:'#243632',width:7,points:[[240,670],[560,420],[560,420],[560,670]]},
   {type:'stroke',color:'#4477da',width:7,points:[[1000,670],[1000,420],[1000,420],[1320,670]]}
  ]
  await agent('draw',{pageId:pg,key:'signals',shapes})
  await host.waitForFunction(()=>page.items.length>10)
  const pos=async(x,y)=>{
   const b=await host.locator('canvas').boundingBox()
   return [b.x+x*b.width/1600,b.y+y*b.height/1100]
  }
  const stroke=async(points)=>{
   const mouse=host.mouse
   await mouse.move(...await pos(...points[0]));await mouse.down()
   for(const pt of points.slice(1))await mouse.move(...await pos(...pt),{steps:8})
   await mouse.up()
  }
  const loop=async(x1,y1,x2,y2)=>{
   await stroke([[x1+50,y1],[x2-40,y1-8],[x2,y1+30],[x2+10,y2-50],[x2-40,y2],[x1+20,y2+10],[x1,y2-10],[x1,y1+30],[x1+50,y1]])
   await host.waitForSelector('#inkTools:visible')
  }
  const drag=async(a,b)=>{
   await host.mouse.move(...a);await host.mouse.down()
   await wait(540)
   if(a[0]>330)assert((await host.locator('#inkTools').boundingBox()).width<26)
   await host.mouse.move(...b,{steps:18});await wait(100)
   await host.mouse.up();await wait(850)
  }
  const rangeEnds=(p,paragraph,start,end)=>p.locator('.lessonBlock p').nth(paragraph).evaluate((n,[a,b])=>{
   function at(node,i){
    const r=new Range()
    r.setStart(node,i);r.collapse(true)
    const box=r.getBoundingClientRect()
    return [box.x,box.y+box.height/2]
   }
   return [at(n.firstChild,a),at(n.lastChild,b<0?n.lastChild.length+b:b)]
  },[start,end])
  const sweep=async([a,b])=>{
   await host.mouse.move(...a);await host.mouse.down();await host.mouse.move(...b,{steps:15});await host.mouse.up()
   await host.waitForSelector('#messageTools')
  }
  assert.equal(await host.innerText('#anchorList'),'锚点')
  assert.equal(await host.innerText('#lasso'),'选取笔')
  await host.click('#anchorList')
  await host.waitForSelector('#startAnchoring')
  await host.click('#startAnchoring')
  await host.waitForSelector('#anchorGuide')
  await host.waitForFunction(()=>tool==='lasso'&&classroom.reading())
  // Plain DOM offsets must survive serializing the nested math as LaTeX.
  await sweep(await rangeEnds(host,2,1,4))
  await host.waitForFunction(()=>[...CSS.highlights.get('picked-text')][0].toString()===getSelection().toString())
  await host.click('#messageTools .closeBar')
  await sweep(await rangeEnds(host,1,1,-1))
  await host.click('#messageTools .aGrip')
  await host.waitForSelector('.aPin.message')
  assert.equal((await agent('board')).pageId,pg)
  await loop(135,250,1430,810)
  await host.waitForSelector('#matchPicks:enabled')
  await host.evaluate(()=>{el('toast').hidden=true;el('unread').hidden=true})
  await snapshot('anchors')
  const original=await host.evaluate(()=>page.items)
  const hold=await center(host,'#deleteInk'),target=await center(host,'.aPin.message')
  await drag(hold,await pos(850,900))
  assert.deepEqual(await host.evaluate(()=>page.items),original)
  assert.equal(await host.evaluate(()=>classroom.workspace().pairs.length),0)
  await drag(hold,target)
  await guest.waitForFunction(()=>classroom.workspace().pairs?.length===1)
  const data=(await agent('board')).anchors[0]
  assert.equal(data.linked[0].sourceMessageId,source.messageId)
  assert.equal(data.linked[0].quotedMarkdown,'左右翻转，再向右平移 3 格')
  assert.equal((await agent('inbox')).submissions.length,0)
  await snapshot('paired')
  const before=data.points
  await host.click('.aPin.ink')
  await host.click('#anchorPop button:text("选取")')
  await host.waitForSelector('#inkTools')
  await stroke([[850,550],[900,640]])
  await guest.waitForFunction(x=>classroom.workspace().anchors.find(a=>a.kind==='ink').points[0][0]>x+40,before[0][0])
  const moved=(await agent('board')).anchors[0].points
  await host.click('#undo')
  await guest.waitForFunction(x=>classroom.workspace().anchors.find(a=>a.kind==='ink').points[0][0]===x,before[0][0])
  await host.click('#redo')
  await guest.waitForFunction(x=>classroom.workspace().anchors.find(a=>a.kind==='ink').points[0][0]===x,moved[0][0])
  await loop(180,375,795,886)
  await stroke([[460,560],[530,490]])
  await guest.waitForFunction(p=>page.items[0].p[0][0]>p+55,original[0].p[0][0]+50)
  assert.deepEqual((await agent('board')).anchors[0].points,moved)
  await host.click('#inkTools .closeBar')
  await host.click('.aPin.ink')
  await host.click('#anchorPop button:text("发送选区")')
  await host.waitForSelector('.regionImage')
  await host.fill('#anchorsContent textarea','帮我看看这两张图')
  await host.click('#anchorsContent button.primary')
  await host.waitForSelector('#anchorsDialog',{state:'hidden'})
  const sub=await agent('read',{id:(await agent('inbox')).submissions[0].submissionId})
  assert.equal(sub.region.id,data.id)
  assert.equal(sub.sources[0].quotedMarkdown,data.linked[0].quotedMarkdown)
  const image=fs.readFileSync(sub.pages[0].path)
  assert(image.readUInt32BE(16)<1600&&image.readUInt32BE(20)<1100)
  await agent('push',{text:'补充\n\n'+('这是额外的说明。\n\n').repeat(40),key:'scroll'})
  await host.waitForFunction(()=>classroom.workspace().messages.length===2)
  await host.evaluate(()=>{el('stream').scrollTop=440})
  await host.waitForSelector('#edgePin:visible')
  // A new gesture takes control without an automatic snap to the old target.
  await host.click('#edgePin')
  await host.waitForFunction(()=>el('stream').scrollTop<430&&el('stream').scrollTop>100)
  const interrupted=await host.evaluate(()=>{
   const stream=el('stream')
   stream.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}))
   return stream.scrollTop
  })
  await wait(640)
  assert.equal(await host.evaluate(()=>el('stream').scrollTop),interrupted)
  await host.evaluate(()=>{
   const stream=el('stream')
   stream.scrollTop=440
   window.travelSamples=[stream.scrollTop]
   stream.addEventListener('scroll',()=>travelSamples.push(stream.scrollTop))
  })
  await host.waitForSelector('#edgePin:visible')
  await host.click('#edgePin')
  await host.waitForFunction(()=>CSS.highlights.get('origin-text')?.size===1)
  const samples=await host.evaluate(()=>window.travelSamples)
  assert(new Set(samples).size>=5,'Expected intermediate positions on the way to the quote')
  assert(samples.every((y,i)=>!i||y<=samples[i-1]),'The arrow must not overshoot and jump back')
  assert(samples.at(-1)<80)
  console.log('SCROLL PASS',samples.length,'samples, stopped at',interrupted)
  await host.waitForSelector('.aPin.message:visible')
  await host.click('.aPin.message')
  await host.click('#anchorPop [title=解除关联]')
  await guest.waitForFunction(()=>!classroom.workspace().pairs.length)
  await host.goto(base+'/#anchors')
  await host.waitForFunction(()=>ready&&tool==='lasso'&&classroom.workspace().anchors.length===2)
  await host.setViewportSize({width:820,height:1180})
  await host.waitForFunction(()=>classroom.reading()&&getComputedStyle(el('classroom')).position==='relative')
  await host.setViewportSize({width:936,height:901})
  await host.reload()
  await host.waitForFunction(()=>ready&&classroom.workspace().anchors.length===2)
  await host.click('#anchorList')
  await host.locator('#anchorsContent .aRow').filter({hasText:'翻转'}).first().click()
  await host.waitForSelector('.aPin.message:visible')
  await host.click('.aPin.message')
  await host.click('#anchorPop button:text-is("关联")')
  await host.locator('#anchorsContent .aRow').first().click()
  await guest.waitForFunction(()=>classroom.workspace().pairs.length===1)
  await host.click('#add')
  await host.waitForFunction(id=>page.id!==id,pg)
  await require('./visit')(guest,host)
  await guest.waitForFunction(id=>page.id!==id,pg)
  await host.click('#anchorList')
  await host.locator('#anchorsContent .aRow').filter({hasText:'画板'}).first().click()
  await host.waitForFunction(id=>page.id===id,pg)
  await require('./visit')(guest,host)
  await guest.waitForFunction(id=>page.id===id,pg)
  await guest.setViewportSize({width:820,height:1180})
  await guest.tap('#lasso')
  await guest.tap('#anchorList')
  await guest.locator('#anchorsContent .aRow').filter({hasText:'翻转'}).first().tap()
  await guest.tap('.lessonBlock .formula >> nth=0')
  await guest.waitForSelector('#messageTools')
  const client=await guest.context().newCDPSession(guest)
  const touch=(type,p)=>client.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:p?[{x:p[0],y:p[1],id:8}]:[]})
  const canvasBox=await guest.locator('canvas').boundingBox()
  const gp=(x,y)=>[canvasBox.x+x*canvasBox.width,canvasBox.y+y*canvasBox.height]
  const pen=(type,q)=>client.send('Input.dispatchMouseEvent',{type:'mouse'+type,x:q[0],y:q[1],pointerType:'pen',button:'left',buttons:type==='Released'?0:1,force:.6})
  const oval=Array.from({length:56},(_,i)=>gp(.715+.205*Math.cos(2*Math.PI*i/55),.56+.3*Math.sin(2*Math.PI*i/55)))
  await pen('Pressed',oval[0])
  for(const p of oval.slice(1))await pen('Moved',p)
  await pen('Released',oval.at(-1))
  await guest.waitForSelector('#inkTools')
  await guest.waitForSelector('#matchPicks:enabled')
  await wait(250)
  await guest.screenshot({path:'screenshots/anchor-portrait.png'})
  const targetInk=await center(guest,'#inkTools .aGrip')
  const fromText=await center(guest,'#copyText')
  await touch('Start',fromText);await wait(580)
  assert((await guest.locator('#messageTools').boundingBox()).width<29)
  for(let i=1;i<=16;i++){
   await touch('Move',fromText.map((n,j)=>n+(targetInk[j]-n)*i/16))
   if(i===9){await wait(110);await guest.screenshot({path:'screenshots/anchor-flight.png'})}
  }
  await wait(150);await touch('End')
  await host.waitForFunction(()=>classroom.workspace().pairs.length===2)
  await guest.waitForFunction(()=>!document.body.classList.contains('pairing'))
  assert.equal((await agent('board')).anchors.length,2)
  assert.equal((await agent('board')).anchors[1].linked[0].quotedLatex,'y(t)=x(3-t)')
  await guest.tap('#anchorList')
  assert.equal(await guest.locator('#anchorsContent .aRow').count(),4)
  await guest.tap('#closeAnchors')
  await guest.tap('#pen')
  await guest.tap('#sidebarToggle')
  await host.click('#lasso')
  await loop(150,200,1490,900)
  const count=await host.evaluate(()=>page.items.length)
  await host.click('#copyInk')
  await guest.waitForFunction(n=>page.items.length===n*2,count)
  await host.click('#deleteInk')
  await guest.waitForFunction(n=>page.items.length===n,count)
  await host.click('#undo');await guest.waitForFunction(n=>page.items.length===n*2,count)
  await host.click('#undo');await guest.waitForFunction(n=>page.items.length===n,count)
  await loop(130,200,1490,950)
  const corner=await host.evaluate(()=>InkGeometry.bounds(lasso.draft().points))
  const prior=(await agent('board')).anchors[0].points
  await stroke([[corner.r,corner.b],[corner.r-180,corner.b-100]])
  await host.waitForFunction(x=>classroom.workspace().anchors.find(a=>a.kind==='ink').points[1][0]<x,prior[1][0])
  await host.click('#undo')
  await host.waitForFunction(x=>classroom.workspace().anchors.find(a=>a.kind==='ink').points[1][0]===x,prior[1][0])
  await guest.tap('#lasso')
  await guest.tap('#anchorList')
  await guest.locator('#anchorsContent .aRow').filter({hasText:'翻转'}).first().tap()
  await guest.waitForSelector('.aPin.message')
  const [begin,end]=await rangeEnds(guest,2,1,4)
  for(const device of ['pen','touch']){
   const input=device==='pen'?(t,q)=>pen({Start:'Pressed',Move:'Moved',End:'Released'}[t],q):touch
   await input('Start',begin)
   for(let i=1;i<=15;i++)await input('Move',begin.map((v,j)=>v+(end[j]-v)*i/15))
   await input('End',device==='pen'?end:undefined)
   await guest.waitForSelector('#messageTools')
   const selected=await guest.evaluate(()=>[...CSS.highlights.get('picked-text')][0].toString())
   assert(selected.startsWith('查')&&selected.includes('2')&&selected.endsWith('端点')&&!selected.includes('斜率'),selected)
   if(device==='pen')await guest.tap('#messageTools .closeBar')
  }
  await guest.tap('#stylus')
  await guest.waitForFunction(()=>document.querySelector('#stylus span').textContent==='单指移动')
  await guest.tap('#stylus')
  await guest.waitForFunction(()=>document.querySelector('#stylus span').textContent==='单指圈选')
  await pen('Pressed',oval[0])
  for(const p of oval.slice(1))await pen('Moved',p)
  await pen('Released',oval.at(-1))
  await guest.tap('#matchPicks')
  await host.waitForFunction(()=>classroom.workspace().pairs.length===3)
  assert(await host.evaluate(()=>classroom.workspace().anchors.some(a=>a.quotedMarkdown?.includes('$2$')&&a.sourceRange&&a.quotedMarkdown.startsWith('查'))))
  assert.deepEqual(errors,[])
  console.log('ANCHORS PASS',port)
 }finally{await browser?.close();server.kill()}
})()
