'use strict';
// World coordinates are in units of 1/645 of the silhouette height, y down.
const tailoring=(()=>{
 const N=36
 function surface(rows,D,material,ease){
  const points=[],faces=[]
  for(let j=1;j<rows.length;j++){
   const a=rows[j-1],b=rows[j],steps=Math.max(1,Math.ceil((b[0]-a[0])/10))
   for(let l=j===1?0:1;l<=steps;l++){
    const t=l/steps,m=k=>(a[k]||0)*(1-t)+(b[k]||0)*t
    for(let i=0;i<N;i++){
     const angle=i*2*Math.PI/N,dx=Math.sin(angle)*m(2),dz=Math.cos(angle)*m(3)*D
     const x=m(1)+dx,y=m(0),z=m(4)+dz,id=points.length
     // The angle along the ring stays fixed during draping and joint motion.
     const u=.5+Math.asin(Math.sin(angle))/Math.PI
     points.push({x,y,z,u,v:y,ox:x,oz:z,dx,dz,rx:m(2),front:Math.cos(angle),pin:id<N})
     if(id>=N){
      const next=i===N-1?id-N+1:id+1
      faces.push([id-N,id,next],[id-N,next,next-N])
     }
    }
   }
  }
  if(material!=='off')settle(points,material,ease)
  return {points,faces}
 }
 // Position-based cloth: structural, shear and bend constraints, pinned first ring.
 function settle(p,material,ease){
  const [rigid,bend,load]={cotton:[.73,.23,.28],soft:[.55,.07,.42],denim:[.94,.61,.16]}[material]
  const edges=[]
  function link(a,b,k,slack=1){
   edges.push([a,b,k,slack*Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)])
  }
  p.forEach((a,i)=>{
   const at=(r,j)=>p[i-i%N+r*N+(i%N+j+N)%N]
   link(a,at(0,1),rigid,1+ease*.003)
   link(a,at(0,2),bend)
   if(i>=N){
    link(a,at(-1,0),rigid)
    link(a,at(-1,1),rigid*.35);link(a,at(-1,-1),rigid*.35)
   }
   if(i>=2*N)link(a,at(-2,0),bend)
  })
  p.forEach((a,i)=>{
   const fold=Math.sin(8*i*2*Math.PI/N+.009*a.y)*(a.pin?0:1)*(1-bend)*(1+ease*.19)
   const radius=Math.hypot(a.dx,a.dz)
   a.x+=fold*a.dx/radius;a.z+=fold*a.dz/radius
   a.px=a.x;a.py=a.y;a.pz=a.z
  })
  for(let step=0;step<16;step++){
   for(const a of p)if(!a.pin){
    const {x,y,z}=a
    a.x+=(x-a.px)*.72;a.y+=(y-a.py)*.72+load-.025*(y-a.v);a.z+=(z-a.pz)*.72
    a.px=x;a.py=y;a.pz=z
   }
   for(let pass=0;pass<3;pass++){
    for(const [a,b,k,len] of edges){
     if(a.pin&&b.pin)continue
     const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z
     const f=k*(1-len/Math.max(.001,Math.sqrt(x*x+y*y+z*z)))*(a.pin||b.pin?1:.5)
     if(!a.pin){a.x+=x*f;a.y+=y*f;a.z+=z*f}
     if(!b.pin){b.x-=x*f;b.y-=y*f;b.z-=z*f}
    }
    for(const a of p)if(!a.pin){
     // Project against the inner envelope of each tailored section.
     const r=Math.hypot(a.dx,a.dz)
     const push=Math.max(0,((a.ox-a.x)*a.dx+(a.oz-a.z)*a.dz)/r-Math.min(r*.12,1+ease*.25))
     a.x+=a.dx/r*push;a.z+=a.dz/r*push
     a.y=Math.min(a.v+12,a.y)
    }
   }
  }
 }
 // Above the inseam each leg becomes half of a common elliptical waistband.
 // The innermost segment closes the section along the centre seam.
 function joinWaist(points,side,seat){
  const seam=1-Math.cos(2*Math.PI/N)
  for(const p of points){
   const t=Math.max(0,Math.min(1,(p.v-seat+4)/53))
   const blend=1-t*t*(3-2*t)
   if(!blend)continue
   const x=Math.min(1,Math.max(0,(1+side*p.dx/p.rx-seam)/(2-seam)))
   const radius=Math.abs(p.ox-p.dx)+p.rx
   const face=Math.abs(p.front)<.001?0:Math.sign(p.front)*Math.sqrt(1-x*x)
   const depth=Math.abs(p.front)<.001?0:p.dz/p.front
   p.x+=(side*radius*x-p.x)*blend
   p.z+=(face*depth-p.z)*blend
   p.front+=(face-p.front)*blend
   p.y+=(p.v-p.y)*blend
   p.u+=((side===1?x:1-x)-p.u)*blend
  }
 }
 // Subtle ridges follow the cloth in rest space, then bend with its joints.
 function drape(points,part,material,ease){
  const start=points[0].v,end=points.at(-1).v
  const softness={denim:.65,soft:1.12,cotton:1}[material]
  for(const p of points){
   const y=p.v-start,t=y/(end-start),angle=Math.atan2(p.dx,p.dz)
   const length=Math.hypot(p.dx,p.dz)
   const along=Math.sin(7*angle+.018*y)+.45*Math.sin(11*angle-.03*y)
   const ripple=Math.sin(y*.27+2.1*Math.sin(angle*2)+.04*p.ox)
   const nearHem=Math.exp(-(((end-p.v-22)/22)**2))
   const tension=part==='leg'?Math.exp(-(((p.v-477)/28)**2)):Math.exp(-(((t-.7)/.13)**2))
   const fall=part==='skirt'?t:Math.sin(Math.PI*t)
   const amount=softness*(.6+ease*.04)*(along*fall+1.5*ripple*(tension+nearHem*.7))
   p.x+=amount*p.dx/length
   p.z+=amount*p.dz/length
   if(part==='shirt'){
    // Scoop out the front of the neck and skip the inside of the collar.
    const neckline=Math.max(0,p.front)**1.6*Math.max(0,1-y/50)**2
    p.y+=t*t*(4*p.front*p.front+1.5*Math.sin(3*angle))+16*neckline
    p.v+=19*neckline
   }
  }
 }
 function median(values){
  values.sort((a,b)=>a-b)
  return values[Math.floor(values.length/2)]
 }
 function topSilhouette({width,height,data},longSleeves){
  const opaque=(x,y)=>data[(y*width+x)*4+3]>160
  const center=Math.floor(width/2),band=Math.max(1,Math.round(width*.09))
  const hasTorso=y=>{
   let count=0
   for(let x=Math.max(0,center-band);x<=Math.min(width-1,center+band);x++)if(opaque(x,y))count++
   return count>band
  }
  // Ignore cuffs below the centre hem, even when sleeves touch the body above it.
  let hem=height-1
  while(hem>Math.floor(height*.36)&&!(hasTorso(hem)&&hasTorso(hem-1)))hem--
  if(hem<=height*.36)hem=height-1
  let neckline=0
  const neckLimit=Math.floor(hem*.28)
  while(neckline<neckLimit&&!(hasTorso(neckline)&&hasTorso(neckline+1)))neckline++
  if(neckline===neckLimit)neckline=0
  const widths=[],sleeveGaps=[]
  for(let y=Math.floor(hem*.53);y<=Math.floor(hem*.88);y++){
   if(!hasTorso(y))continue
   let l=center,r=center
   while(l>0&&opaque(l-1,y))l--
   while(r+1<width&&opaque(r+1,y))r++
   if(r-l+1>width*.35)widths.push(r-l+1)
  }
  for(let y=hem+2;y<Math.min(height,hem+Math.max(5,height*.16));y++){
   let l=center,r=center
   while(l>0&&!opaque(l,y))l--
   while(r+1<width&&!opaque(r,y))r++
   if(opaque(l,y)&&opaque(r,y)&&r-l>width*.36&&r-l<width*.83)sleeveGaps.push(r-l)
  }
  let torsoWidth=median(widths)??width*.83
  if(longSleeves&&torsoWidth>width*.85)torsoWidth=(median(sleeveGaps)??width*.69)*1.03
  const margin=Math.max(.04,Math.min(.30,(1-torsoWidth/width)/2))
  return {neckline:neckline/height,hem:(hem+1)/height,torsoWidth,margin}
 }
 function waistbandWidth({width,height,data}){
  const widths=[]
  for(let y=Math.floor(height*.045);y<=Math.floor(height*.12);y++){
   let left=0,right=width-1
   while(left<width&&data[(y*width+left)*4+3]<160)left++
   while(right>=left&&data[(y*width+right)*4+3]<160)right--
   if(right-left+1>width*.46)widths.push(right-left+1)
  }
  return median(widths)??width*.86
 }
 // Build a separate front panel for each piece, trimming the cutout's outer
 // fringe. Keep photo coordinates independent of the camera and skeleton.
 function panel(image,base,region){
  const {width:w,height:h,data}=image
  const {left,right,top,bottom}=region
  const x0=Math.floor(left*w),x1=Math.max(x0,Math.ceil(right*w)-1)
  const y0=Math.floor(top*h),y1=Math.max(y0,Math.ceil(bottom*h)-1)
  const width=x1-x0+1,height=y1-y0+1
  const front=new Uint8ClampedArray(width*height*3)
  const rear=new Uint8ClampedArray(front.length)
  const edge=Math.max(1,Math.round(w*.012))
  const trim=Math.max(1,Math.round(h*.012))
  const opaque=(x,y)=>data[(y*w+x)*4+3]>180
  for(let y=0;y<height;y++){
   const t=(y+.5)/height
   const scan=Math.max(y0,Math.min(y1,Math.round(y0+trim+t*Math.max(0,height-1-2*trim))))
   let a=x0,b=x1
   while(a<b&&!opaque(a,scan))a++
   while(b>a&&!opaque(b,scan))b--
   if(b-a<width*.12){a=x0;b=x1}
   const inset=Math.min(edge,Math.floor((b-a)/4))
   a+=inset;b-=inset
   // On the torso, keep the narrow collar from stretching across the shoulders.
   const neck=left>0&&right<1 ? Math.max(0,1-t/.18)*.72 : 0
   const span=b-a+(width-b+a)*neck
   for(let x=0;x<width;x++){
    const u=(x+.5)/width
    const col=Math.round(Math.max(a,Math.min(b,(a+b)/2+(u-.5)*span)))
    const src=4*(scan*w+col),dst=3*(y*width+x)
    const alpha=data[src+3]/255
    for(let k=0;k<3;k++)front[dst+k]=base[k]+alpha*(data[src+k]-base[k])
   }
  }
  // Carry the grain and colour around the flanks without copying the
  // centre placket, logo or fly onto the back.
  for(let y=0;y<height;y++){
   for(let x=0;x<width;x++){
    const u=(x+.5)/width
    const sample=.12+.24*Math.abs(2*u-1)
    const col=Math.min(width-1,Math.floor(width*(u<.5?sample:1-sample)))
    const src=3*(y*width+col),dst=3*(y*width+x)
    const contrast=.48*Math.min(1,Math.abs(u-.5)*10,y/(height*.18))
    for(let k=0;k<3;k++)rear[dst+k]=base[k]+contrast*(front[src+k]-base[k])
   }
  }
  return {width,height,front,rear}
 }
 function draw(mesh,C,S,depth,pixels,W,H,mat,start,end){
  const {points,faces}=mesh,base=mat?.color||[206,190,165]
  for(const p of points){
   p.X=W/2+p.x*C+p.z*S;p.Z=p.z*C-p.x*S
   p.nx=p.ny=p.nz=0
  }
  for(const face of faces){
   const [a,b,c]=face.map(i=>points[i])
   const x=b.X-a.X,y=b.y-a.y,z=b.Z-a.Z,u=c.X-a.X,v=c.y-a.y,w=c.Z-a.Z
   for(const p of [a,b,c]){
    p.nx+=z*v-y*w;p.ny+=x*w-z*u;p.nz+=y*u-x*v
   }
  }
  for(const p of points){
   const length=Math.hypot(p.nx,p.ny,p.nz)||1
   const diffuse=(-.5*p.nx-.56*p.ny+.66*p.nz)/length
   const rim=Math.max(0,(.88*p.nx-.44*p.ny-.16*p.nz)/length)
   p.light=.51+.58*Math.max(0,diffuse)+.19*rim*rim+.08*Math.max(0,p.nz/length)
  }
  for(const [ia,ib,ic] of faces){
   const a=points[ia],b=points[ib],c=points[ic]
   const dx=b.X-a.X,dy=b.y-a.y,ex=c.X-a.X,ey=c.y-a.y,det=dx*ey-dy*ex
   if(Math.abs(det)<1e-7)continue
   const x0=Math.max(0,Math.ceil(Math.min(a.X,b.X,c.X))),x1=Math.min(W-1,Math.max(a.X,b.X,c.X))
   const y0=Math.max(0,Math.ceil(Math.min(a.y,b.y,c.y))),y1=Math.min(H-1,Math.max(a.y,b.y,c.y))
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const l=((x-a.X)*ey-(y-a.y)*ex)/det,m=((y-a.y)*dx-(x-a.X)*dy)/det,n=1-l-m
    if(Math.min(l,m,n)<-1e-6)continue
    const i=y*W+x,z=a.Z*n+b.Z*l+c.Z*m
    if(z<=depth[i])continue
    depth[i]=z
    const light=a.light*n+b.light*l+c.light*m
    if(!mat||mat.color){
     for(let ch=0;ch<3;ch++)pixels[4*i+ch]=light*base[ch]
     continue
    }
    const u=a.u*n+b.u*l+c.u*m
    const v=(a.v*n+b.v*l+c.v*m-start)/(end-start)
    const tx=Math.max(0,Math.min(mat.width-1,(mat.mirror?1-u:u)*(mat.width-1)))
    const ty=Math.max(0,Math.min(mat.height-1,v*(mat.height-1)))
    const col=Math.floor(tx),row=Math.floor(ty)
    const texel=3*(row*mat.width+col)
    const right=col+1<mat.width?3:0,down=row+1<mat.height?3*mat.width:0
    const fx=tx-col,fy=ty-row
    const facing=a.front*n+b.front*l+c.front*m
    const mix=Math.min(1,Math.max(0,(facing+.22)/.65))
    const weight=mix*mix*(3-2*mix)
    for(let ch=0;ch<3;ch++){
     const k=texel+ch,front=mat.front
     const upper=front[k]*(1-fx)+front[k+right]*fx
     const lower=front[k+down]*(1-fx)+front[k+down+right]*fx
     const value=upper*(1-fy)+lower*fy
     pixels[4*i+ch]=light*(mat.rear[k]*(1-weight)+value*weight)
    }
   }
  }
 }
 // Short-range occlusion under hems and beside overlapping limbs.
 function contactShadows(depth,pixels,w,h){
  const offsets=[-w,-w*2,-w*3,-w*4,-w*5,-w*6,-w*8,-w*10,-w*4-4,-w*4+4,-4,4]
  for(let i=12*w;i<depth.length;i++){
   const z=depth[i]
   if(z===-Infinity)continue
   let shade=0
   for(const offset of offsets){
    const gap=depth[i+offset]-z
    if(gap>4&&gap<70)shade+=Math.min(1,(gap-4)/10,(70-gap)/40)
   }
   const light=1-shade*.033
   for(let ch=0;ch<3;ch++)pixels[4*i+ch]*=light
  }
 }
 function obj(meshes){
  let out=['# Wearly - normalized clothed geometry'],offset=1
  meshes.forEach(({points,faces},i)=>{
   out.push('o part_'+i)
   for(const p of points)out.push('v '+[p.x,665-p.y,p.z].map(x=>(x/645).toFixed(6)).join(' '))
   for(const f of faces)out.push('f '+f.map(x=>x+offset).join(' '))
   offset+=points.length
  })
  return out.join('\n')
 }
 return {surface,draw,obj,panel,topSilhouette,waistbandWidth,joinWaist,drape,contactShadows}
})()

