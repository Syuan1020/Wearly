'use strict';
const photoStudio=(()=>{
 const canvas=$('targetRig'),ctx=canvas.getContext('2d'),room=$('photoRoom')
 const status=$('poseStatus'),result=$('poseOutput'),source=$('poseSource')
 let points=[],initial=[],drag=-1,ticket=0,busy=false
 const edges=[[1,2],[1,5],[2,3],[3,4],[5,6],[6,7],[1,8],[8,9],[9,10],[1,11],[11,12],[12,13],[1,0],[0,14],[14,16],[0,15],[15,17]]
 const clip=(x,lo,hi)=>Math.max(lo,Math.min(hi,x))
 function project(bones,angle){
  const a=clip(angle,-55,55)*Math.PI/180
  const [la,ll,ra,rl,spine]=bones
  const [head,neck]=spine
  const eye=(x,y)=>({x,y:head.y+y,z:13})
  const joints=[head,neck,...ra.slice(1,4),...la.slice(1,4),...rl.slice(1,4),...ll.slice(1,4),eye(-12,-7),eye(12,-7),eye(-25,1),eye(25,1)]
  const xy=joints.map(({x,y,z})=>[x*Math.cos(a)+z*Math.sin(a),y])
  const scale=Math.min(222/Math.max(...xy.map(q=>Math.abs(q[0]))),558/(Math.max(...xy.map(q=>q[1]))-head.y))
  return xy.map(([x,y])=>[Math.round(256+x*scale),Math.round(72+(y-head.y)*scale)])
 }
 function draw(){
  ctx.fillStyle='#182d27';ctx.fillRect(0,0,512,704)
  ctx.lineWidth=8;ctx.lineCap='round'
  edges.forEach(([a,b],i)=>{
   ctx.strokeStyle='hsl('+i*20+' 74% 60%)';ctx.beginPath();ctx.moveTo(...points[a]);ctx.lineTo(...points[b]);ctx.stroke()
  })
  points.forEach(([x,y],i)=>{
   ctx.fillStyle='hsl('+i*20+' 95% 70%)';ctx.beginPath();ctx.arc(x,y,i<14?8:4,0,2*Math.PI);ctx.fill()
  })
 }
 const options=['keepFace','keepPrint','keepScene'].map(id=>$(id))
 const compare=$('poseCompare'),info=$('poseAdjustInfo')
 let layers=null,raw='',original=false
 function preview(){
  if(!layers)return
  const flags=options.map((el,i)=>el.checked&&layers.active[i])
  compare.textContent=original?'回到修正版':'看生成原圖'
  compare.setAttribute('aria-pressed',String(original))
  const enabled=layers.names.filter((_,i)=>flags[i])
  const skipped=layers.names.filter((_,i)=>!layers.active[i])
  info.textContent=(original||!enabled.length?'顯示生成原圖':'已套用 '+enabled.join('、'))+
    (skipped.length?'。辨識不足，略過 '+skipped.join('、'):'')
  if(original||!enabled.length){result.src=raw;return}
  const frame=canvasFit(512,704)
  frame.getContext('2d').putImageData(new ImageData(layers.render(flags),512,704),0,0)
  result.src=frame.toDataURL('image/png')
 }
 compare.onclick=()=>{original=!original;preview()}
 options.forEach(el=>el.onchange=()=>{original=false;preview()})
 async function adjust(seq){
  const w=512,h=704
  const ref=canvasFit(w,h),out=canvasFit(w,h)
  const c=ref.getContext('2d'),d=out.getContext('2d')
  const scale=Math.min(w/source.naturalWidth,h/source.naturalHeight)
  const sw=source.naturalWidth*scale,sh=source.naturalHeight*scale
  const x=(w-sw)/2,y=(h-sh)/2
  // Extend edge colours into the margins of a different aspect ratio.
  if(x>0){
   c.drawImage(source,0,0,1,source.naturalHeight,0,0,x+1,h)
   c.drawImage(source,source.naturalWidth-1,0,1,source.naturalHeight,w-x-1,0,x+1,h)
  }
  if(y>0){
   c.drawImage(source,0,0,source.naturalWidth,1,0,0,w,y+1)
   c.drawImage(source,0,source.naturalHeight-1,source.naturalWidth,1,0,h-y-1,w,y+1)
  }
  c.drawImage(source,x,y,sw,sh)
  d.drawImage(result,0,0,w,h)
  const labels=async frame=>(await api('poseLabels',{photo:fitJPEG(frame,768,.96)})).labels
  const a=await labels(ref)
  if(seq!==ticket||!a)throw Error()
  const b=await labels(out)
  if(seq!==ticket||!b)throw Error()
  layers=poseLayers(w,h,c.getImageData(0,0,w,h).data,d.getImageData(0,0,w,h).data,a,b)
  options.forEach((el,i)=>el.disabled=!layers.active[i])
  preview()
  $('poseAdjust').hidden=!layers.active.some(Boolean)
 }
 function invalidate(){
  layers=null;raw='';original=false;info.textContent='';$('poseAdjust').hidden=true
  $('poseDone').hidden=true;result.removeAttribute('src')
  status.textContent='只在本機處理。首次使用請先執行 setup_pose.bat。'
 }
 function cursor(e){
  const b=canvas.getBoundingClientRect()
  return [clip(Math.round((e.clientX-b.left)*512/b.width),8,503),clip(Math.round((e.clientY-b.top)*704/b.height),8,695)]
 }
 canvas.onpointerdown=e=>{
  if(busy)return
  const [x,y]=cursor(e)
  let distance=33;drag=-1
  points.forEach(([u,v],i)=>{const d=Math.hypot(x-u,y-v);if(d<distance){drag=i;distance=d}})
  if(drag>=0)canvas.setPointerCapture(e.pointerId)
 }
 canvas.onpointermove=e=>{
  if(drag<0||busy||!canvas.hasPointerCapture(e.pointerId))return
  points[drag]=cursor(e);invalidate();draw()
 }
 canvas.onlostpointercapture=()=>{drag=-1}
 $('rigRestore').onclick=()=>{points=initial.map(p=>p.slice());invalidate();draw()}
 $('poseFile').onchange=async()=>{
  const file=$('poseFile').files[0],seq=++ticket
  invalidate();source.removeAttribute('src')
  if(!file)return
  try{
   const photo=await photoData(file)
   if(seq===ticket)source.src=photo
  }catch{if(seq===ticket)status.textContent='請換用可讀取的 JPG、PNG 或 WebP。'}
 }
 $('poseNew').onclick=()=>{$('poseSeed').value=crypto.getRandomValues(new Uint32Array(1))[0]>>>1}
 $('poseRun').onclick=async()=>{
  const seed=$('poseSeed').valueAsNumber
  if(busy)return
  if(!source.hasAttribute('src')){status.textContent='先載入一張著裝照。';return}
  if(!Number.isInteger(seed)||seed<0||seed>2147483647){status.textContent='種子請填入 0 至 2147483647 的整數。';return}
  const seq=++ticket
  busy=true;$('photoControls').disabled=true;invalidate()
  status.textContent='正在本機載入模型並生成姿勢，請保持視窗開啟。'
  try{
   const r=await api('photoPose',{points,photo:source.src,seed,strength:$('poseWeight').value})
   if(seq!==ticket)return
   if(!r.image)throw Error(r.error||'生成未完成。')
   result.src=r.image;await result.decode()
   if(seq!==ticket)return
   raw=r.image
   status.textContent='生成完成，正在本機辨識五官、衣物與背景…'
   try{await adjust(seq)}
   catch{
    if(seq!==ticket)return
    layers=null;result.src=raw;info.textContent='修正未完成，已保留生成原圖。請檢查本機 SegFormer。'
   }
   if(seq!==ticket)return
   $('poseDone').hidden=false
   status.textContent='完成 · 512 × 704 · '+r.stats.steps+' 步 · 峰值 '+r.stats.peakMiB+' MiB · 種子 '+seed
   result.scrollIntoView({block:'nearest'})
  }catch(e){if(seq===ticket)status.textContent=e.message}
  finally{busy=false;$('photoControls').disabled=false}
 }
 $('poseDownload').onclick=()=>{
  const a=document.createElement('a');a.href=result.src;a.download='Wearly-photo-pose.png';a.click()
 }
 $('poseTry').onclick=async()=>{
  const seq=ticket,url=result.src
  try{await result.decode()}catch{return}
  if(seq!==ticket||url!==result.src||!room.open)return
  if(gpuBusy||$('openGPU').hidden){status.textContent='請先備妥上衣或下身並等候 GPU 閒置。';return}
  const frame=canvasFit(768,1024),c=frame.getContext('2d'),width=1024*512/704
  c.fillStyle='#eeeae3';c.fillRect(0,0,768,1024);c.drawImage(result,(768-width)/2,0,width,1024)
  room.close();$('meshRoom').close();$('openGPU').click()
  photoSeq++;sourceFrame=frame;gpuRender()
  $('gpuStatus').textContent='已載入姿勢成品，請確認衣物範圍再換裝。'
 }
 $('backPose').onclick=()=>room.close()
 room.onclose=()=>{ticket++;source.removeAttribute('src');$('poseFile').value='';invalidate()}
 function open(bones,angle){
  initial=project(bones,angle);$('rigRestore').click()
  if(busy)status.textContent='先前的本機工作仍在執行，請稍候。'
  room.showModal();room.scrollTop=0
 }
 return {open,project}
})()

