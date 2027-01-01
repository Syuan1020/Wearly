'use strict';
(()=>{
const view=$('meshView'),ctx=view.getContext('2d'),W=view.width,H=view.height
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x))
const depth=new Float32Array(W*H)
const cache=new Map()
let fabrics={},pending=0,scene=[]
function sample(g){
 const c=g.pic,d=c.getContext('2d').getImageData(0,0,c.width,c.height)
 let r=0,b=0,a=0,n=0
 for(let j=0;j<d.data.length;j+=4*Math.max(1,Math.floor(c.width*c.height/12000))){
  if(d.data[j+3]<175)continue
  r+=d.data[j];a+=d.data[j+1];b+=d.data[j+2];n++
 }
 const color=n?[r/n,a/n,b/n]:[125,134,129]
 return {d,color,rows:tailoring.tones(d,color),name:g.i.name,sx:g.sx/100,sy:g.sy/100}
}
// Forward kinematics in model coordinates. Apply joint rotations to copies of the
// relaxed cloth so the cached rest state and material coordinates never drift.
const axes=['Raise','Bend','Swing','Knee']
const poses={Rest:[[0,0,0,0],[0,0,0,0]],Walk:[[4,13,18,8],[4,35,-10,20]],Reach:[[51,7,0,0],[51,7,0,0]],Flex:[[12,90,0,0],[12,90,0,0]]}
let angles=poses.Rest.map(a=>a.slice())
function poseControls(){
 const side=$('poseSide').value
 axes.forEach((axis,i)=>{
  const value=angles[side==='right'?1:0][i]
  $('pose'+axis).value=value
  $('read'+axis).textContent=side==='both'&&angles[0][i]!==angles[1][i]?angles[0][i]+'° / '+angles[1][i]+'°':value+'°'
 })
}
function setPose(name){
 angles=poses[name].map(a=>a.slice())
 $('poseSide').value='both';poseControls();redraw()
}
for(const name of Object.keys(poses))$('pose'+name).onclick=()=>setPose(name)
$('poseSide').onchange=poseControls
$('poseBones').onchange=redraw
axes.forEach((axis,i)=>$('pose'+axis).oninput=()=>{
 const side=$('poseSide').value,v=+$('pose'+axis).value
 if(side!=='right')angles[0][i]=v
 if(side!=='left')angles[1][i]=v
 poseControls();redraw()
})
function rig(s,shoulderX,hip,seat){
 const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)}
 const rad=Math.PI/180
 const arm=shoulderX+15,hand=Math.max(arm+33,hip+42),leg=hip/2+1
 function move(p,part,side,cloth=false){
  const [raise,bend,swing,knee]=angles[side===1?0:1]
  let {x,y,z}=p
  const v=p.v??y
  function pitch(origin,degrees){
   const t=degrees*rad,h=y-origin
   y=origin+Math.cos(t)*h-Math.sin(t)*z
   z=Math.sin(t)*h+Math.cos(t)*z
  }
  if(part==='arm'){
   const elbow=s+137,root=s+21
   pitch(elbow,bend*smooth((v-elbow+22)/44))
   pitch(root,-swing*.7*smooth((v-root+10)/28))
   const a=side*raise*rad*smooth((v-root+12)/32),u=x-side*(arm-6),h=y-root
   x=side*(arm-6)+Math.cos(a)*u+Math.sin(a)*h
   y=root+Math.cos(a)*h-Math.sin(a)*u
   if(cloth)y+=Math.sin((v-elbow)*.48)*Math.exp(-(((v-elbow)/24)**2))*bend*.024
  }else if(part==='leg'){
   // Counter-rotate the ankle to keep the shoe level.
   pitch(632,(knee-swing)*smooth((v-607)/23))
   pitch(477,-knee*smooth((v-447)/60))
   pitch(seat,swing*smooth((v-seat)/36))
   if(cloth)z+=Math.sin((v-477)*.37)*Math.exp(-(((v-477)/34)**2))*knee*.063
  }else if(part==='shirt'){
   const lift=raise/58*smooth(Math.abs(x)/(shoulderX+10))
   y-=lift*(5+12*smooth((v-s-30)/145))
   z+=lift*Math.sin(v*.23+x*.04)*2.6
  }else if(part==='skirt'){
   const t=smooth((v-seat)/115)
   z+=t*(v-seat)*Math.sin(rad*swing)*.76*smooth(Math.abs(x)/30)
   y-=t*Math.abs(swing)*.32
  }
  return {...p,x,y,z}
 }
 const bones=[]
 for(const side of [1,-1]){
  const line=(part,pts)=>bones.push(pts.map(([x,y])=>move({x:x*side,y,z:0},part,side)))
  line('arm',[[0,s+21],[arm-6,s+21],[hand-11,s+137],[hand,s+203],[hand+4,s+242]])
  line('leg',[[0,seat],[leg,seat],[leg+4,477],[leg+7,632],[leg+7,659]])
 }
 bones.push([{x:0,y:58,z:0},{x:0,y:s+21,z:0},{x:0,y:seat,z:0}])
 return {move,bones}
}
let currentRig
$('openPhotoPose').onclick=()=>{render();photoStudio.open(currentRig,+$('meshAngle').value)}
function render(){
 const angle=+$('meshAngle').value,A=angle*Math.PI/180,C=Math.cos(A),S=Math.sin(A)
 $('meshDegrees').textContent=angle+'°'
 const p=activePerson(),k=p?645/p.lines.length:1,scale=+$('shape').value||1
 const front=p?.bands,sideBands=p?.side
 const chest=front?clamp(front[1]*.46,40,84):p?clamp(p.upper[1]*k*.39,43,79):57*scale
 const hip=front?clamp(front[3]*.48,42,82):p?clamp(p.lower[1]*k*.49,43,80):56*scale
 const shoulder=p?clamp(p.shoulder*k,89,125):104
 const waist=p?clamp(p.hip*k,240,320):273
 const D=$('meshDepth').value/100,E=+$('meshEase').value
 const {上衣:top,下身:bottom,鞋子:shoes}=$('meshBare').checked?{}:fabrics
 const bg=ctx.createLinearGradient(0,0,0,H)
 bg.addColorStop(0,'#f7f5ed');bg.addColorStop(1,'#d9dfd7');ctx.fillStyle=bg;ctx.fillRect(0,0,W,H)

 const frame=ctx.getImageData(0,0,W,H),pixels=frame.data
 depth.fill(-Infinity)
 const meshes=[],fall=new Map(),layers=[]
 const s=shoulder,w=waist,bust=s+63,seat=w+46
 const shoulderX=front?clamp(front[0]*.43,chest*.86,chest*1.28):chest+5
 const skeleton=rig(s,shoulderX,hip,seat)
 currentRig=skeleton.bones
 let part='',sideId=0
 function solid(rows,mat,uRadius=1,start=0,end=1,offset=0,sleeve=false){
  const material=mat&&mat!==shoes?$(mat===bottom?'meshLowerFabric':'meshFabric').value:'off'
  const key=JSON.stringify([rows,D,material,E])
  let mesh=cache.get(key)
  if(!mesh){
   mesh=tailoring.surface(rows,D,material,E)
   if(cache.size>=64)cache.clear()
   cache.set(key,mesh)
  }
  if(mat&&mat!==shoes&&!sleeve){
   const hem=mesh.points.slice(-36)
   const name=mat===top?'上衣':'下身'
   const y=hem[0].v
   if(!fall.has(name)||fall.get(name).y<y)fall.set(name,{y,drop:hem.reduce((sum,p)=>sum+p.y-p.v,0)/hem.length})
  }
  const posed=part?{faces:mesh.faces,points:mesh.points.map(vertex=>skeleton.move(vertex,part,sideId||Math.sign(vertex.x),!!mat))}:mesh
  meshes.push(posed)
  layers.push([posed,mat,uRadius,start,end,offset])
 }
 const factor=(data,i,ref)=>data?.[i]?clamp(data[i]/ref,.82,1.18):1
 const headX=factor(p?.detail,0,63),headZ=factor(p?.sideDetail,0,74)
 solid([[20,0,3,5],[24,0,18,21],[36,0,29,32],[58,0,31,36],[78,0,25,29,4],[93,0,12,16,8],[95,0,3,6,9]].map(([y,x,rx,rz,z])=>[y,x,rx*headX,rz*headZ,z||0]))
 solid([[72,0,17,17],[s+19,0,21,22]])
 const waistX=front?clamp(front[2]*.46,hip*.64,hip*1.16):hip*.82
 const [zs,zc,zw,zh]=sideBands?sideBands.map(v=>clamp(.47*v,23,69)):[37,41,34,43]
 const body=[[s-4,0,18,20],[s+9,0,shoulderX*.89,zs*.85],[s+26,0,shoulderX,zs],[bust,0,chest,zc],[w-20,0,waistX,zw],[w,0,waistX,zw],[seat,0,hip,zh],[seat+26,0,hip*.79,zh*.77]]
 solid(body)
 const skirt=bottom&&/裙|skirt/i.test(bottom.name)
 const short=bottom&&/短褲|shorts/i.test(bottom.name)
 const hem=bottom?clamp(w+((skirt?504:short?400:637)-w)*bottom.sy,seat+40,643):626
 const pad=bottom?clamp(E+5+(bottom.sx-1)*32,3,31):0
 if(bottom){
  part=skirt?'skirt':''
  const belt=[[w-5,0,waistX+pad,zw+pad],[w+5,0,waistX+pad,zw+pad+2],[seat,0,hip+pad,zh+pad+2]]
  solid(belt.concat(skirt?[[hem,0,hip+pad+32,Math.max(64,zh)+pad]]:[[seat+32,0,hip+pad-2,Math.max(41,zh*.92)+pad]]),bottom,hip+pad+(skirt?32:0),w-5,hem)
 }
 if(top){
  part='shirt'
  const extra=clamp(7+E+(top.sx-1)*36,4,34),end=$('tuck').checked?w-5:clamp(s+(w+32-s)*top.sy,bust+10,seat+22)
  const width=Math.max(chest,hip,waistX)+extra
  solid([[s-7,0,18,22],[s+3,0,shoulderX+extra,zs+extra],[s+23,0,shoulderX+extra,zs+extra+4],[bust,0,chest+extra,zc+extra+3],...(end>w-12?[[w-15,0,waistX+extra,zw+extra+3]]:[]),[end,0,width+4,Math.max(zw,zh)+extra+4]],top,width+31,s-7,end)
 }
 for(const side of [-1,1]){
  part='arm';sideId=side
  const arm=shoulderX+15,hand=Math.max(arm+33,hip+42)
  const limb=rows=>rows.map(([y,x,...r])=>[y,side*x,...r])
  solid(limb([[s+13,arm-12,8,11],[s+25,arm-4,19,22],[s+95,arm+10,15,17],[s+137,hand-11,14,15],[s+203,hand,9,10],[s+223,hand+2,11,13],[s+249,hand+4,5,6]]))
  if(top&&!/背心|無袖|tank|sleeveless/i.test(top.name)){
   const long=/長袖|外套|襯衫|毛衣|jacket|sweater|long sleeve/i.test(top.name)
   const end=long?s+204:s+75
   solid(limb([[s+3,arm-14,12,15],[s+13,arm-7,21+E,24+E],[s+26,arm-4,24+E,26+E],[s+75,arm+9,21+E,23+E],...(long?[[s+137,hand-11,18+E,18+E],[end,hand,13+E,14+E]]:[])]),top,arm+31,s-7,long?end:w+32,0,true)
  }
  part='leg'
  const leg=hip/2+1
  const thigh=Math.min(hip*.49,hip*.46*factor(p?.detail,1,hip*.92))
  const thighZ=30*factor(p?.sideDetail,1,60)
  const calf=21*factor(p?.detail,2,42),calfZ=23*factor(p?.sideDetail,2,46)
  const ankle=12*factor(p?.detail,3,27),ankleZ=14*factor(p?.sideDetail,3,31)
  solid(limb([[seat,leg,hip*.47,33],[seat+49,leg,thigh,thighZ],[477,leg+4,calf*.86,calfZ*.9],[525,leg+5,calf,calfZ,-3],[634,leg+7,ankle,ankleZ],[650,leg+7,14,17]]))
  if(bottom&&!skirt){
   const rad=Math.max(thigh,hip*.47)+pad
   solid(limb([[seat-4,leg,rad,39+pad],[seat+26,leg,rad,Math.max(37,thighZ+3)+pad],[hem,leg+7,short?rad:Math.max(calf+4,24,rad-6),short?Math.max(32,thighZ)+pad:Math.max(29,calfZ+4)+pad]]),bottom,hip+pad+6,w-5,hem)
  }
  const foot=leg+7
  solid(limb([[630,foot,14,16],[640,foot,18,27,7],[651,foot,20,40,18],[662,foot,20,42,19],[665,foot,18,39,19]]),shoes,20,630,665,side*foot)
 }
 $('fallReadout').textContent=fall.size?'衣襬平均下垂量（相對人台高度） '+Array.from(fall,([label,x])=>label+' '+(100*x.drop/645).toFixed(2)+'%').join(' · '):'僅顯示人台'
 scene=meshes
 let radius=195,floor=0
 for(const mesh of meshes)for(const pt of mesh.points){
  radius=Math.max(radius,Math.hypot(pt.x,pt.z))
  floor=Math.max(floor,pt.y)
 }
 const zoom=Math.min(1,195/radius,640/Math.max(640,floor-20)),base=350-(floor+20)*.5*zoom
 // Keep the footprint under the feet at each zoom and projected stride.
 const footZ=[skeleton.bones[1],skeleton.bones[3]].map(line=>line.at(-1).z)
 const spread=Math.abs(footZ[0]-footZ[1])*.5
 const cx=W/2+(footZ[0]+footZ[1])*.5*S*zoom,cy=floor*zoom+base
 const rx=zoom*(100-37*S*S+spread*Math.abs(S)),ry=zoom*10
 for(let y=Math.max(0,Math.floor(cy-ry));y<Math.min(H,cy+ry);y++)for(let x=Math.max(0,Math.floor(cx-rx));x<Math.min(W,cx+rx);x++){
  const opacity=.19*Math.max(0,1-((x-cx)/rx)**2-((y-cy)/ry)**2)
  for(let k=0;k<3;k++)pixels[(y*W+x)*4+k]*=1-opacity
 }
 const camera=pt=>({...pt,x:pt.x*zoom,y:pt.y*zoom+base,z:pt.z*zoom})
 for(const [mesh,...args] of layers){
  const display={points:mesh.points.map(camera),faces:mesh.faces}
  tailoring.draw(display,C,S,depth,pixels,W,H,...args)
 }
 ctx.putImageData(frame,0,0)
 if($('poseBones').checked){
  ctx.save();ctx.strokeStyle='#176353';ctx.fillStyle='#f8d280';ctx.lineWidth=2.5
  for(const chain of skeleton.bones){
   const line=chain.map(camera).map(pt=>[W/2+C*pt.x+S*pt.z,pt.y])
   ctx.beginPath();line.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke()
   for(const [x,y] of line){ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);ctx.fill();ctx.stroke()}
  }
  ctx.restore()
 }
}

