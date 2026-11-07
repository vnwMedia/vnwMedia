async function renderOverview(seq){
 const base='/api/workspaces/'+state.workspace.id+'/';
 const query='?days='+state.days;
 const dateRange=range=>range?range.startDate+' to '+range.endDate:'';
 const count=value=>Number.isFinite(value)?fmt(value):'—';
 const decimal=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
 const precise=value=>Number.isFinite(value)?decimal.format(value):'—';
 const percent=value=>Number.isFinite(value)?(value*100).toFixed(1)+'%':'—';
 const cards=[
  {key:'analytics',title:'Website analytics',source:'Google Analytics 4',icon:'▥',path:'analytics'+query,
   summary:data=>({period:'Last '+data.periodDays+' complete days, ending yesterday',
    visual:overviewTrend('Daily sessions',data.daily.map(row=>[row.dimensions[0],row.value]),
     overviewChange(data.totals.sessions,data.previous.sessions)),
    traffic:data,metrics:[['Sessions',count(data.totals.sessions)],['Active users',count(data.totals.activeUsers)],['Engagement rate',percent(data.totals.engagementRate)],['Key events',count(data.totals.keyEvents)]]})},
  {key:'seo',title:'SEO performance',source:'Google Search Console',icon:'↗',path:'search'+query+'&summary=1',
   summary:data=>({period:dateRange(data.dateRange),visual:overviewTrend('Daily search clicks',data.daily.map(row=>[row.keys[0],row.clicks]),
    overviewChange(data.totals.clicks,data.previousClicks)||'<span>Prior-period comparison unavailable</span>'),
    metrics:[['Search clicks',count(data.totals.clicks)],['Impressions',count(data.totals.impressions)],['Search CTR',percent(data.totals.ctr)],['Avg. position',data.totals.impressions>0?precise(data.totals.position):'—']]})},
  {key:'ppc',title:'Google Ads',source:'Google Ads',icon:'◎',path:'ads'+query+'&summary=1',
   summary:data=>{
    const money=new Intl.NumberFormat('en-US',{style:'currency',currency:data.currency||'USD'});
    return {period:dateRange(data.dateRange),visual:overviewTrend('Daily ad clicks',data.daily.map(row=>[row.date,row.clicks]),
     overviewChange(data.totals.clicks,data.previousClicks)||'<span>Prior-period comparison unavailable</span>'),
     metrics:[['Spend',money.format(data.totals.cost)],['Clicks',count(data.totals.clicks)],['Conversions',precise(data.totals.conversions)],['Impressions',count(data.totals.impressions)]]};
   }},
  {key:'business',title:'Business Profile',source:'Google Business Profile',icon:'⌖',status:'Not connected',
   message:'Local visibility, calls, website clicks, and direction requests.'},
  {key:'social',title:'Social media',source:'Connected social channels',icon:'▷',path:'social',summary:overviewSocialSummary}
 ];
 const statuses=new Map(cards.map(card=>[card.key,card.path?{status:'Loading',message:'Fetching report…'}:card]));
 $('#notice').hidden=true;
 $('#report').innerHTML=`<div class="overview-layout">
  <header class="overview-brief"><div><span class="overview-kicker">PERFORMANCE BRIEF</span><h2>${esc(state.workspace.name)}</h2><p>Website traffic, search visibility, advertising, local presence, and social performance.</p></div>
  <div class="overview-coverage" id="overview-coverage" role="status"></div></header>
  <div id="overview-traffic" class="overview-traffic">${overviewTraffic({status:'Loading',message:'Fetching website traffic…'})}</div>
  <div class="overview-section-title"><h2>Channel performance</h2><p>Each report shows its own date range and source.</p></div>
  <div class="overview-grid">${cards.map(card=>`<article class="card overview-card" data-overview-card="${card.key}">${overviewCard(card,statuses.get(card.key))}</article>`).join('')}</div>
 </div>`;
 const coverage=()=>{
  const results=[...statuses.values()];
  const pending=results.filter(result=>result.status==='Loading').length;
  const live=results.filter(result=>result.metrics?.some(([,value])=>value!=='—')).length;
  $('#overview-coverage').innerHTML=`<strong>${live} / ${cards.length}</strong><span>channels with live data</span>${pending?`<small>${pending} loading</small>`:''}`;
 };
 coverage();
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
  if(seq!==state.sequence)return;
  statuses.set(card.key,result);
  $('[data-overview-card="'+card.key+'"]').innerHTML=overviewCard(card,result);
  if(card.key==='analytics')$('#overview-traffic').innerHTML=overviewTraffic(result);
  coverage();
 }));
}

