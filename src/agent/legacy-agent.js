const WebSocket=require('ws')
const port=process.env.COINK_PORT||4786,origin='http://127.0.0.1:'+port
const socket=new WebSocket('ws://127.0.0.1:'+port,{origin})
const text=process.argv.slice(2).join(' ')
let sent=false
socket.on('open',()=>socket.send(JSON.stringify({type:'hello'})))
socket.on('message',async data=>{
 const m=JSON.parse(data)
 if(m.type!=='state')return
 if(sent){socket.close();return}
 sent=true
 if(text)socket.send(JSON.stringify({type:'agent',page:m.page.id,text}))
 else{
  const result=await fetch(origin+'/snapshot')
  const path=(process.env.COINK_DATA_DIR||__dirname+'/../../data-'+port)+'/agent.png'
  require('fs').writeFileSync(path,Buffer.from(await result.arrayBuffer()))
  console.log(path, '第'+(m.index+1)+'页',JSON.stringify(m.page.chat.slice(-6)))
  socket.close()
 }
})
socket.on('error',()=>{console.error('请先启动 CoInk');process.exitCode=1})
