(()=>{
 const start=$('start7'),grid=$('weekGrid'),status=$('status7')
 const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
 const day=i=>{const d=new Date(start.value+'T12:00:00');d.setDate(d.getDate()+i);return d}
 start.value=iso(new Date())
 $('demo7').checked=$('demo').checked
 let busy=false
 function rows(){
  return [...grid.children].map(card=>({forecast:card.forecast,q:card.querySelector('.occasion').value,temp:card.querySelector('.degrees').value,locked:card.querySelector('.fixed')?.checked||false}))
 }
 async function update(op,args={}){
  if(busy)return
  const draft=rows()
  if(op==='weekPlan'&&draft.some(r=>!r.locked&&(r.temp===''||!Number.isInteger(+r.temp)||r.temp<-30||r.temp>55))){
   status.textContent='請輸入 −30 至 55 度的整數';return
  }
  busy=true;status.textContent='處理中…'
  grid.parentElement.inert=true
  try{
   const result=await api(op,{start:start.value,rows:draft,learn:$('learn').checked,demo:$('demo7').checked,...args})
   if(result.error){status.textContent=result.error;return}
   s=result;renderWeek()
   if(args.only||op==='weekLock')draft.forEach((r,i)=>{
    if(iso(day(i))!==(args.only||args.day)){
     grid.children[i].querySelector('.occasion').value=r.q
     grid.children[i].querySelector('.degrees').value=r.temp;putForecast(grid.children[i],r.forecast)
    }
   })
   status.textContent='已儲存至本機。'+(args.only?'其他日期的輸入仍需按整週儲存。':'')
  }catch{status.textContent='儲存失敗，請確認本機連線。'}
  finally{grid.parentElement.inert=false;busy=false}
 }
 window.renderWeek=function(){
  if(!start.value)start.value=iso(new Date())
  $('forecastReport').textContent='';grid.replaceChildren();status.textContent='氣溫預設沿用今日設定，請按預估值調整。'
  for(let i=0;i<7;i++){
   const d=day(i),key=iso(d),entry=s.calendar?.[key],lock=entry?.locked
   const card=document.createElement('article');card.className='board'
   card.innerHTML='<b>'+key+'　週'+'日一二三四五六'[d.getDay()]+'</b>'+
    '<label>場合與風格<input class="occasion" maxlength="150" style="width:100%"></label>'+
    '<label>預估 °C <input class="degrees" type="number" min="-30" max="55"></label>'
   const q=card.querySelector('.occasion'),t=card.querySelector('.degrees')
   q.value=entry?.q||([0,6].includes(d.getDay())?'休閒出遊':'上課 簡約')
   t.value=entry?.temp??$('temp').value
   card.dataset.date=key
   const wx=document.createElement('small');wx.className='wx';card.append(wx)
   putForecast(card,entry?.forecast)
   t.oninput=()=>putForecast(card,null)
   q.disabled=t.disabled=!!lock
   const controls=document.createElement('div');controls.className='line'
   function btn(label,fn){const b=document.createElement('button');b.textContent=label;b.onclick=fn;controls.append(b)}
   if(entry){
    const items=entry.ids.map(id=>s.items.find(i=>i.id===id))
    const unavailable=items.some(i=>!i||i.wash)
    const recategorized=items.some((i,n)=>i&&i.slot!==outfitSlots[n])
    const info=document.createElement('div')
    const reason=unavailable?'單品已移除或送洗，請重新安排。':recategorized?'單品分類已變更，請重新安排。':entry.why
    info.innerHTML='<p>'+items.map((i,n)=>esc(i?.name??entry.names[n])).join(' ＋ ')+'</p><div style="display:grid;grid-template-columns:repeat('+items.length+',1fr);gap:5px">'+items.map(i=>i?photo(i):'<small>已移除</small>').join('')+'</div><small>'+esc(reason)+'</small>'
    card.append(info)
    const label=document.createElement('label')
    label.innerHTML='<input class="fixed" type="checkbox"> 鎖定當天'
    const box=label.firstChild;box.checked=!!lock
    box.onchange=()=>update('weekLock',{day:key,locked:box.checked})
    controls.append(label)
    if(!unavailable&&!recategorized){
     btn('試穿',()=>fitting(entry.ids))
     if(key===iso(new Date())){
      const worn=s.logs.some(l=>l.kind==='穿過'&&l.day===key&&l.ids.join()===entry.ids.join())
      if(!worn)btn('今天穿這套',()=>update('log',{kind:'穿過',ids:entry.ids}))
      else controls.append('已穿過')
     }
    }
   }
   if(!lock)btn(entry?'重排當天':'安排當天',()=>update('weekPlan',{only:key}))
   card.append(controls);grid.append(card)
  }
 }
 $('back7').onclick=()=>{start.value=iso(day(-7));renderWeek()}
 $('next7').onclick=()=>{start.value=iso(day(7));renderWeek()}
 $('today7').onclick=()=>{start.value=iso(new Date());renderWeek()}
 start.onchange=window.renderWeek
 $('make7').onclick=()=>update('weekPlan')
 $('clear7').onclick=()=>{if(confirm('清除這七天未鎖定的安排？穿搭日誌會保留。'))update('weekClear')}
})()
