function draw(c,s,from=0,until=s.p.length){
 c.save()
 c.strokeStyle=c.fillStyle=s.color
 c.lineCap=c.lineJoin='round'
 if(s.type==='text'){
  const scale=s.textScale||1
  c.font=(26*scale)+'px "Microsoft YaHei",sans-serif'
  s.text.split('\n').forEach((line,i)=>c.fillText(line,s.p[0][0],s.p[0][1]+32*scale*i))
 }else{
  let p=s.p
  for(let i=from;i<until;i++){
   let a=p[i-1]||p[i], b=p[i], d=p[i+1]||b
   c.lineWidth=s.width*b[2]
   c.beginPath()
   c.moveTo((a[0]+b[0])/2,(a[1]+b[1])/2)
   c.quadraticCurveTo(b[0],b[1],(d[0]+b[0])/2+.001,(d[1]+b[1])/2)
   c.stroke()
  }
 }
 c.restore()
}
function visibleItems(pg){
 if(!pg.art?.length)return pg.items
 const hidden=new Set(pg.art.filter(a=>a.withdrawn).map(a=>a.id))
 return pg.items.filter(s=>!hidden.has(s.artId))
}
if(typeof module!=='undefined')module.exports=Object.assign(draw,{visibleItems})
