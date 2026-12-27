function startPairing(){
 const dialog=el('pairDialog'),network=el('pairNetwork'),provider=el('internetProvider')
 const info=el('internetInfo'),start=el('openInternet'),stop=el('closeInternet')
 const image=el('internetQR'),copy=el('copyInternet'),address=el('internetAddress')
 let timer,revision=0,busy=false,link='',useInternet=false,enabled=false
 function showNetwork(remote){
  useInternet=remote
  el('localTab').setAttribute('aria-pressed',String(!remote))
  el('internetTab').setAttribute('aria-pressed',String(remote))
  el('localPair').hidden=remote
  el('internetPair').hidden=!remote
 }
 function clearInvite(){
  link=''
  image.removeAttribute('src')
  address.textContent='';el('internetPassword').textContent=''
  el('internetInvite').hidden=true
 }
 function mark(open){
  enabled=!!open
  el('pair').classList.toggle('sharing',enabled)
  el('pairText').textContent=enabled?'外网已开':'连接平板'
 }
 function render(data){
  const online=data.state==='on',waiting=data.state==='starting'
  if(data.provider)provider.value=data.provider
  provider.disabled=waiting||online
  start.hidden=waiting||online
  stop.hidden=!(waiting||online)
  stop.textContent=waiting?'取消连接':'关闭外网'
  info.classList.toggle('warning',!!data.error)
  mark(online)
  description()
  if(!online){
   clearInvite()
   info.textContent=waiting?'正在申请临时地址，最多等候 45 秒…':data.error||''
   return
  }
  if(link!==data.link){
   link=data.link
   image.src=data.qr
   address.textContent=new URL(link).origin
   el('internetPassword').textContent=data.password
  }
  el('internetInvite').hidden=false
  const end=new Date(data.expiresAt)
  const when=(end.toDateString()===new Date().toDateString()?'今天':'明天')+end.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})
  info.textContent='在平板打开外网地址，输入本次密码。'+when+' 前有效。'+(data.provider==='pinggy'?'核对网址后点「Enter site」。如仍停在确认页，请重新打开完整链接。':'')
 }
 function description(){
  el('relayDetails').textContent=provider.value==='pinggy'?'Pinggy 免费线路每次最长 60 分钟。':'CoInk 会在 12 小时后关闭 Cloudflare 临时线路，服务可能提前中断。'
 }
 async function control(op='internetStatus'){
  if(!dialog.open||!useInternet||!host||busy)return
  const token=++revision
  clearTimeout(timer)
  busy=true
  if(op!=='internetStatus'){start.disabled=stop.disabled=true;info.textContent='正在处理…'}
  let delay=4000
  try{
   const {internet}=await classroom.call('device',{op,provider:provider.value})
   if(token!==revision||!dialog.open)return
   render(internet)
   if(internet.state==='starting')delay=1100
  }catch(e){
   if(token!==revision)return
   info.textContent=e.message
   clearInvite()
  }finally{
   if(token===revision){
    busy=false;start.disabled=stop.disabled=false
    if(useInternet&&dialog.open)timer=setTimeout(()=>control(),delay)
   }
  }
 }
 function tab(remote){
  showNetwork(remote)
  clearTimeout(timer)
  if(remote)control()
 }
 const local=el('localPair'),localImage=local.querySelector('img'),localLink=local.querySelector('a')
 const editor=el('passwordSettings'),feedback=el('passwordStatus')
 let custom=false,saving=false
 function message(text='',warning=false){
  feedback.textContent=text
  feedback.classList.toggle('warning',warning)
 }
 function edit(open){
  editor.reset();editor.hidden=!open
  el('editPassword').parentElement.hidden=open
  if(open){el('localQR').open=false;el('newPassword').focus()}
 }
 function displayPassword(data){
  custom=data.custom
  el('lanMode').textContent=custom?'固定密码':'临时密码 · 服务重启后更换'
  el('lanPassword').textContent=custom?'已设置，重启后仍有效':data.code
  el('lanPassword').classList.toggle('fixed',custom)
  el('editPassword').lastChild.textContent=custom?'修改固定密码':'设置固定密码'
  el('resetPassword').textContent=custom?'改用临时密码':'更换临时密码'
 }
 async function loadLocal(){
  const [pairs,info]=await Promise.all([
   fetch('/pair').then(r=>r.json()),classroom.call('device',{op:'passwordInfo'})
  ])
  const previous=network.selectedOptions[0]?.text
  network.replaceChildren(...pairs.map(({link},i)=>new Option(new URL(link).hostname,i)))
  const same=Array.from(network.options).find(o=>o.text===previous)
  if(same)network.value=same.value
  network.hidden=pairs.length<2
  el('localTab').disabled=!pairs.length
  network.onchange=()=>{
   const p=pairs[network.value]
   if(!p)return
   localImage.src=p.qr;localLink.textContent=p.link
   el('lanAddress').textContent=new URL(p.link).origin
  }
  network.onchange()
  displayPassword(info)
 }
 async function open(){
  if(!host||!ready)return
  try{await loadLocal()}catch(e){toast(e.message);return}
  message();edit(false)
  dialog.showModal()
  tab(enabled||!network.options.length||useInternet)
 }
 async function change(password){
  if(saving)return
  saving=el('savePassword').disabled=el('resetPassword').disabled=true
  message('正在更新…')
  try{
   const info=await classroom.call('device',{op:'passwordChange',password})
   displayPassword(info);edit(false)
   await loadLocal()
   message(info.custom?'固定密码已保存。请用新密码连接。':'临时密码已更新。')
  }catch(e){message(e.message,true)}
  finally{saving=el('savePassword').disabled=el('resetPassword').disabled=false}
 }
 el('editPassword').onclick=()=>{message();edit(true)}
 el('cancelPassword').onclick=()=>{message();edit(false)}
 el('resetPassword').onclick=()=>{
  if(confirm((custom?'移除固定密码，改用临时密码？':'更换临时密码？')+'局域网平板将断开，免密链接也会更换。'))change(null)
 }
 editor.onsubmit=e=>{
  e.preventDefault()
  const value=el('newPassword').value
  if(value!==el('confirmPassword').value)return message('两次输入的密码不一致。',true)
  if(confirm('保存新密码并断开已连接的局域网平板？'))change(value)
 }
 el('copyAddress').onclick=async()=>{
  const url=el('lanAddress').textContent
  try{await navigator.clipboard.writeText(url);message('短地址已复制，不含密码。')}
  catch{prompt('复制平板访问地址',url)}
 }
 el('pair').onclick=open
 el('localTab').onclick=()=>tab(false)
 el('internetTab').onclick=()=>tab(true)
 provider.onchange=description
 start.onclick=()=>control('internetStart')
 stop.onclick=()=>control('internetStop')
 copy.onclick=async()=>{
  if(!link)return
  try{
   await navigator.clipboard.writeText(link)
   copy.textContent='已复制'
   setTimeout(()=>copy.textContent='复制免密链接',1800)
  }catch{prompt('请私下传给自己的平板',link)}
 }
 el('dismiss').onclick=()=>dialog.close()
 dialog.onclose=()=>{
  revision++;busy=false;useInternet=false
  start.disabled=stop.disabled=false
  clearTimeout(timer);clearInvite()
  info.textContent='';editor.reset()
  el('localQR').open=el('remoteQR').open=false
  el('lanPassword').textContent='';localLink.textContent=''
  localImage.removeAttribute('src')
 }
 function fromLink(){
  if(host&&ready&&location.search==='?panel=pair'){
   history.replaceState(null,'',location.pathname)
   open();return
  }
  if(host&&ready&&(location.hash==='#internet'||location.search==='?panel=internet')){
   history.replaceState(null,'',location.pathname)
   useInternet=true
   open()
  }
 }
 window.addEventListener('hashchange',fromLink)
 return {
  refresh(){if(dialog.open)loadLocal().catch(e=>message(e.message,true))},
  update(open){mark(host&&open);fromLink()}
 }
}