function redraw(){
 if(!pending)pending=requestAnimationFrame(()=>{pending=0;render()})
}
$('openMesh').onclick=()=>{
 fabrics=Object.fromEntries(garments.map(g=>[g.i.slot,sample(g)]))
 $('meshLook').textContent=garments.map(g=>g.i.name).join(' · ')
 $('meshSource').textContent=activePerson()?.side?'雙照片模型 · 正面寬度與側面厚度':activePerson()?'正面輪廓 · 厚度為推估':'通用人台 · 可在照片建模載入全身照'
 $('meshReset').click()
 $('meshRoom').showModal()
}
$('closeMesh').onclick=()=>$('meshRoom').close()
$('meshRoom').onclose=()=>{scene=[];cache.clear();fabrics={};cancelAnimationFrame(pending);pending=0;ctx.clearRect(0,0,W,H)}
function turn(a){$('meshAngle').value=((a%360+540)%360)-180;redraw()}
$('meshFront').onclick=()=>turn(0)
$('meshSide').onclick=()=>turn(90)
$('meshBack').onclick=()=>turn(180)
$('meshReset').onclick=()=>{
 for(const [key,slot] of [['meshFabric','上衣'],['meshLowerFabric','下身']]){
  const part=fabrics[slot];$(key).disabled=!part
  $(key).value=/牛仔|丹寧|denim|jeans/i.test(part?.name||'')?'denim':'cotton'
 }
 $('poseBones').checked=false;setPose('Rest')
 $('meshBare').checked=false;$('meshEase').value=5;$('meshDepth').value=100;turn(0)
}
for(const key of ['Angle','Ease','Depth','Bare','Fabric','LowerFabric'])$('mesh'+key).oninput=redraw
let origin
view.onpointerdown=e=>{view.setPointerCapture(e.pointerId);origin=[e.clientX,+$('meshAngle').value]}
view.onpointermove=e=>{
 if(origin&&view.hasPointerCapture(e.pointerId))turn(origin[1]+(e.clientX-origin[0])*360/view.clientWidth)
}
view.onlostpointercapture=()=>{origin=null}
$('meshObj').onclick=()=>{
 render()
 const url=URL.createObjectURL(new Blob([tailoring.obj(scene)],{type:'text/plain'}))
 const a=document.createElement('a');a.download='Wearly-model.obj';a.href=url;a.click()
 setTimeout(()=>URL.revokeObjectURL(url),2000)
}
$('meshSave').onclick=()=>{
 render()
 const a=document.createElement('a');a.download='Wearly-3D.png';a.href=view.toDataURL();a.click()
}
})()