function overviewTraffic(result){
 const data=result.traffic;
 if(!data)return `<article class="card overview-traffic-empty"><h2>Website traffic</h2><p>${esc(result.message)}</p><button type="button" class="pill pill-outline" data-overview-open="analytics">Open Website analytics <span aria-hidden="true">↗</span></button></article>`;
 const channels=data.channels.filter(row=>Number.isFinite(row.value)&&row.value>0).sort((a,b)=>b.value-a.value);
 const total=channels.reduce((sum,row)=>sum+row.value,0);
 return `<article class="card overview-trend">
 <div class="card-head"><div><h2>Website traffic</h2><p>Daily sessions · Last ${data.periodDays} complete days</p></div><span class="source-tag">GA4</span></div>
 <div class="overview-traffic-value"><strong>${fmt(data.totals.sessions)}</strong><span>sessions</span><span class="metric-change">${delta(data.totals.sessions,data.previous.sessions)}</span></div>
 ${trendChart(data.daily)}
 </article>
 <article class="card overview-acquisition">
 <div class="card-head"><div><h2>Where traffic comes from</h2><p>Top five channels by share of reported sessions</p></div><span class="source-tag">GA4</span></div>
 ${channels.length?`<ul>${channels.slice(0,5).map(row=>{
  const share=row.value/total*100;
  return `<li><div><strong>${esc(row.dimensions[0])}</strong><span>${fmt(row.value)} <small>(${share.toFixed(1)}%)</small></span></div><span class="bar-track" aria-hidden="true"><i style="width:${share}%"></i></span></li>`;
 }).join('')}</ul>`:'<p>No acquisition data was reported for this period.</p>'}
 <button type="button" class="pill pill-outline" data-overview-open="analytics">View acquisition report <span aria-hidden="true">↗</span></button>
 </article>`;
}

function overviewChange(current,prior){
 if(!Number.isFinite(current)||!Number.isFinite(prior))return '';
 const change=current-prior;
 const amount=prior>0?`${(Math.abs(change)/prior*100).toFixed(1)}%`:fmt(Math.abs(change));
 const direction=change>0?'up':change<0?'down':'flat';
 const label=change===0?'No change':`${change>0?'↑ Up':'↓ Down'} ${amount}`;
 return `<span class="overview-change ${direction}">${label} vs. prior period</span>`;
}

function overviewTrend(label,rows,change=''){
 const points=rows.map(([date,value])=>{
  const iso=date.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
  return {day:Date.parse(iso)/86400000,value};
 }).filter(point=>Number.isFinite(point.day)&&Number.isFinite(point.value)).sort((a,b)=>a.day-b.day);
 if(points.length<2)return {label,change,detail:'Too few reported days for a trend'};
 const first=points[0].day,span=Math.max(1,points.at(-1).day-first);
 const max=Math.max(1,...points.map(point=>point.value));
 const coords=points.map(({day,value})=>({day,x:3+(day-first)*194/span,y:29-value*26/max}));
 const segments=coords.slice(1).map(({day,x,y},i)=>{
  const before=coords[i];
  return day-before.day===1?`M${before.x},${before.y}L${x},${y}`:'';
 }).join(' ');
 return {label,change,detail:`Reported range ${fmt(Math.min(...points.map(point=>point.value)))}–${fmt(Math.max(...points.map(point=>point.value)))}`,
  graphic:`<svg class="overview-mini-trend" viewBox="0 0 200 32" preserveAspectRatio="none" aria-hidden="true">
   <line x1="3" y1="29" x2="197" y2="29"/><path d="${segments}"/>
   ${coords.map(({x,y})=>`<circle cx="${x}" cy="${y}" r="1.2"/>`).join('')}
  </svg>`};
}

