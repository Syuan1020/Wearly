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
     points.push({x,y,z,u:x,v:y,ox:x,oz:z,dx,dz,front:Math.cos(angle),pin:id<N})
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
 // Smooth opaque row colors into the side and rear surfaces.
 function tones(d,base){
  const rows=[]
  for(let y=0;y<d.height;y++){
   const c=[0,0,0];let count=0
   for(let x=0;x<d.width;x+=Math.max(1,Math.floor(d.width/160))){
    const i=(y*d.width+x)*4
    if(d.data[i+3]<205)continue
    for(let k=0;k<3;k++)c[k]+=d.data[i+k]
    count++
   }
   rows.push(c.map((v,k)=>(v+base[k]*10)/(count+10)))
  }
  const radius=Math.max(2,Math.round(d.height/80))
  return rows.map((row,y)=>{
   const band=rows.slice(Math.max(0,y-radius),y+radius+1)
   return row.map((_,k)=>band.reduce((s,c)=>s+c[k],0)/band.length)
  })
 }
 function draw(mesh,C,S,depth,pixels,W,H,mat,uRadius,start,end,offset){
  const {points,faces}=mesh,base=mat?mat.color:[206,190,165]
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
  for(const p of points)p.light=.67+.43*Math.max(0,(-.4*p.nx-.55*p.ny+.72*p.nz)/(Math.hypot(p.nx,p.ny,p.nz)||1))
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
    let color=base,k=0,weight=0,tone=base
    if(mat){
     const u=.5+(a.u*n+b.u*l+c.u*m-offset)/(2*uRadius)
     const v=(a.v*n+b.v*l+c.v*m-start)/(end-start),d=mat.d
     tone=mat.rows?.[Math.max(0,Math.min(d.height-1,Math.floor(v*d.height)))]||base
     const facing=a.front*n+b.front*l+c.front*m
     if(facing>0&&u>=0&&u<1&&v>=0&&v<1){
      const t=4*(Math.floor(v*d.height)*d.width+Math.floor(u*d.width))
      const fade=Math.min(1,facing/.60,Math.min(u,1-u)*18)
      weight=fade*fade*(3-2*fade)*d.data[t+3]/255
      color=d.data;k=t
     }
    }
    for(let ch=0;ch<3;ch++)pixels[4*i+ch]=light*(tone[ch]+weight*(color[k+ch]-tone[ch]))
   }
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
 return {surface,draw,obj,tones}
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
