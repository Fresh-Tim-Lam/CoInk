const bridge=require('./src/agent/bridge'),fs=require('fs')
const [action,...rest]=process.argv.slice(2)
const split=action==='worker'?rest.indexOf('--'):-1
const args=split<0?rest:rest.slice(0,split)
function arg(k){let i=args.indexOf('--'+k);return i<0?undefined:args[i+1]}
const print=data=>console.log(JSON.stringify(data))
async function main(){
 const opts={pageId:arg('page'),agent:arg('agent'),after:arg('after'),role:arg('role'),session:arg('session')||'main',id:arg('to')||arg('id'),messageId:arg('message'),timeout:arg('timeout'),key:arg('key')}
 if(arg('revision')!==undefined)opts.revision=Number(arg('revision'))
 if(args.includes('--queued')){
  if(!['take','reply'].includes(action)||!opts.id||!process.env.CODEX_THREAD_ID)throw Error('请在收到通知的 Codex 原会话中按编号领取或回复')
  const port=Number(arg('coink-port')||process.env.COINK_PORT||4786)
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('CoInk 端口无效')
  process.env.COINK_PORT=String(port)
  opts.queued=true
 }
 if(action==='standby'||action==='take'){
  if(!opts.agent&&!opts.queued)throw Error('请用 --agent 指定收件人')
  opts.bound=args.includes('--bound')
  if(action==='standby')opts.timeout??=1800
  return print(await bridge(action,opts))
 }
 if(action==='worker')return require('./src/agent/worker')(opts,split<0?[]:rest.slice(split+1),print)
 if(action==='board'){
  const result=await bridge('board',opts)
  const location=arg('out')||require('path').join(process.env.COINK_DATA_DIR||require('path').join(__dirname,'data-'+Number(process.env.COINK_PORT||4786)),'board-'+require('crypto').randomUUID()+'.png')
  if(!/\.png$/i.test(location))throw Error('输出文件必须是 PNG')
  fs.writeFileSync(location,Buffer.from(result.png,'base64'),{flag:'wx'})
  delete result.png
  return print({...result,path:require('path').resolve(location)})
 }
 if(action==='point'){
  const file=arg('file')&&JSON.parse(fs.readFileSync(arg('file'),'utf8').replace(/^\uFEFF/,''))
  opts.pageId??=file?.pageId
  opts.revision=Number(arg('revision')??file?.revision)
  opts.points=file?.points??[[Number(arg('x')),Number(arg('y'))]]
  return print(await bridge(action,opts))
 }
 if(action==='draw'){
  const body=JSON.parse(fs.readFileSync(arg('file')||0,'utf8').replace(/^\uFEFF/,''))
  opts.shapes=body.shapes;opts.label=body.label
  opts.pageId??=body.pageId;opts.key??=body.key;opts.revision??=body.revision
 }
 if(action==='import'){
  const messages=JSON.parse(fs.readFileSync(arg('file'),'utf8').replace(/^\uFEFF/,''))
  if(!Array.isArray(messages)||!messages.length||!messages.every(m=>m&&['user','assistant'].includes(m.role)&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=250000))throw Error('请提供公开问答数组，每条含 role 和 text')
  let added=0
  for(const [i,m] of messages.entries()){
   const key='sync-'+(m.role==='user'?'user':'agent')+'-'+require('crypto').createHash('sha256').update(JSON.stringify([i,m.text])).digest('hex')
   if(!(await bridge('push',{...opts,key,role:m.role,text:m.text})).duplicate)added++
  }
  return print({added,session:opts.session})
 }
 if(action==='push'||action==='reply'){
  opts.text=arg('file')?fs.readFileSync(arg('file'),'utf8'):arg('text')??fs.readFileSync(0,'utf8')
 }
 if(action==='watch'||action==='forward')return require('./src/agent/thread')(action,{...opts,thread:args.includes('--current')?process.env.CODEX_THREAD_ID:arg('thread'),probe:args.includes('--probe'),confirm:args.includes('--confirm'),once:args.includes('--once')},print)
 if(['draw','withdraw','join','history','status','push','inbox','next','listen','resolve','read','peek','reply','wait'].includes(action))return print(await bridge(action,opts))
 require('./src/agent/legacy-agent')
}
main().catch(e=>{console.error(JSON.stringify({error:e.message}));process.exitCode=1})