// Restore the previous frame outside the mask and use bounded luminance sharpening inside.
function refinePixels(dst,src,mask,w,h,mode='balanced'){
 const raw=new Uint8ClampedArray(dst),offsets=[-1,1,-w,w,-2*w,2*w,-2,2]
 const gain=({gentle:.22,balanced:.43,strong:.65})[mode]??.43
 const lum=new Float32Array(w*h),dist=new Uint8Array(w*h)
 // Two sweeps measure distance to the closest unselected pixel (including holes).
 for(let i=0;i<w*h;i++){
  const j=i*4
  lum[i]=.2126*raw[j]+.7152*raw[j+1]+.0722*raw[j+2]
  if(mask[j]>=128)dist[i]=Math.min(6,i%w?dist[i-1]+1:1,i>=w?dist[i-w]+1:1)
 }
 let changed=0
 for(let i=w*h-1;i>=0;i--){
  const j=i*4
  if(!dist[i]){
   dst[j]=src[j];dst[j+1]=src[j+1];dst[j+2]=src[j+2];continue
  }
  const gap=dist[i]=Math.min(dist[i],i%w===w-1?1:1+dist[i+1],i>=w*(h-1)?1:1+dist[i+w])
  // Blend just inside the border. Avoid halos beside strong seams and lettering.
  const edge=gap===1 ? .24 : gap===2 ? .08 : 0
  let delta=0
  if(gap>=3){
   const v=lum[i]
   let contrast=0,sum=0,weights=0
   for(const k of offsets){
    const d=v-lum[i+k],weight=1/(1+d*d/625)
    contrast=Math.max(contrast,Math.abs(d))
    sum+=d*weight;weights+=weight
   }
   if(contrast>2)delta=Math.max(-7,Math.min(7,gain*sum/weights))*Math.min(1,(gap-2)/2)
  }
  for(let k=j;k<j+3;k++)dst[k]=raw[k]+delta+edge*(src[k]-raw[k])
  if(dst[j]!==raw[j]||dst[j+1]!==raw[j+1]||dst[j+2]!==raw[j+2])changed++
 }
 return changed
}
async function finishCloth(image,previous,maskInput){
 if(!$('detailPass').checked)return image
 const w=image.naturalWidth,h=image.naturalHeight
 const c=canvasFit(w,h),ctx=c.getContext('2d',{willReadFrequently:true})
 function read(input){ctx.drawImage(input,0,0,w,h);return ctx.getImageData(0,0,w,h)}
 let maskImage=maskInput
 if(typeof maskInput==='string'){
  maskImage=new Image();maskImage.src=maskInput;await maskImage.decode()
 }
 const mask=read(maskImage),source=read(previous),out=read(image)
 const changed=refinePixels(out.data,source.data,mask.data,w,h,$('weave').value)
 ctx.putImageData(out,0,0)
 const result=new Image();result.src=c.toDataURL();await result.decode()
 // Verify decoded PNG pixels independently of the compositing pass.
 const check=read(result).data
 let outside=0,different=0
 for(let i=0;i<check.length;i+=4)if(mask.data[i]<128){
  outside++
  if(check[i]!==source.data[i]||check[i+1]!==source.data[i+1]||check[i+2]!==source.data[i+2])different++
 }
 result.rawFrame=image
 result.check={outside,different,changed}
 return result
}
const detailKey='wearly.local.detail.v1'
let details=[]
try{
 const log=JSON.parse(localStorage.getItem(detailKey))
 if(Array.isArray(log))details=log.filter(x=>typeof x==='string').slice(0,6)
}catch{}
function showDetails(){
 $('detailHistory').textContent=details.join('\n')||'尚無紀錄。僅保留最近六步的時間和像素統計。'
}
function noteDetails(im,slot,pair){
 const r=im.check
 const report=r?'遮罩外差異 '+r.different+' / '+r.outside+' 像素，衣物與邊界調整 '+r.changed+' 像素':'未啟用細節處理'
 const id=pair==='single'?'單件':String(pair).slice(0,6)
 details.unshift(new Date().toLocaleString('zh-TW',{hour12:false})+' · '+id+' · '+slot+' · '+report)
 details=details.slice(0,6)
 try{localStorage.setItem(detailKey,JSON.stringify(details))}catch{}
 showDetails()
}
showDetails()