function startPasswordGate(onSubmit){
 const dialog=el('passwordGate'),form=el('joinBoard'),input=el('boardPassword')
 const send=el('joinButton'),error=el('passwordError'),help=el('gateHelp')
 const toggle=el('showPassword')
 const brand=el('passwordGate').querySelector('.gateBrand')
 brand.append(document.querySelector('header strong svg').cloneNode(true),'CoInk')
 el('gateHost').querySelector('span').textContent=location.host
 let interval
 function reveal(show){
  input.type=show?'text':'password'
  toggle.title=show?'隐藏密码':'显示密码'
  toggle.setAttribute('aria-label',toggle.title)
  icon(toggle.querySelector('i'),show?'eye-off':'eye')
 }
 toggle.onclick=()=>{reveal(input.type==='password');input.focus()}
 dialog.oncancel=e=>e.preventDefault()
 function reset(){
  clearInterval(interval);input.value='';send.disabled=false;send.textContent='连接画板'
  error.textContent='';reveal(false)
 }
 function show(reason,wasConnected){
  reset()
  let details={}
  try{details=JSON.parse(reason)}catch{}
  const remote=location.protocol==='https:',fixed=details.kind==='custom'
  const type=remote?'外网密码':fixed?'固定密码':'临时密码'
  form.hidden=reason==='ended'
  input.inputMode=fixed?'text':'numeric'
  input.placeholder=fixed?'输入固定密码':remote?'输入 10 位外网密码':'输入 8 位临时密码'
  form.querySelector('label').textContent=type
  help.textContent=remote?'请使用电脑「连接平板 → 外网连接」中的本次外网密码。':'请在电脑「连接平板 → 局域网」查看或设置密码。局域网使用 HTTP，请仅在可信网络连接。'
  if(reason==='ended')help.textContent='外网连接已结束，请使用电脑「连接平板」中的新地址。'
  if(details.wrong)error.textContent='密码不正确，请重新输入。'
  else if(reason==='unavailable')error.textContent='暂时无法验证密码，请稍后再试。'
  else if(wasConnected)error.textContent='上次连接已结束，请重新输入密码。'
  else if(location.hash)error.textContent='免密链接已失效，可以改用密码连接。'
  if(location.hash)history.replaceState(null,'',location.pathname)
  if(details.retry){
   const until=Date.now()+details.retry*1000
   const tick=()=>{
    const seconds=Math.ceil((until-Date.now())/1000)
    if(seconds<=0){clearInterval(interval);error.textContent='';send.disabled=false;return}
    error.textContent='请求较多，请在 '+seconds+' 秒后重试。';send.disabled=true
   }
   interval=setInterval(tick,500);tick()
  }
  if(!dialog.open){
   for(const other of document.querySelectorAll('dialog[open]'))other.close()
   dialog.showModal()
  }
  input.focus({preventScroll:true})
 }
 form.onsubmit=e=>{
  e.preventDefault()
  if(!input.value||send.disabled)return
  send.disabled=true;send.textContent='正在连接…';error.textContent=''
  const password=input.value;input.value='';reveal(false);onSubmit(password)
 }
 return {show,close(){reset();dialog.close()},failed(){
  if(!dialog.open)return false
  reset();error.textContent='连接中断，请检查电脑服务和网络后重试。';return true
 }}
}
