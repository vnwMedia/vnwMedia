async function adsConnections(seq){
 const c=await api('/api/workspaces/'+state.workspace.id+'/ads-connection');if(seq!==state.sequence)return;
 const card=document.createElement('article');card.className='card';card.innerHTML=cardHead('Google Ads connection','Agency account: vnwinecoor@vnwmedia.com','GOOGLE ADS')+`<p>${c.connected?'Connected account: '+esc(c.customerId):c.googleEmail?'Google authorized; assign the client account.':'Not connected'}</p>`+(state.user?.isAdmin?`<button class="pill pill-blue" id="ads-authorize">Authorize Google Ads ↗</button><p class="fine">This portal retrieves reports only. Google’s Ads permission also allows management; the portal provides no campaign editing actions.</p>${c.googleEmail?`<p>Google account: ${esc(c.googleEmail)}</p><form class="portal-form" id="ads-customer"><label>Google Ads customer ID<input name="customerId" required pattern="[0-9-]{10,12}" placeholder="123-456-7890" value="${esc(c.customerId||'')}"></label><button class="pill pill-blue">Validate & assign Ads account</button></form><button class="pill pill-outline" id="ads-disconnect">Disconnect Google Ads</button>`:''}`:'');$('#report .connection-grid').append(card);
 $('#ads-authorize')?.addEventListener('click',()=>action(async()=>{const r=await api('/api/workspaces/'+state.workspace.id+'/ads-authorize','POST',{});const target=new URL(r.url);if(target.origin!=='https://accounts.google.com')throw new Error('Unexpected authorization destination.');location.assign(target.href);}));
 $('#ads-customer')?.addEventListener('submit',event=>{event.preventDefault();const customerId=new FormData(event.currentTarget).get('customerId');action(async()=>{await api('/api/workspaces/'+state.workspace.id+'/ads-customer','POST',{customerId});await show('connections');});});
 $('#ads-disconnect')?.addEventListener('click',()=>action(async()=>{await api('/api/workspaces/'+state.workspace.id+'/ads-connection','DELETE');await show('connections');}));
}
function adsDay(value){
 return new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z'));
}

function adsTrend(rows,metric,label,format,range){
 if(!rows.length)return '<p class="ads-empty">Google Ads returned no daily activity for this period.</p>';
 const start=Date.parse(range.startDate),span=Math.max(86400000,Date.parse(range.endDate)-start);
 const values=rows.map(row=>row[metric]);
 const min=Math.min(0,...values),max=Math.max(min+1,0,...values);
 const y=value=>138-(value-min)/(max-min)*134;
 const baseline=y(0);
 const points=rows.map(row=>[(Date.parse(row.date)-start)/span*600,y(row[metric])]);
 const line=points.map(point=>point.join(',')).join(' ');
 return `<div class="ads-chart" role="img" aria-label="${esc(label)} by day, ${esc(range.startDate)} through ${esc(range.endDate)}. Exact figures are in the daily table.">
  <div class="ads-chart-axis" aria-hidden="true"><span>${esc(format(max))}</span><span>${esc(format((max+min)/2))}</span><span>${esc(format(min))}</span></div>
  <svg viewBox="0 0 600 140" preserveAspectRatio="none" aria-hidden="true">
   ${[4,71,138].map(y=>`<line x1="0" x2="600" y1="${y}" y2="${y}"/>`).join('')}
   <polygon points="${points[0][0]},${baseline} ${line} ${points.at(-1)[0]},${baseline}"/>
   <polyline points="${line}"/>
   ${points.length===1?`<circle cx="${points[0][0]}" cy="${points[0][1]}" r="3"/>`:''}
  </svg>
  <div class="ads-chart-dates" aria-hidden="true"><span>${adsDay(range.startDate)}</span><span>${adsDay(range.endDate)}</span></div>
 </div>`;
}

function adsBarList(entries,format){
 const total=entries.reduce((sum,[,value])=>sum+value,0);
 if(!total)return '';
 return `<ul class="ads-bars">${entries.slice(0,6).map(([label,value])=>{
  const share=value/total*100;
  return `<li><div><strong>${esc(label)}</strong><span>${esc(format(value))} <small>(${share.toFixed(1)}%)</small></span></div>
   <span class="bar-track" aria-hidden="true"><i style="width:${share}%"></i></span></li>`;
 }).join('')}</ul>`;
}

function adsLabel(value){
 return value?value.toLowerCase().replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase()):'—';
}