function overviewSocialSummary({meta,tiktok,youtube}){
 const sum=values=>{
  const numbers=values.filter(Number.isFinite);
  return numbers.length?numbers.reduce((total,value)=>total+value,0):null;
 };
 const tiktokVideos=tiktok?.videos;
 const platforms=[
  {name:'Facebook',metrics:meta?.facebook&&[['Facebook followers',meta.facebook.followers]]},
  {name:'Instagram',metrics:meta?.instagram&&[['Instagram followers',meta.instagram.followers]]},
  {name:'TikTok',metrics:Array.isArray(tiktokVideos)&&[
   ['TikTok views · lifetime',sum(tiktokVideos.map(video=>video.views))],
   ['TikTok interactions · lifetime',sum(tiktokVideos.flatMap(video=>[video.likes,video.comments,video.shares]))]
  ]},
  {name:'YouTube',metrics:youtube?.totals&&[
   ['YouTube views · 30 days',youtube.totals.views],
   ['YouTube watch time · 30 days',youtube.totals.estimatedMinutesWatched,' min']
  ]}
 ].filter(platform=>platform.metrics);
 if(platforms.length){
  const metrics=platforms.flatMap(platform=>platform.metrics.map(([label,value,unit=''])=>
   [label,Number.isFinite(value)?fmt(value)+unit:'—']));
  const youtubeTrend=youtube?.daily?.length
   ?overviewTrend('Daily YouTube views',youtube.daily.map(row=>[row.dimensions[0],row.value])):null;
  const period=Array.isArray(tiktokVideos)?'TikTok totals cover recent videos. Open the report for platform dates.':'Open the report for platform dates and details.';
  return {source:platforms.map(platform=>platform.name).join(' · '),period,
   metrics,visual:overviewSocialVisual(meta)||youtubeTrend||{label:'Engagement comparison',detail:'Two comparable periods are needed'}};
 }
 if(meta||tiktok?.error||youtube?.error)return {status:'Unavailable',message:'Social metrics could not be loaded. Open the report for details.'};
 return {status:'Not connected',message:'No live social metrics are available for this workspace yet.'};
}

function overviewSocialVisual(meta){
 for(const [channel,name] of [['instagram','Instagram interactions'],['facebook','Facebook engagements']]){
  const current=meta?.[channel]?.selected?.engagement,prior=meta?.[channel]?.prior?.engagement;
  if(!Number.isFinite(current)||!Number.isFinite(prior))continue;
  const max=Math.max(1,current,prior);
  const dates=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
  return {label:name,change:overviewChange(current,prior),
   graphic:`<div class="overview-mini-bars">${[[meta.previous,prior],[meta.current,current]].map(([range,value])=>
    `<div><span>${dates.formatRange(new Date(range.start),new Date(range.end))}</span><span class="bar-track" aria-hidden="true"><i style="width:${value/max*100}%"></i></span><strong>${fmt(value)}</strong></div>`
   ).join('')}</div>`};
 }
}

function overviewCard(card,result){
 const visual=result.visual;
 const emptyVisual=result.status==='Not connected'?'Available when connected':result.status==='Loading'?'Loading trend…':'Trend unavailable';
 return `<header class="overview-card-heading">
 <div class="overview-card-top">
  <div class="connection-icon" aria-hidden="true">${card.icon}</div><h2>${card.title}</h2>
  <span class="status${result.metrics?' connected':''}">${esc(result.status||'Live data')}</span>
 </div>
 <p>${esc(result.source||card.source)}</p>
 </header>
 <div class="overview-card-body" aria-live="polite">
 <div class="overview-card-visual${visual?.graphic?'':' is-empty'}">
  <strong>${esc(visual?.label||'Performance trend')}</strong>
  ${visual?.graphic||''}
  ${visual?.change||`<span>${esc(visual?.detail||emptyVisual)}</span>`}
 </div>
 <p>${esc(result.metrics?result.period:result.message)}</p>
 ${result.metrics?`<dl>${result.metrics.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:''}
 </div>
 <button type="button" class="pill pill-outline" data-overview-open="${card.key}" aria-label="Open ${card.title} report">Open report <span aria-hidden="true">↗</span></button>`;
}

$('#report').addEventListener('click',event=>{
 const button=event.target.closest('[data-overview-open]');
 if(button)show(button.dataset.overviewOpen);
});
