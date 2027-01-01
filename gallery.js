let savedFitId=null,fitPage=0,fitView=0,fitLabel='',ratingBusy=false
for(const key of ['historyDate','historyKind','historyText'])$(key).oninput=journal
function viewHistory(album){
 $('gallery').hidden=!album;$('history').hidden=album
 fitPage=0;journal()
}
$('prevFits').onclick=()=>{fitPage--;loadFits()}
$('nextFits').onclick=()=>{fitPage++;loadFits()}
$('albumSort').onchange=()=>{fitPage=0;loadFits()}
async function loadFits(){
 const ticket=++fitView,grid=$('fitGrid')
 grid.textContent='載入相簿中…'
 try{
  const [{rows},{status}]=await Promise.all([api('albumList'),api('fitStatus')])
  if(ticket!==fitView)return
  $('lastRating').textContent='最近一次評分 · '+status
  if($('albumSort').value==='score')rows.sort((a,b)=>(b.rating?.total??-1)-(a.rating?.total??-1))
  const pages=Math.max(1,Math.ceil(rows.length/6))
  fitPage=Math.max(0,Math.min(pages-1,fitPage))
  $('albumPage').textContent=rows.length+' 張 · '+(fitPage+1)+' / '+pages+' 頁'
  $('prevFits').disabled=!fitPage;$('nextFits').disabled=fitPage+1===pages
  grid.textContent=rows.length?'':'在本機 GPU 換裝完成後，按「存入本機相簿」。'
  for(const row of rows.slice(fitPage*6,fitPage*6+6)){
   const card=document.createElement('article'),r=row.rating
   card.className='board'
   card.innerHTML='<small>'+esc(row.time.replace('T',' '))+(row.meta?' · 批次 '+esc(row.meta.batch.slice(0,6))+' · '+row.meta.position+'/'+row.meta.batchSize:'')+'</small><h3>'+'目標 · '+esc(row.label)+'</h3>'+
    '<img style="width:100%;max-height:510px;object-fit:contain" alt="試穿成品">'+
    (r?'<p><b>'+r.total+' / 100 分</b> · '+esc(r.q)+' · '+r.temp+'°C</p><small>配色 '+r.harmony+'　場合 '+r.occasion+'　氣溫 '+r.weather+'</small><p>'+esc(r.why)+'</p><p>'+esc(r.tip)+'</p><small>'+esc(r.quality)+'</small>':'<p>尚未評分</p>')
   if(/裙|skirt/i.test(row.label)){
    const warning=document.createElement('p')
    warning.textContent='請核對是否仍呈褲型。若不符，可用單件模式手動擴大裙襬區。'
    card.append(warning)
   }
   const tools=document.createElement('div');tools.className='line';card.append(tools);grid.append(card)
   const link=document.createElement('a');link.download='Wearly-'+row.id+'.jpg'
   api('albumPhoto',{id:row.id}).then(({photo})=>{
    link.href=card.querySelector('img').src=photo;link.textContent='下載';tools.prepend(link)
   }).catch(()=>card.querySelector('img').alt='載入失敗')
   function actionButton(label,action){
    const b=document.createElement('button');b.textContent=label;tools.append(b)
    b.onclick=async()=>{b.disabled=true;try{await action()}catch{toast('操作失敗，請確認服務。')}finally{b.disabled=false}}
   }
   if(/裙|褲|skirt|trousers|jeans|shorts|pants/i.test(row.label)){
    const check=document.createElement('p');check.setAttribute('role','status');card.append(check)
    actionButton('本機核對裙褲',async()=>{
     check.textContent='正在檢查下身輪廓…'
     try{check.textContent=(await api('shapeCheck',{id:row.id})).message}
     catch{check.textContent='無法讀取相簿成品。'}
    })
   }
   if(s.ai)actionButton(r?'重新評分':'Gemini 評分',async()=>{
    const q=$('q').value.slice(0,300),temp=Number($('temp').value)
    if(ratingBusy)return toast('已有一張正在評分')
    if(!confirm('傳送此成品縮圖（可能含臉和背景）、需求「'+q+'」及 '+temp+'°C 至 Gemini？可能收費，成功會更新此張分數。'))return
    ratingBusy=true
    try{
     const result=await api('fitScore',{albumId:row.id,q,temp,consent:true})
     if(result.error)toast(result.error)
     await loadFits()
    }finally{ratingBusy=false}
   })
   actionButton('刪除',async()=>{
    if(ratingBusy)return toast('請等評分完成')
    if(!confirm('永久刪除此張本機成品與評分？'))return
    await api('albumDelete',{id:row.id});await loadFits()
   })
  }
 }catch{if(ticket===fitView)grid.textContent='無法載入相簿，請確認已重啟新版。'}
}
function itemsLabel(items){return items.filter(g=>g.i.slot!=='鞋子').map(g=>g.i.name).join(' ＋ ')}
function storeFit(frame,label,meta={}){
 const c=canvasFit(frame.naturalWidth,frame.naturalHeight)
 c.getContext('2d').drawImage(frame,0,0)
 return api('albumSave',{photo:c.toDataURL('image/jpeg',.96),label,...meta})
}
$('keepFit').onclick=async()=>{
 const frame=outputFrame
 if(!frame||gpuBusy)return
 $('keepFit').disabled=true
 try{
  const saved=await storeFit(frame,fitLabel)
  if(frame===outputFrame)savedFitId=saved.id
  if(frame===outputFrame)$('keepNote').textContent='已儲存，可至穿搭日誌查看與評分'
 }catch{if(frame===outputFrame){$('keepFit').disabled=false;$('keepNote').textContent='儲存失敗，請先下載'}}
}
function batchChoices(){
 const choices=new Map()
 for(const look of data?.looks||[]){
  const ids=look.ids.slice(0,2)
  if(ids.every(id=>item(id)))choices.set(JSON.stringify(ids),ids)
 }
 return [...choices.values()].slice(0,3)
}
$('batchFits').onclick=async()=>{
 if(gpuBusy)return
 const report=$('gpuStatus'),choices=batchChoices(),seq=photoSeq
 if(!sourceFrame||outputFrame){report.textContent='請先載入照片，並清空上次的結果。';return}
 if(!confirm('依目前排名，從同一張原圖依序試穿 '+choices.length+' 組不同上下身（鞋子維持原照），每組使用自動選取並將成品存入本機相簿。可能耗時數分鐘，請保持視窗開啟。'))return
 gpuBusy=true;$('gpuTools').disabled=$('openGPU').disabled=true
 const batch=crypto.randomUUID(),batchSize=choices.length
 let saved=0
 try{
  const source=sourceFrame.toDataURL('image/jpeg',.95)
  for(const ids of choices){
   if(seq!==photoSeq)return
   const parts=await Promise.all(ids.map(prepareGarment))
   let final=null
   const pairId=crypto.randomUUID().replaceAll('-','')
   await generatePair(source,parts,$('gpuQuality').value,api,(step,label,im)=>{
    report.textContent='第 '+(saved+1)+' / '+choices.length+' 套 · '+label
    if(step===4)final=im
   },()=>seq===photoSeq,pairId)
   if(seq!==photoSeq||!final)return
   await storeFit(final,itemsLabel(parts),{batch,batchSize,position:saved+1,pairId,ids});saved++
  }
  if(seq===photoSeq)report.textContent='已存入 '+saved+' 套，請到穿搭日誌 → 試穿相簿查看。'
 }catch(e){if(seq===photoSeq)report.textContent='已儲存 '+saved+' 套，批次停止。'+e.message}
 finally{gpuBusy=false;$('gpuTools').disabled=$('openGPU').disabled=false}
}