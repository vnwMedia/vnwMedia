async function renderOverview(seq){
 const base='/api/workspaces/'+state.workspace.id+'/';
 const query='?days='+state.days;
 const dateRange=range=>range?range.startDate+' to '+range.endDate:'';
 const count=value=>Number.isFinite(value)?fmt(value):'—';
 const decimal=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
 const cards=[
  {key:'analytics',title:'Website analytics',source:'Google Analytics 4',icon:'▥',path:'analytics'+query,
   summary:data=>({period:'Last '+data.periodDays+' complete days, ending yesterday',
    metrics:[['Sessions',count(data.totals.sessions)],['Active users',count(data.totals.activeUsers)],['Key events',count(data.totals.keyEvents)]]})},
  {key:'seo',title:'SEO performance',source:'Google Search Console',icon:'↗',path:'search'+query+'&summary=1',
   summary:data=>({period:dateRange(data.dateRange),metrics:[['Search clicks',count(data.totals.clicks)],['Impressions',count(data.totals.impressions)],['Search CTR',Number.isFinite(data.totals.ctr)?(data.totals.ctr*100).toFixed(1)+'%':'—']]})},
  {key:'ppc',title:'Google Ads',source:'Google Ads',icon:'◎',path:'ads'+query+'&summary=1',
   summary:data=>({period:dateRange(data.dateRange),metrics:[['Spend',new Intl.NumberFormat('en-US',{style:'currency',currency:data.currency||'USD'}).format(data.totals.cost)],['Clicks',count(data.totals.clicks)],['Conversions',decimal.format(data.totals.conversions)]]})},
  {key:'business',title:'Business Profile',source:'Google Business Profile',icon:'⌖',status:'Not connected',
   message:'Local visibility, calls, website clicks, and direction requests.'},
  {key:'social',title:'Social media',source:'Connected social channels',icon:'▷',path:'social',summary:data=>{
   const metrics=[];
   const facebook=data.meta?.facebook,instagram=data.meta?.instagram;
   if(facebook)metrics.push(['Facebook followers',count(facebook.followers)]);
   if(instagram)metrics.push(['Instagram followers',count(instagram.followers)]);
   if(Array.isArray(data.tiktok?.videos)){
    const views=data.tiktok.videos.map(video=>video.views).filter(Number.isFinite);
    metrics.push(['TikTok video views',views.length?fmt(views.reduce((sum,value)=>sum+value,0)):'—']);
   }
   if(metrics.length)return {period:'Current followers and lifetime views for recently returned TikTok videos.',metrics};
   if(data.meta||data.tiktok?.error)return {status:'Unavailable',message:'Social metrics could not be loaded. Open the report for details.'};
   return {status:'Not connected',message:'No live social metrics are available for this workspace yet.'};
  }}
 ];
 $('#notice').textContent='Private workspace · '+state.workspace.name+' · Channel overview';
 $('#report').innerHTML='<div class="overview-grid">'+cards.map(card=>`<article class="card overview-card" data-overview-card="${card.key}">${overviewCard(card,card.path?{status:'Loading',message:'Fetching report…'}:card)}</article>`).join('')+'</div>';
 await Promise.all(cards.filter(card=>card.path).map(async card=>{
  let result;
  try{
   result=card.summary(await api(base+card.path));
  }catch(error){
   if(error.code==='sign_in_required')throw error;
   const notConnected=error.code?.endsWith('_not_connected');
   const reconnect=error.code==='google_reauthorization_required';
   const pending=error.code==='ads_production_approval_required';
   result={
    status:notConnected?'Not connected':reconnect?'Reconnect required':pending?'Approval required':'Unavailable',
    message:notConnected?'This reporting source has no account assigned to this workspace.':error.message
   };
  }
  if(seq===state.sequence)$('[data-overview-card="'+card.key+'"]').innerHTML=overviewCard(card,result);
 }));
}

function overviewCard(card,result){
 return `<div class="card-head"><div><div class="connection-icon" aria-hidden="true">${card.icon}</div><h2>${card.title}</h2><p>${card.source}</p></div><span class="status${result.metrics?' connected':''}">${esc(result.status||'Live data')}</span></div>
 <div class="overview-card-body" aria-live="polite">${result.metrics?`<p>${esc(result.period)}</p><dl>${result.metrics.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:`<p>${esc(result.message)}</p>`}</div>
 <button type="button" class="pill pill-outline" data-overview-open="${card.key}">Open ${card.title} <span aria-hidden="true">↗</span></button>`;
}

$('#report').addEventListener('click',event=>{
 const button=event.target.closest('[data-overview-open]');
 if(button)show(button.dataset.overviewOpen);
});
