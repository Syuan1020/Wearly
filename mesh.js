'use strict';
(()=>{
const view=$('meshView'),ctx=view.getContext('2d'),W=view.width,H=view.height
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x))
const depth=new Float32Array(W*H)
const cache=new Map()
let fabrics={},pending=0,scene=[]
function sample(g){
 const c=g.i.catalog&&g.pic===g.src&&g.preparedCut?g.preparedCut:g.pic
 const d=c.getContext('2d').getImageData(0,0,c.width,c.height)
 const isShoe=g.i.slot==='鞋子',singleShoe=isShoe&&$('pair').checked
 const layout=isShoe?fittingShoeLayout(c===g.pic?g:{...g,pic:c}):null
 const sidePhoto=singleShoe&&(layout?layout.side:c.width/c.height>1.55)
 const approximate=c===g.approximateCut
 const first=isShoe&&!sidePhoto?Math.floor(c.height*.40)*c.width*4:0
 let r=0,b=0,a=0,n=0
 for(let j=first;j<d.data.length;j+=4*Math.max(1,Math.floor(c.width*c.height/12000))){
  if(d.data[j+3]<175)continue
  r+=d.data[j];a+=d.data[j+1];b+=d.data[j+2];n++
 }
 const color=approximate?g.approximateColor:n?[r/n,a/n,b/n]:[125,134,129]
 const name=g.i.name,description=name+' '+(g.i.tags||'')
 const fabric={name,sx:g.sx/100,sy:g.sy/100}
 const panel=(left,right,top=0,bottom=1)=>approximate?{color}:tailoring.panel(d,color,{left,right,top,bottom})
 if(g.i.slot==='上衣'){
  const kind=garmentKind(g.i)
  fabric.sleeveless=kind==='sleeveless'
  fabric.long=kind==='long'
  const silhouette=tailoring.topSilhouette(d,fabric.long)
  fabric.cropped=/短版|\bcropped\b/i.test(description)||(fabric.long&&silhouette.hem<.71)
  const margin=fabric.sleeveless ? .04 : silhouette.margin
  // Sleeves may hang well past the torso in a flat-lay photo.
  const torsoBottom=Math.max(.40,Math.min(.985,silhouette.hem-.018))
  const torsoTop=Math.max(.015,silhouette.neckline)
  fabric.body=panel(margin,1-margin,torsoTop,torsoBottom)
  if(!fabric.sleeveless){
   const cuff=fabric.long ? .88 : .4
   fabric.sides=g.i.catalog&&!fabric.long
    ?[panel(margin+.02,.46,.105,.37),panel(.54,1-margin-.02,.105,.37)]
    :[panel(0,margin,.24,cuff),panel(1-margin,1,.24,cuff)]
  }
 }else if(g.i.slot==='下身'){
  const kind=garmentKind(g.i)
  fabric.skirt=kind==='skirt'
  fabric.short=kind==='shorts'
  fabric.wide=g.i.catalog&&/寬褲|寬管|wide[- ]leg|wide legs|culottes?/i.test(description)
  if(fabric.skirt)fabric.body=panel(0,1,0,.97)
  else{
   const cuff=fabric.short ? .91 : .965
   fabric.sides=[panel(0,.5,0,cuff),panel(.5,1,0,cuff)]
  }
 }else if(isShoe){
  const style=shoeStyle(g.i)
  const dark=(color[0]+color[1]+color[2])/3<82
  const soleColor=dark||style==='loafer'?color.map(ch=>ch*.58+12):color.map(ch=>ch*.28+161)
  Object.assign(fabric,{style,sidePhoto,sole:{color:soleColor}})
  // The on-foot model is textured with the upper, below the opening in
  // overhead product photos. Side photos already show the whole upper.
  if(singleShoe){
   const shoe=panel(0,1,sidePhoto?0:.29,1)
   if(sidePhoto&&layout&&!layout.toeRight)shoe.mirror=true
   fabric.sides=[shoe,sidePhoto?shoe:{...shoe,mirror:true}]
  }else if(layout?.pair){
   fabric.sides=layout.pair.map(piece=>{
    const upper=piece.getContext('2d').getImageData(0,0,piece.width,piece.height)
    return tailoring.panel(upper,color,{left:0,right:1,top:.13,bottom:1})
   })
  }else fabric.sides=[panel(0,.5,.29,1),panel(.5,1,.29,1)]
 }
 return fabric
}
// Lengthwise cross-sections from heel to toe: distance, half-width, upper height.
const shoeSections=[
 [-24,.35,4],[-23,8,18],[-18,13,29],[-9,15,35],[3,16,37],[16,18,32],
 [30,20,26],[43,20,20],[54,19,16],[62,15,13],[67,8,9],[69,.35,3]
]
function buildShoe(shoe,foot,side,depthScale){
 const [height,soleHeight]={
  loafer:[.80,6],sneaker:[1.08,9],runner:[1.15,12],boot:[1.70,11]
 }[shoe.style]
 const width=clamp(shoe.sx,.65,1.45)
 const length=1+(depthScale-1)*.45
 const heightScale=height*clamp(shoe.sy,.65,1.45)
 const floor=666
 const shell=sole=>{
  const rows=shoeSections.map(([z,radius,upper])=>{
   const widthRadius=radius*width
   const shaft=shoe.style==='boot'?57*Math.exp(-(((z+8)/22)**4)):0
   const rise=shoe.style==='boot'?Math.max(upper*.98,shaft)*clamp(shoe.sy,.65,1.45):upper*heightScale
   return [z,side*(foot+z*.055),sole?widthRadius*1.04:widthRadius,sole?soleHeight/2:rise]
  })
  const {points,faces}=tailoring.surface(rows,1,'off',0)
  const posed=points.map(p=>{
   const z=p.y
   const toeLift=Math.max(0,z-46)*.11
   const arch=sole?Math.sign(p.front)*Math.abs(p.front)**.38*soleHeight/2:Math.max(-.8,p.z)
   return {
    x:p.x,y:floor-toeLift-(sole?soleHeight/2:soleHeight)-arch,z:z*length,
    u:shoe.sidePhoto?(z+24)/93:p.u,
    v:shoe.sidePhoto?1-Math.max(0,p.front):(z+24)/93,
    front:shoe.sidePhoto?1:p.front
   }
  })
  return {points:posed,faces}
 }
 return [shell(false),shell(true)]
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
  const v=part==='foot'?650:p.v??y
  function pitch(origin,degrees){
   const t=degrees*rad,h=y-origin
   y=origin+Math.cos(t)*h-Math.sin(t)*z
   z=Math.sin(t)*h+Math.cos(t)*z
  }
  if(part==='arm'){
   const elbow=s+137,root=s+21
   pitch(elbow,bend*smooth((v-elbow+22)/44))
   pitch(root,-swing*.7*smooth((v-root+10)/28))
   // Rotate the whole sleeve cap about the shoulder. Only the centre
   // point of the shoulder guide stays fixed on the torso.
   const a=x===0?0:side*raise*rad,u=x-side*(arm-6),h=y-root
   x=side*(arm-6)+Math.cos(a)*u+Math.sin(a)*h
   y=root+Math.cos(a)*h-Math.sin(a)*u
   if(cloth)y+=Math.sin((v-elbow)*.48)*Math.exp(-(((v-elbow)/24)**2))*bend*.024
  }else if(part==='leg'||part==='foot'){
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
 function solid(rows,mat,start=0,end=1){
  const material=mat&&mat!==shoes?$(mat===bottom?'meshLowerFabric':'meshFabric').value:'off'
  const trousers=!!mat&&mat===bottom&&part==='leg'
  const key=JSON.stringify([rows,D,material,E,part,!!mat])
  let mesh=cache.get(key)
  if(!mesh){
   mesh=tailoring.surface(rows,D,material,E)
   if(material!=='off')tailoring.drape(mesh.points,part,material,E)
   if(trousers)tailoring.joinWaist(mesh.points,sideId,seat)
   if(cache.size>=64)cache.clear()
   cache.set(key,mesh)
  }
  if(mat&&mat!==shoes&&part!=='arm'){
   const hem=mesh.points.slice(-36)
   const name=mat===top?'上衣':'下身'
   const y=hem[0].v
   if(!fall.has(name)||fall.get(name).y<y)fall.set(name,{y,drop:hem.reduce((sum,p)=>sum+p.y-p.v,0)/hem.length})
  }
  const posed=part?{faces:mesh.faces,points:mesh.points.map(vertex=>skeleton.move(vertex,part,sideId||Math.sign(vertex.x),!!mat))}:mesh
  meshes.push(posed)
  const texture=mat?.sides&&sideId?mat.sides[sideId<0?0:1]:mat?.body
  layers.push([posed,texture,start,end])
 }
 const factor=(data,i,ref)=>data?.[i]?clamp(data[i]/ref,.82,1.18):1
 const headX=factor(p?.detail,0,63),headZ=factor(p?.sideDetail,0,74)
 solid([[20,0,3,5],[24,0,18,21],[36,0,29,32],[58,0,31,36],[78,0,25,29,4],[93,0,12,16,8],[95,0,3,6,9]].map(([y,x,rx,rz,z])=>[y,x,rx*headX,rz*headZ,z||0]))
 solid([[72,0,17,17],[s+19,0,21,22]])
 const waistX=front?clamp(front[2]*.46,hip*.64,hip*1.16):hip*.82
 const [zs,zc,zw,zh]=sideBands?sideBands.map(v=>clamp(.47*v,23,69)):[37,41,34,43]
 const tucked=$('tuck').checked
 const shirtEnd=top?(tucked?w-4:clamp(s+((top.cropped?w-28:w+30)-s)*top.sy,bust+16,seat+22)):null
 const body=[[s-4,0,18,20],[s+9,0,shoulderX*.89,zs*.85],[s+26,0,shoulderX,zs],[bust,0,chest,zc],[w-20,0,waistX,zw],[w,0,waistX,zw],[seat,0,hip,zh],[seat+26,0,hip*.79,zh*.77]]
 // End the covered body inside the garment so it cannot break through
 // when the trouser panels split or the sleeve rotates with the arm.
 if(bottom)body.splice(-2)
 if(top)body.splice(0,3)
 // Keep the midriff between a cropped or lifted hem and the waistband.
 if(!top||!bottom||tucked||shirtEnd<w+4)solid(body)
 const skirt=bottom?.skirt,short=bottom?.short
 const hem=bottom?clamp(w+((skirt?504:short?400:632)-w)*bottom.sy,seat+40,642):626
 const pad=bottom?clamp(E*.7+4+(bottom.sx-1)*30,3,25):0
 if(skirt){
  part='skirt'
  const belt=[[w-5,0,waistX+pad,zw+pad],[w+5,0,waistX+pad+1,zw+pad+2],[seat-10,0,hip+pad,zh+pad+2]]
  const lower=[[hem-5,0,hip+pad+31,Math.max(64,zh)+pad],[hem,0,hip+pad+32,Math.max(64,zh)+pad+1]]
  solid(belt.concat(lower),bottom,w-5,hem)
 }
 if(top){
  part='shirt'
  const extra=clamp(6+E*.8+(top.sx-1)*36,4,30)
  const end=shirtEnd
  const overlap=bottom&&end>w ? pad+5 : 0
  const width=Math.max(waistX+extra,hip+extra,hip+overlap)
  const bottomDepth=Math.max(zw,zh)+Math.max(extra+2,overlap)
  const rows=[[s-6,0,18,19],[s-3,0,24,25],[s+2,0,shoulderX*.69,zs*.89+extra],
   [s+7,0,shoulderX+extra*.85,zs+extra],[s+28,0,shoulderX+extra*.65,zs+extra+3],
   [bust,0,chest+extra,zc+extra+3]]
  if(end>w)rows.push([w-18,0,waistX+extra+4,zw+extra+4])
  rows.push([end-12,0,width+1,bottomDepth+1],[end-4,0,width,bottomDepth],[end,0,width+1,bottomDepth+1])
  solid(rows,top,s-6,end)
 }
 for(const side of [-1,1]){
  part='arm';sideId=side
  const arm=shoulderX+15,hand=Math.max(arm+33,hip+42)
  const limb=rows=>rows.map(([y,x,...r])=>[y,side*x,...r])
  const armRows=[[s+13,arm-12,8,11],[s+25,arm-4,19,22],[s+66,arm+5,17,19],
   [s+95,arm+10,15,17],[s+137,hand-11,14,15],[s+163,hand-5,14,15],
   [s+192,hand-2,10,11],[s+203,hand,9,10],[s+223,hand+2,10,14],[s+243,hand+4,7,10],
   [s+249,hand+4,3,5],[s+250,hand+4,.1,.1]]
  const sleeve=top&&!top.sleeveless
  solid(limb(sleeve?armRows.slice(top.long?6:2):armRows))
  if(sleeve){
   const end=top.long?s+205:s+79
   const looseness=clamp(E*.67+(top.sx-1)*8,0,13)
   const cap=[[s+7,arm-24,8,11],[s+9,arm-18,16+looseness,20+looseness],[s+14,arm-10,21+looseness,23+looseness],
    [s+25,arm-4,22+looseness,25+looseness],[s+46,arm,21+looseness,23+looseness]]
   const cuff=top.long?[[s+110,hand-12,18+looseness,20+looseness],[s+137,hand-11,17+looseness,19+looseness],
    [end-15,hand-2,14+looseness,15+looseness],[end-11,hand-2,13+looseness*.6,14+looseness*.6],
    [end,hand,13+looseness*.6,14+looseness*.6]]:
    [[end-4,arm+7,20+looseness,22+looseness],[end,arm+8,21+looseness,23+looseness]]
   solid(limb(cap.concat(cuff)),top,s+6,end)
  }
  part='leg'
  const leg=hip/2+1
  const thigh=Math.min(hip*.49,hip*.46*factor(p?.detail,1,hip*.92))
  const thighZ=30*factor(p?.sideDetail,1,60)
  const calf=21*factor(p?.detail,2,42),calfZ=23*factor(p?.sideDetail,2,46)
  const ankle=12*factor(p?.detail,3,27),ankleZ=14*factor(p?.sideDetail,3,31)
  const legShape=[[seat,leg,hip*.47,33],[seat+49,leg,thigh,thighZ],[477,leg+4,calf*.86,calfZ*.9],
   [525,leg+5,calf,calfZ,-3],[634,leg+7,ankle,ankleZ],[650,leg+7,14,17]]
  if(!bottom||skirt||hem<637)solid(limb(legShape))
  if(bottom&&!skirt){
   const rad=Math.max(thigh,hip*.47)+pad
   const ankleWidth=Math.max(ankle+5,rad+(bottom.wide?1:-9))
   const waistRadius=(waistX+pad)/2,hipRadius=(hip+pad)/2
   const legRows=[[w-5,waistRadius,waistRadius,zw+pad],[w+6,waistRadius+1,waistRadius+1,zw+pad+2],
    [seat-10,hipRadius,hipRadius,zh+pad],[seat+17,leg,rad,Math.max(34,thighZ+4)+pad],
    [seat+32,leg,rad,thighZ+pad+3]]
   if(hem>545){
    legRows.push([477,leg+4,Math.max(calf+pad,rad-6),Math.max(26,calfZ+2)+pad],
     [525,leg+5,Math.max(calf+pad,rad-6),calfZ+pad+2,-2])
   }
   const width=short?rad:ankleWidth,thickness=short?thighZ+pad+2:ankleZ+pad+7
   if(hem>565)legRows.push([hem-24,leg+6,width+2,thickness+1],[hem-15,leg+7,width,thickness])
   legRows.push([hem-6,leg+7,width,thickness],[hem,leg+7,width+1,thickness+1])
   solid(limb(legRows),bottom,w-5,hem)
  }
  const foot=leg+7
  if(shoes){
   const key=JSON.stringify(['shoe',foot,side,D,shoes.style,shoes.sx,shoes.sy,shoes.sidePhoto])
   let model=cache.get(key)
   if(!model){
    model=buildShoe(shoes,foot,side,D)
    if(cache.size>=64)cache.clear()
    cache.set(key,model)
   }
   const materials=[shoes.sides[side<0?0:1],shoes.sole]
   for(const [n,{points,faces}] of model.entries()){
    const posed={points:points.map(vertex=>skeleton.move(vertex,'foot',side)),faces}
    meshes.push(posed)
    layers.push([posed,materials[n],0,1])
   }
  }else{
   solid(limb([[626,foot,14,18],[633,foot,17,20,1],[642,foot,18,26,7],
    [650,foot,20,39,19],[656,foot,21,43,22],[663,foot,21,43,22],[666,foot,20,42,22]]))
  }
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
 const cy=floor*zoom+base
 function groundShadow(cx,rx,ry,strength){
  for(let y=Math.max(0,Math.floor(cy-ry));y<Math.min(H,cy+ry);y++)for(let x=Math.max(0,Math.floor(cx-rx));x<Math.min(W,cx+rx);x++){
   const opacity=strength*Math.max(0,1-((x-cx)/rx)**2-((y-cy)/ry)**2)
   for(let k=0;k<3;k++)pixels[(y*W+x)*4+k]*=1-opacity
  }
 }
 const center=W/2+(footZ[0]+footZ[1])*.5*S*zoom
 groundShadow(center,zoom*(100-37*S*S+spread*Math.abs(S)),zoom*10,.15)
 if(shoes)for(const side of [-1,1]){
  const foot=skeleton.move({x:side*(hip/2+8),y:666,z:23},'foot',side)
  const x=W/2+(C*foot.x+S*foot.z)*zoom
  const width=Math.hypot(23*C,47*S)*zoom
  groundShadow(x,width,5*zoom,.24*Math.exp(-Math.max(0,floor-foot.y)*.10))
 }
 const camera=pt=>({x:pt.x*zoom,y:pt.y*zoom+base,z:pt.z*zoom,u:pt.u,v:pt.v,front:pt.front})
 for(const [mesh,...args] of layers){
  const display={points:mesh.points.map(camera),faces:mesh.faces}
  tailoring.draw(display,C,S,depth,pixels,W,H,...args)
 }
 tailoring.contactShadows(depth,pixels,W,H)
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
 const source=activePerson()?.side?'雙照片模型 · 正面寬度與側面厚度':activePerson()?'正面輪廓 · 厚度為推估':'通用人台 · 可在照片建模載入全身照'
 const simplified=garments.some(g=>g.approximateCut&&(g.pic===g.approximateCut||g.pic===g.src))
 $('meshSource').textContent=source+(simplified?' · 部分單品採用版型示意':'')
 $('meshReset').click()
 turn(28)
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