function renderAds(data){
 const currency=new Intl.NumberFormat('en-US',{style:'currency',currency:data.currency});
 const money=value=>Number.isFinite(value)?currency.format(value):'—';
 const decimal=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
 const number=value=>Number.isFinite(value)?decimal.format(value):'—';
 const rate=value=>Number.isFinite(value)?(value*100).toFixed(2)+'%':'—';
 const t=data.totals,{startDate,endDate}=data.dateRange;
 const dateLabel=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
 const dateRange=endDate>=startDate?dateLabel.formatRange(new Date(startDate),new Date(endDate)):'No complete days yet';
 const previousLabel=data.previousDateRange?dateLabel.formatRange(new Date(data.previousDateRange.startDate),new Date(data.previousDateRange.endDate)):null;
 const compare=(key,current,format)=>{
  const prior=data.previous?.[key];
  if(!Number.isFinite(current)||!Number.isFinite(prior))return '';
  const change=current-prior;
  if(!change)return 'No change vs. prior period';
  return (change>0?'↑ ':'↓ ')+(prior>0?(Math.abs(change)/prior*100).toFixed(1)+'%':format(Math.abs(change)))+' vs. prior period';
 };
 const cols=['Campaign','Status','Spend','Impressions','Clicks','CTR','Conversions','Cost / conversion'];
 const rows=data.campaigns.map(r=>[r.name,r.status,money(r.cost),fmt(r.impressions),fmt(r.clicks),rate(r.ctr),number(r.conversions),money(r.costPerConversion)]);
 const kpis=[
  ['Ad spend',money(t.cost),compare('cost',t.cost,money)],
  ['Conversions',number(t.conversions),compare('conversions',t.conversions,number)],
  ['Cost per conversion',money(t.costPerConversion),compare('costPerConversion',t.costPerConversion,money)],
  ['Clicks',fmt(t.clicks),compare('clicks',t.clicks,number)],
  ['Impressions',fmt(t.impressions),compare('impressions',t.impressions,number)],
  ['Click-through rate',rate(t.ctr),t.impressions>0&&data.previous?.impressions>0?compare('ctr',t.ctr,rate):''],
  ['Average CPC',t.clicks>0?money(t.averageCpc):'—',t.clicks>0&&data.previous?.clicks>0?compare('averageCpc',t.averageCpc,money):''],
  ['Reported calls',data.callsError?'—':fmt(data.calls?.length||0),'From Google Ads call reporting']
 ];
 const nowParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:data.timeZone,year:'numeric',month:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 const cursor=new Date(nowParts.year+'-'+nowParts.month+'-01T00:00:00Z');
 const monthLabel=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',year:'numeric'});
 const monthOptions=Array.from({length:12},()=>{
  const value=cursor.toISOString().slice(0,7),label=monthLabel.format(cursor);
  cursor.setUTCMonth(cursor.getUTCMonth()-1);
  return `<option value="month:${value}"${data.month===value?' selected':''}>${label}</option>`;
 }).join('');
 const spend=data.campaigns.filter(campaign=>campaign.cost>0).sort((a,b)=>b.cost-a.cost);
 const calls=data.calls||[],longCalls=calls.filter(call=>call.durationSeconds>=60).length;
 const totalSeconds=calls.reduce((total,call)=>total+call.durationSeconds,0);
 const callCounts=new Map();
 for(const call of calls){
  const label=adsLabel(call.status);
  callCounts.set(label,(callCounts.get(label)||0)+1);
 }
 const callBars=adsBarList([...callCounts].sort((a,b)=>b[1]-a[1]),fmt);
 const table=(headers,body,empty)=>`<div class="table-wrap ads-table"><table><thead><tr>${headers.map(label=>`<th scope="col">${esc(label)}</th>`).join('')}</tr></thead><tbody>
  ${body||`<tr><td colspan="${headers.length}">${esc(empty)}</td></tr>`}</tbody></table></div>`;
 const daily=table(['Date','Spend','Clicks','Conversions'],data.daily.map(r=>`<tr><td>${esc(r.date)}</td><td>${money(r.cost)}</td><td>${fmt(r.clicks)}</td><td>${number(r.conversions)}</td></tr>`).join(''),'No activity returned.');
 const callHeaders=['Call date & time','End time','Seconds','Status','Campaign','Country code','Area code','Type','Placement'];
 const callRows=calls.map(c=>`<tr>${[c.start,c.end,c.durationSeconds,adsLabel(c.status),c.campaign||'—',c.countryCode||'—',c.areaCode||'—',adsLabel(c.type),adsLabel(c.displayLocation)].map(x=>`<td>${esc(x??'—')}</td>`).join('')}</tr>`).join('');
 const trendMetrics={clicks:['Clicks',number],conversions:['Conversions',number],cost:['Spend',money]};
 $('#report').innerHTML=`<div class="ads-report">
  <header class="ads-brief"><div><span class="overview-kicker">GOOGLE ADS REPORT</span><h2>${esc(state.workspace.name)}</h2>
   <p>${esc(dateRange)} · Account ${esc(data.customerId)} · ${esc(data.currency)}</p>${previousLabel?`<p>Compared with ${esc(previousLabel)}</p>`: ''}</div>
   <label>Reporting period<select id="ads-period"><optgroup label="Rolling periods">${[30,90].map(days=>
    `<option value="${days}"${!data.month&&state.days===days?' selected':''}>Last ${days} complete days</option>`).join('')}</optgroup>
    <optgroup label="Calendar months">${monthOptions}</optgroup></select></label>
  </header>
  <div class="ads-kpis">${kpis.map(([label,value,detail])=>`<article class="card"><h2>${esc(label)}</h2><strong>${esc(value)}</strong>${detail?`<p>${esc(detail)}</p>`:''}</article>`).join('')}</div>
  <div class="ads-chart-grid">
   <article class="card"><div class="ads-card-heading"><div><h2>Daily performance</h2><p>See how activity changed through the selected period.</p></div>
    <div class="ads-metric-controls" role="group" aria-label="Daily chart metric">${Object.entries(trendMetrics).map(([key,[label]])=>`<button type="button" data-ads-trend="${key}" aria-pressed="${key==='clicks'}">${label}</button>`).join('')}</div></div>
    <div id="ads-trend">${adsTrend(data.daily,'clicks','Clicks',number,data.dateRange)}</div>
    <details><summary>View daily values</summary>${daily}</details>
   </article>
   <article class="card">${cardHead('Spend by campaign',spend.length>6?'Top six campaigns by share of campaign spend':'Share of reported campaign spend','GOOGLE ADS')}
    ${adsBarList(spend.map(campaign=>[campaign.name,campaign.cost]),money)||'<p class="ads-empty">No campaign spend was reported.</p>'}
   </article>
  </div>
  <article class="card">${cardHead('Campaign performance','Spend, traffic and tracked results by campaign. Status reflects the current campaign setting.','GOOGLE ADS')}
   ${table(cols,rows.map(([name,status,...values])=>`<tr><th scope="row">${esc(name)}</th><td><span class="status${status==='ENABLED'?' connected':''}">${esc(adsLabel(status))}</span></td>${values.map(value=>`<td class="number">${esc(value)}</td>`).join('')}</tr>`).join(''),'No campaign activity returned.')}
  </article>
  <article class="card">
   <div class="ads-card-heading"><div><h2>Call reporting</h2><p>Google Ads tracked calls · ${esc(data.timeZone)}</p></div>
    <button type="button" class="pill pill-outline" data-export-calls ${calls.length?'':'disabled'}>Export call details CSV <span aria-hidden="true">↓</span></button></div>
   ${data.callsError?'<p class="ads-empty" role="alert">Google Ads call details are temporarily unavailable. Campaign results remain available above.</p>':`<div class="ads-call-summary"><dl>
    <div><dt>Reported calls</dt><dd>${fmt(calls.length)}</dd></div>
    <div><dt>Calls of 60+ seconds</dt><dd>${fmt(longCalls)}</dd></div>
    <div><dt>Average duration</dt><dd>${calls.length?fmt(totalSeconds/calls.length)+' sec':'—'}</dd></div>
   </dl>${callBars?`<div><h3>Call outcomes</h3>${callBars}</div>`:''}</div>`}
   <p class="ads-call-note">${esc(data.callNote||'')} Full caller numbers are available for eligible calls in <a href="https://support.google.com/google-ads/answer/9099302" target="_blank" rel="noopener noreferrer">Google Ads Call details ↗</a>.</p>
   ${table(callHeaders,callRows,data.callsError?'Call report unavailable.':'No calls returned by Google Ads for this period.')}
  </article>
  <p class="report-footnote">Updated ${esc(new Date(data.fetchedAt).toLocaleString('en-US',{timeZone:data.timeZone}))} · ${esc(data.timeZone)}. ${esc(data.note)}</p>
 </div>`;
 $('#period-label').hidden=true;
 $('#ads-period').onchange=event=>{
  const value=event.target.value;
  state.adsMonth=value.startsWith('month:')?value.slice(6):'';
  if(!state.adsMonth){state.days=Number(value);$('#period').value=value;}
  show('ppc');
 };
 const chartButtons=$('#report').querySelectorAll('[data-ads-trend]');
 for(const button of chartButtons)button.onclick=()=>{
  const metric=button.dataset.adsTrend,[label,format]=trendMetrics[metric];
  for(const option of chartButtons)option.setAttribute('aria-pressed',String(option===button));
  $('#ads-trend').innerHTML=adsTrend(data.daily,metric,label,format,data.dateRange);
 };
 $('[data-export-calls]').onclick=()=>{
  const rows=[['Start time ('+data.timeZone+')','End time','Duration (seconds)','Status','Caller country code','Caller area code','Caller phone number','Type','Placement','Campaign'],...calls.map(c=>[c.start,c.end,c.durationSeconds,c.status,c.countryCode||'',c.areaCode||'','Not provided by Google Ads API',c.type,c.displayLocation,c.campaign])];
  const safe=v=>'"'+String(v??'').replace(/^[=+@-]/,"'").replaceAll('"','""')+'"';
  const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='Google-Ads-calls-'+startDate+'-'+endDate+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 $('#notice').textContent='Private workspace · '+state.workspace.name+' · Google Ads';
 state.exportRows=[cols,...rows];$('#export').disabled=false;
}
