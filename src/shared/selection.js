// Shared by the browser's lasso and the server's region membership checks.
const InkGeometry=(()=>{
 function bounds(points){
  let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity
  for(const [u,v] of points){x=Math.min(x,u);y=Math.min(y,v);r=Math.max(r,u);b=Math.max(b,v)}
  return {x,y,r,b,w:r-x,h:b-y}
 }
 function inside(poly,[x,y]){
  let on=false
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
   const [a,b]=poly[j],[c,d]=poly[i]
   if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)on=!on
  }
  return on
 }
 const side=([ax,ay],[bx,by],[cx,cy])=>(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
 function crosses(a,b,c,d){
  if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.max(c[0],d[0])<Math.min(a[0],b[0])||
     Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.max(c[1],d[1])<Math.min(a[1],b[1]))return false
  return side(a,b,c)*side(a,b,d)<=0&&side(c,d,a)*side(c,d,b)<=0
 }
 function textBox(item){
  const [[x,y]]=item.p,scale=item.textScale||1,lines=item.text.split('\n')
  const width=Math.max(...lines.map(line=>Array.from(line).reduce((n,c)=>n+(c.charCodeAt(0)>255?26:14),0)))*scale
  const l=x,t=y-25*scale,r=x+width,b=y+(lines.length*32-26)*scale
  return [[l,t],[r,t],[r,b],[l,b],[l,t]]
 }
 function select(items,poly){
  const region=bounds(poly)
  return items.filter(s=>{
   const text=s.type==='text',p=text?textBox(s):s.p,box=bounds(p)
   if(box.x>region.r||box.r<region.x||box.y>region.b||box.b<region.y)return false
   if(inside(poly,p[0])||text&&inside(p,poly[0]))return true
   // Catch segments whose endpoints both lie outside the lasso.
   for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const a=poly[i],b=poly[j]
    if(Math.min(a[0],b[0])>box.r||Math.max(a[0],b[0])<box.x||Math.min(a[1],b[1])>box.b||Math.max(a[1],b[1])<box.y)continue
    for(let k=1;k<p.length;k++)if(crosses(a,b,p[k-1],p[k]))return true
   }
   return false
  })
 }
 function map(points,{x,y,k}){
  return points.map(([a,b,...rest])=>[a*k+x,b*k+y,...rest])
 }
 function transform(s,m){
  const out={...s,p:map(s.p,m)}
  if(s.type==='text')out.textScale=(s.textScale||1)*m.k
  else out.width*=m.k
  return out
 }
 return {bounds,inside,select,map,transform,textBox}
})()
if(typeof module!=='undefined')module.exports=InkGeometry
