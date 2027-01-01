function wardrobeAdvice(items){
 const owned=items.filter(i=>i.photo&&!i.catalog)
 const slots=['上衣','下身','鞋子']
 const counts=slots.map(slot=>owned.filter(i=>i.slot===slot).length)
 const available=slots.map(slot=>owned.filter(i=>i.slot===slot&&!i.wash).length)
 const combinations=a=>a.reduce((n,x)=>n*x,1)
 const tips=[]
 if(!owned.length)return ['還沒有個人衣物。先拍照加入常穿的上衣、下身和鞋子，再看看哪些單品值得添購。']
 tips.push(slots.map((k,j)=>k+' '+available[j]+'/'+counts[j]).join('　')+'（可穿／已登錄）')
 const missing=slots.filter((_,j)=>!counts[j])
 const jackets=owned.filter(i=>i.slot===outerwearSlot)
 if(jackets.length)tips.push('選配外套 '+jackets.filter(i=>!i.wash).length+'/'+jackets.length+'（可穿／已登錄）')
 const washing=slots.filter((_,j)=>counts[j]&&!available[j])
 if(washing.length)tips.push(washing.join('、')+'都在送洗，洗好後再評估是否需要添購。')
 if(missing.length){
  tips.push('尚未登錄'+missing.join('、')+'。請先確認家中是否已有合適的單品。')
 }else{
  const gains=counts.map((_,i)=>combinations(counts.map((n,j)=>n+Number(i===j)))-combinations(counts))
  const best=Math.max(...gains)
  tips.push('目前可組 '+combinations(available)+' 套基本搭配。若全部洗好，再添一件'+slots.filter((_,i)=>gains[i]===best).join('或')+'，最多增加 '+best+' 種組合。僅計件數，未篩選風格。')
 }
 const examples=['素色襯衫','深色直筒長褲','素面休閒鞋']
 slots.forEach((slot,j)=>{
  if(counts[j]===1&&owned.some(i=>i.slot===slot&&i.name.includes(examples[j])))return
  if(counts[j]===Math.min(...counts)&&counts[j]<=1)tips.push('若確實需要替換'+slot+'，可先試搭'+examples[j]+'，確認能配現有衣物再買。')
 })
 return tips
}
function showInsights(){
 $('insights').innerHTML=wardrobeAdvice(s.items).map(t=>'<p>'+esc(t)+'</p>').join('')+'<small>只統計個人衣物，排除示範與商品庫試搭。</small>'
}
$('verifyShape').onclick=async()=>{
 const frame=outputFrame,box=$('shapeReport')
 if(!frame||gpuBusy)return
 box.textContent='本機檢查中…'
 try{
  const r=await api('shapeCheck',{photo:fitJPEG(frame),label:fitLabel})
  if(frame===outputFrame)box.textContent=r.message
 }catch{if(frame===outputFrame)box.textContent='請確認本機服務與 SegFormer。'}
}
function forecastFor(daily,key,city){
 const i=daily.time.indexOf(key)
 if(i<0)return null
 const [low,high,mean,rain]=['temperature_2m_min','temperature_2m_max','temperature_2m_mean','precipitation_probability_max'].map(k=>daily[k]?.[i])
 if(![low,high,mean].every(Number.isFinite)||mean< -30||mean>55||low>high)return null
 return {city,low:Math.round(low),high:Math.round(high),mean:Math.round(mean),rain:Number.isFinite(rain)&&rain>=0&&rain<=100?Math.round(rain):null}
}
function putForecast(card,f){
 card.forecast=f
 card.querySelector('.wx').textContent=f?f.city+' · '+f.low+'～'+f.high+'°C'+(f.rain===null?'':' · 最高降雨機率 '+f.rain+'%')+(f.high-f.low>=8?' · 建議帶薄外套':'')+(f.rain>=50?' · 記得帶傘':''):'手動設定'
}
const cities=$('forecastCity')
cities.innerHTML=$('city').innerHTML
cities.value=$('city').value
$('forecast7').onclick=async()=>{
 const btn=$('forecast7'),report=$('forecastReport'),cards=[...$('weekGrid').children]
 const [latitude,longitude]=cities.value.split(','),city=cities.selectedOptions[0].text
 const query=new URLSearchParams({latitude,longitude,timezone:'Asia/Taipei',forecast_days:16,daily:'temperature_2m_min,temperature_2m_max,temperature_2m_mean,precipitation_probability_max'})
 btn.disabled=true;report.textContent='正在查詢…'
 try{
  const response=await fetch('https://api.open-meteo.com/v1/forecast?'+query,{signal:AbortSignal.timeout(10000)})
  if(!response.ok)throw Error()
  const {daily}=await response.json()
  if(!Array.isArray(daily?.time))throw Error()
  if(cards.some(c=>!c.isConnected)||city!==cities.selectedOptions[0].text){report.textContent='日期或城市已改變，請重新查詢。';return}
  let n=0
  for(const card of cards){
   const input=card.querySelector('.degrees')
   if(input.disabled)continue
   const f=forecastFor(daily,card.dataset.date,city)
   if(!f)continue
   input.value=f.mean;putForecast(card,f);n++
  }
  report.textContent='已帶入 '+n+' 天。鎖定或無資料日期維持原設定。請按「安排並儲存七天」套用。'
 }catch{report.textContent='查詢失敗，保留原設定。可手動填入各日氣溫。'}
 finally{btn.disabled=false}
}
