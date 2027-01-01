$('localDate').textContent=new Intl.DateTimeFormat('zh-TW',{month:'long',day:'numeric',weekday:'long'}).format(new Date())
function resetSuggestions(){
 $('tagPreview').hidden=true;$('tagPreview').removeAttribute('src')
 $('candidates').replaceChildren()
}
async function photoData(file){
 const url=URL.createObjectURL(file)
 try{return await jpeg(url)}finally{URL.revokeObjectURL(url)}
}
$('file').onchange=async()=>{
 const file=$('file').files[0]
 resetSuggestions()
 $('addError').textContent=''
 if(editingItem){$('tagPreview').src=editingItem.photo;$('tagPreview').hidden=false}
 if(!file)return
 try{
  const photo=await photoData(file)
  if(file!==$('file').files[0])return
  $('tagPreview').src=photo;$('tagPreview').hidden=false
 }catch{$('addError').textContent='無法讀取照片，請換一張。'}
}
$('add').addEventListener('close',resetSuggestions)
$('localTag').onclick=async()=>{
 const file=$('file').files[0],note=$('addError'),choices=$('candidates')
 if(!file){note.textContent='請先選取單品照。';return}
 choices.replaceChildren();note.textContent='FashionCLIP 辨識中…'
 $('tag').disabled=$('localTag').disabled=true
 try{
  const r=await api('localTag',{photo:await photoData(file)})
  if(file!==$('file').files[0]||!$('add').open)return
  if(r.error){note.textContent=r.error;return}
  note.textContent=(r.cut?'已比較原圖與去背圖。':'僅分析原圖。')+'點選符合的候選，再確認名稱與分類。'
  r.candidates.forEach((v,i)=>{
   const b=document.createElement('button')
   b.type='button';b.textContent=(i+1)+'　'+v.name
   b.onclick=()=>{
    if(v.slot==='其他'){note.textContent='尚不支援此分類，請選上衣、下身或鞋子的照片。';return}
    $('name').value=v.name;$('slot').value=v.slot
    for(const x of choices.children)x.classList.toggle('on',x===b)
    note.textContent='已填入分類與名稱，請確認顏色並補上風格。'
   }
   choices.append(b)
  })
 }catch{if(file===$('file').files[0])note.textContent='請確認本機服務或手動填寫。'}
 finally{$('tag').disabled=$('localTag').disabled=false}
}
const profileKey='wearly.silhouette.v1'
let person=null,personTicket=0
function readPerson(){
 try{
  const p=JSON.parse(localStorage.getItem(profileKey))
  if(p?.lines?.length&&p.upper&&p.lower&&p.lines.every(line=>Array.isArray(line)))return p
 }catch{}
 return null
}
function activePerson(){return $('usePerson').checked?person:null}
let fittingPhoto=false
function personControls(){
 $('sideFile').disabled=fittingPhoto||!person?.bands
 $('dropSide').hidden=!person?.side
 $('dropSide').disabled=fittingPhoto
 $('usePerson').disabled=$('storePerson').disabled=$('clearPerson').disabled=!person
 if(fittingPhoto)$('storePerson').disabled=true
 $('shape').disabled=!!activePerson()
}
function restorePerson(){
 person=readPerson();$('usePerson').checked=!!person
 $('personReport').textContent=person?.side?'已載入正面與側面模型。':person?'已載入這台裝置的輪廓。':'尚未儲存輪廓。'
 personControls()
}
restorePerson()
function drawPerson(c,p){
 const k=645/p.lines.length
 c.save()
 const gradient=c.createLinearGradient(-90,0,90,0)
 gradient.addColorStop(0,'#b0a38e');gradient.addColorStop(.5,'#e3dac8');gradient.addColorStop(1,'#b5a892')
 c.fillStyle=gradient
 p.lines.forEach((runs,y)=>{for(const [a,b] of runs)c.fillRect((a-p.center)*k,21+y*k,(b-a)*k,k+.4)})
 c.restore()
}
function personBox(p,slot,w,h){
 const k=645/p.lines.length,upper=slot==='上衣'
 const [mid,width]=upper?p.upper:p.lower
 const y=21+(upper?p.shoulder:p.hip)*k-(upper?4:9)
 const span=upper?(p.hip-p.shoulder)*k+24:Math.min(645-y,(645-y)*h/357)
 return {x:(mid-p.center)*k,y,w:Math.min(310,Math.max(w*.75,width*k*(upper?1.18:1.09))),h:Math.max(60,span)}
}
function showPerson(){
 $('realImage').hidden=true;$('stage').hidden=false
 personControls();paintFit()
}
$('usePerson').onchange=showPerson
$('dropSide').onclick=()=>{
 if(!person)return
 delete person.side;delete person.sideDetail;showPerson()
 $('personReport').textContent='目前只使用正面。按「記住輪廓」更新儲存內容。'
}
for(const field of ['personFile','sideFile'])$(field).onchange=async()=>{
 const f=$(field).files[0],side=field==='sideFile'
 if(!f||side&&!person)return
 const ticket=++personTicket,note=$('personReport')
 let stage='decode'
 fittingPhoto=true;personControls()
 note.textContent='正在本機擷取輪廓…'
 try{
  const photo=await photoData(f)
  if(ticket!==personTicket)return
  stage='api'
  const r=await api('portrait',{photo,side})
  if(ticket!==personTicket)return
  if(r.error){note.textContent=r.error+' 原設定已保留。';return}
  stage='preview'
  if(side){
   const {bands,level}=r.profile
   if(!bands||!Number.isFinite(level)||Math.abs(level-person.hip/person.lines.length)>.09||
     bands[1]>person.bands[1]*.98||bands[3]>person.bands[3]*1.1){
    note.textContent='側照比例不符或太接近正面，請確認角度和站姿。原設定已保留。';return
   }
   person={...person,side:bands,sideDetail:r.profile.detail}
  }else person=r.profile
  $('usePerson').checked=true;showPerson()
  note.textContent=(side?'雙照片建模完成。':'已套用正面，可加入側照。')+'按「旋轉查看 3D 試穿」預覽，按「記住輪廓」儲存。'
 }catch{if(ticket===personTicket)note.textContent=stage==='decode'?'請換用 JPG、PNG 或 WebP。':stage==='api'?'本機請求失敗，請確認 start.bat 正在執行，重新整理後再試。':'輪廓資料無法顯示，請確認前後端均已更新。'}
 finally{if(ticket===personTicket){fittingPhoto=false;$(field).value='';personControls()}}
}
$('storePerson').onclick=()=>{
 if(!person)return
 try{
  localStorage.setItem(profileKey,JSON.stringify(person))
  $('personReport').textContent='輪廓已儲存在此瀏覽器。'
 }catch{$('personReport').textContent='儲存空間不足或未允許本機儲存。'}
}
$('clearPerson').onclick=()=>{
 if(!confirm('移除此瀏覽器已儲存的輪廓並回到標準人台？'))return
 try{localStorage.removeItem(profileKey)}catch{$('personReport').textContent='無法移除，請檢查瀏覽器儲存設定。';return}
 personTicket++;fittingPhoto=false;$('sideFile').value='';$('personFile').value='';$('shape').value='1';restorePerson();showPerson()
}
$('studio').addEventListener('close',()=>{personTicket++;fittingPhoto=false;$('sideFile').value='';$('personFile').value='';restorePerson();$('personalPanel').open=false})