// Build once per generation. Coordinates of both label maps match the preview.
function poseLayers(w,h,src,gen,from,to){
 const n=w*h, names=['正面五官','衣物花紋','原照背景']
 function regions(rows){
  if(!rows?.length||!rows.every(r=>r.length===rows[0].length&&r.length))throw Error('mask')
  const map=new Uint8Array(n),box={}
  for(let y=0;y<h;y++){
   const row=rows[Math.floor(y*rows.length/h)]
   for(let x=0;x<w;x++){
    const k=row[Math.floor(x*row.length/w)]
    map[y*w+x]=k
    if(![0,4,5,6,7,11].includes(k))continue
    const b=box[k]??={l:x,r:x,t:y,b:y,count:0}
    b.l=Math.min(x,b.l);b.r=Math.max(x,b.r);b.b=y;b.count++
   }
  }
  for(const b of Object.values(box)){b.w=b.r-b.l+1;b.h=b.b-b.t+1}
  // Manhattan distance to a semantic boundary, including the frame.
  const d=new Uint16Array(n)
  for(let i=0;i<n;i++){
   d[i]=Math.min(i%w&&map[i-1]===map[i]?d[i-1]:0,map[i-w]===map[i]?d[i-w]:0)+1
  }
  for(let i=n-1;i>=0;i--){
   d[i]=Math.min(d[i],1+Math.min((i+1)%w&&map[i+1]===map[i]?d[i+1]:0,map[i+w]===map[i]?d[i+w]:0))
  }
  return {map,box,d}
 }
 const a=regions(from),b=regions(to), layer=new Uint8Array(n), pixels=gen.slice(),counts=[0,0,0,0]
 function blend(i,id,alpha,j,k=j,t=0){
  if(alpha<=0)return
  layer[i]=id;counts[id]++
  for(let c=0;c<3;c++){
   const value=src[j*4+c]*(1-t)+src[k*4+c]*t
   pixels[i*4+c]+=alpha*(value-gen[i*4+c])
  }
 }
 for(const id of [11,4,5,6,7]){
  const s=a.box[id],g=b.box[id],face=id===11
  const valid=q=>q&&q.w>=24&&q.h>=30&&q.count/(q.w*q.h)>.32&&
    (!face||(q.w/q.h>.45&&q.w/q.h<1.23&&q.b<h*.47&&q.count/(q.w*q.h)>.54))
  if(!valid(s)||!valid(g)||Math.abs(Math.log(s.w*g.h/(s.h*g.w)))>(face ? .28 : .65))continue
  for(let y=g.t;y<=g.b;y++)for(let x=g.l;x<=g.r;x++){
   const i=y*w+x
   if(b.map[i]!==id)continue
   const u=(x-g.l+.5)/g.w,v=(y-g.t+.5)/g.h
   const j=(s.t+Math.floor(v*s.h))*w+s.l+Math.floor(u*s.w)
   if(a.map[j]!==id)continue
   const edge=Math.min(1,(Math.min(a.d[j],b.d[i])-1)/6)
   // Restrict face transfer to the inner oval and avoid garment seams.
   const weight=face?Math.min(1,(1-Math.hypot((u-.5)/.47,(v-.49)/.45))*4):
    .65*Math.min(1,Math.min(u,1-u,v,1-v)*6)
   blend(i,face?1:2,edge*weight,j)
  }
 }
 // Approximate newly visible background with a horizontal fill between clean samples.
 const usable=q=>q.box[0]?.count>n*.12&&q.box[0].count<n*.98&&[4,5,6,7].some(k=>q.box[k]?.count>n*.02)
 if(usable(a)&&usable(b))for(let y=0;y<h;y++){
  const clean=x=>!a.map[y*w+x]&&a.d[y*w+x]>5
  let left=-1,right=0
  for(let x=0;x<w;x++){
   const i=y*w+x
   if(clean(x))left=x
   if(b.map[i])continue
   right=Math.max(x,right)
   while(right<w&&!clean(right))right++
   const alpha=b.d[i]>Math.min(x,y,w-x-1,h-y-1)?1:Math.min(1,(b.d[i]-1)/5)
   if(!a.map[i]&&(a.d[i]>5||Math.min(x,y,w-x-1,h-y-1)<5))blend(i,3,alpha,i)
   else if(left>=0&&right<w&&right>left)blend(i,3,alpha,y*w+left,y*w+right,(x-left)/(right-left))
  }
 }
 const active=names.map((_,k)=>counts[k+1]>=100)
 return {names,active,render(flags){
  const out=gen.slice()
  for(let i=0;i<n;i++){
   const k=layer[i]-1
   if(active[k]&&flags[k])for(let c=0;c<3;c++)out[4*i+c]=pixels[4*i+c]
  }
  return out
 }}
}
