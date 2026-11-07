async function renderSocial(seq){
 const range=state.metaRange;
 const query=range?.workspace===state.workspace.id?`?${new URLSearchParams({start:range.start,end:range.end})}`:'';
 const {channels,meta,tiktok,tiktokHistory,tiktokCanConnect,youtube,youtubeCanConnect,youtubeSetupRequired}=await api('/api/workspaces/'+state.workspace.id+'/social'+query);
 if(seq!==state.sequence)return;
 const platforms={
  facebook:['Facebook','Page views, followers and recent post shares.'],
  instagram:['Instagram','Followers, recent posts, likes and comments.'],
  tiktok:['TikTok','Public video views, likes, comments and shares.'],
  linkedin:['LinkedIn','Company Page visits, followers and post engagement.'],
  youtube:['YouTube','Video views, engagement, watch time and subscriber activity.']
 };
 const keys=Object.keys(channels);
 $('#report').innerHTML=(meta?.current?renderSocialDates(meta):'')+'<div class="connection-grid">'+(keys.length?keys:['youtube','tiktok']).map(key=>{
  const [name,description]=platforms[key];
  const url=channels[key];
  if(key==='tiktok'&&(tiktok||tiktokCanConnect))return renderTiktokCard(tiktok,tiktokCanConnect,url,tiktokHistory);
  if(key==='youtube'&&(youtube||youtubeCanConnect||youtubeSetupRequired))return renderYouTubeCard(youtube,youtubeCanConnect,url);
  const report=meta?.[key],unavailable=meta&&Object.hasOwn(meta,key)&&!report;
  const status=unavailable?'Meta could not return this report. Check the portal’s reporting access.':url?'Channel identified. Reporting authorization is pending.':'No channel assigned to this workspace.';
  const badge=report?'LIVE DATA':unavailable?'UNAVAILABLE':url?'AUTHORIZATION PENDING':'NOT CONNECTED';
  return `<article class="card${report?' social-meta-card':''}">${cardHead(name,description,badge)}${report?renderMetaPosts(key,report,meta):`<p>${status}</p>`}${url?`<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open ${name} channel ↗</a></p>`:''}</article>`;
 }).join('')+'</div>';
 $('#youtube-connect')?.addEventListener('click',async event=>{
  const button=event.currentTarget;button.disabled=true;
  try{
   if(!$('#youtube-privacy').checked){
    $('#youtube-status').textContent='Review and accept the portal privacy policy before connecting.';
    button.disabled=false;
    return;
   }
   const {url}=await api('/api/workspaces/'+state.workspace.id+'/youtube-authorize','POST',{acceptPrivacy:true});
   const target=new URL(url);
   if(target.origin!=='https://accounts.google.com')throw new Error('Unexpected authorization destination');
   location.assign(target.href);
  }catch{
   button.disabled=false;$('#youtube-status').textContent='Could not open YouTube authorization. Try again.';
  }
 });
 $('#youtube-disconnect')?.addEventListener('click',async event=>{
  const button=event.currentTarget;button.disabled=true;
  try{
   await api('/api/workspaces/'+state.workspace.id+'/youtube-connection','DELETE');
   await show('social');
  }catch{
   button.disabled=false;$('#youtube-status').textContent='Could not disconnect YouTube. Try again.';
  }
 });
 $('#tiktok-connect')?.addEventListener('click',async event=>{
  const button=event.currentTarget;button.disabled=true;
  try{
   const {url}=await api('/api/workspaces/'+state.workspace.id+'/tiktok-authorize','POST',{});
   location.assign(url);
  }catch{
   button.disabled=false;$('#tiktok-status').textContent='Could not open TikTok authorization. Try again.';
  }
 });
 const applyRange=(start,end)=>{
  state.metaRange={workspace:state.workspace.id,start,end};
  show('social');
 };
 $('#meta-month')?.addEventListener('change',event=>{
  const select=event.currentTarget;
  if(!select.value){
   $('#meta-date-editor').open=true;
   $('#meta-date-range input').focus();
   select.value=select.dataset.selected;
   return;
  }
  const [start,end]=select.value.split('/');
  applyRange(start,end);
 });
 $('#meta-date-range')?.addEventListener('submit',event=>{
  event.preventDefault();
  const data=new FormData(event.currentTarget),start=data.get('start'),end=data.get('end');
  const days=(Date.parse(end)-Date.parse(start))/86400000+1;
  if(!Number.isFinite(days)||days<1||days>30){$('#meta-date-message').textContent='Choose a date range of 1 to 30 days.';return;}
  applyRange(start,end);
 });
 $('#meta-date-reset')?.addEventListener('click',()=>{state.metaRange=null;show('social');});
 $('#notice').textContent='Private workspace · '+state.workspace.name+' · Social media';
}

function renderYouTubeCard(report,canConnect,url){
 const params=new URLSearchParams(location.search);
 const outcomes={
  cancelled:'YouTube authorization was cancelled.',
  'wrong-account':'Choose the Google account that owns the VNW Media YouTube channel.',
  'wrong-channel':'The selected YouTube channel does not match '+new URL(url).pathname.slice(1)+'.',
  permissions:'Grant both read-only YouTube permissions to connect.',
  failed:'YouTube could not verify the report. Check API access and try again.'
 };
 const outcome=params.get('workspace')===state.workspace.id&&Object.hasOwn(outcomes,params.get('youtube'))?outcomes[params.get('youtube')]:null;
 const live=report&&!report.error;
 const handle=new URL(url).pathname.slice(1);
 const message=outcome||(report?.error==='reconnect'?'YouTube access needs to be authorized again.':report?.error?'YouTube reports are temporarily unavailable.':live?'':canConnect?'Connect '+handle+' to read channel and video reports.':'The portal’s dedicated YouTube authorization is awaiting setup.');
 const count=value=>Number.isFinite(value)?fmt(value):'—';
 const controls=canConnect?`<label><input type="checkbox" id="youtube-privacy"> I agree to the <a href="/privacy-policy/" target="_blank" rel="noopener">portal privacy policy</a>.</label>
 <div class="intro-actions"><button type="button" class="pill pill-outline" id="youtube-connect">${report?'Reconnect YouTube':'Connect YouTube'} <span aria-hidden="true">↗</span></button>${report?'<button type="button" class="pill pill-outline" id="youtube-disconnect">Revoke YouTube access</button>':''}</div>`:'';
 return `<article class="card social-meta-card">${cardHead('YouTube',live?`${esc(report.name)} · ${esc(handle)}`:esc(handle),live?'LIVE DATA':report?'UNAVAILABLE':'NOT CONNECTED')}
 <p id="youtube-status" role="status">${esc(message)}</p>
 ${live?`<section><h3>Channel activity</h3><p>${esc(report.startDate)} to ${esc(report.endDate)} · YouTube Analytics may lag by a few days.</p>
 <div class="table-wrap"><table><thead><tr><th>Views</th><th>Watch time</th><th>Likes</th><th>Comments</th><th>Shares</th><th>Subscribers gained</th><th>Subscribers lost</th></tr></thead><tbody><tr>
 <td>${count(report.totals.views)}</td><td>${Number.isFinite(report.totals.estimatedMinutesWatched)?fmt(report.totals.estimatedMinutesWatched)+' min':'—'}</td>
 <td>${count(report.totals.likes)}</td><td>${count(report.totals.comments)}</td><td>${count(report.totals.shares)}</td>
 <td>${count(report.totals.subscribersGained)}</td><td>${count(report.totals.subscribersLost)}</td></tr></tbody></table></div>
 ${report.daily.length?trendChart(report.daily):''}</section>
 <section><h3>Recent public videos</h3><p>Lifetime video counts · Current channel subscribers ${count(report.subscribers)}</p>
 ${report.videos.length?`<div class="table-wrap"><table><thead><tr><th>Video</th><th>Published</th><th>Views</th><th>Likes</th><th>Comments</th></tr></thead><tbody>
 ${report.videos.map(video=>`<tr><td><a href="${esc(video.url)}" target="_blank" rel="noopener noreferrer">${esc(video.title)}</a></td><td>${esc(video.date)}</td><td>${count(video.views)}</td><td>${count(video.likes)}</td><td>${count(video.comments)}</td></tr>`).join('')}
 </tbody></table></div>`:'<p>No public videos were returned from the recent uploads.</p>'}</section>`:''}
 ${controls}<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open YouTube channel ↗</a></p></article>`;
}

function renderTiktokCard(report,canConnect,url,history){
 const live=Array.isArray(report?.videos);
 const callback=new URLSearchParams(location.search).get('tiktok');
 const outcomes={'wrong-account':'TikTok authorized a different account. Sign in as @vnwmedia and try again.',permissions:'Approve all three reporting permissions to connect.',cancelled:'TikTok authorization was cancelled.',failed:'TikTok authorization could not be completed.',
  'app-credentials':'TikTok rejected the test app credentials.',
  'token-request':'TikTok rejected the request to exchange the authorization code.',
  'token-response':'TikTok did not return usable reporting credentials.',
  'profile-response':'TikTok did not return the authorized profile.',
  'video-response':'TikTok did not return the public video report.',
  expired:'TikTok could not use this authorization. Try connecting again.',
  busy:'Another TikTok connection is in progress. Try again in a moment.',
  storage:'The portal could not save the TikTok connection.'};
 const error=Object.hasOwn(outcomes,callback)?outcomes[callback]:report?.error==='reconnect'?'TikTok authorization expired. Reconnect @vnwmedia.':report?.error?'TikTok metrics are temporarily unavailable.':'';
 const count=n=>Number.isFinite(n)?fmt(n):'—';
 const videos=live?report.videos.map(video=>({...video,date:tiktokVideoDate(video.publishedAt)})):[];
 const rows=videos.map(video=>{
  const title=esc(video.title);
  return `<tr><td>${video.url?`<a href="${esc(video.url)}" target="_blank" rel="noopener noreferrer">${title}</a>`:title}</td><td>${video.date||'—'}</td><td class="number">${count(video.views)}</td><td class="number">${count(video.likes)}</td><td class="number">${count(video.comments)}</td><td class="number">${count(video.shares)}</td></tr>`;
 }).join('');
 return `<article class="card${live||history?.firstSnapshot?' social-meta-card tiktok-report-card':''}">${cardHead('TikTok','Public video views, likes, comments and shares.',live?'LIVE DATA':'AUTHORIZATION PENDING')}
  <p id="tiktok-status" role="status">${esc(error|| (live?`@vnwmedia · Updated ${new Date(report.fetchedAt).toLocaleString()}`:'Authorize @vnwmedia to load video reporting.'))}</p>
  ${canConnect?`<button id="tiktok-connect" class="pill ${live?'pill-outline':'pill-blue'}" type="button">${live?'Reconnect TikTok':'Authorize TikTok'}</button>`:''}
  ${history?renderTiktokHistory(history):''}
  ${live?`<p>Lifetime totals for the latest ${videos.length} public videos returned by TikTok (up to 20). The Meta date filter applies to Facebook and Instagram.</p>${renderTiktokCharts(videos)}<details><summary>View all reported videos</summary><div class="table-wrap"><table><thead><tr><th>Video</th><th>Published</th><th class="number">Views</th><th class="number">Likes</th><th class="number">Comments</th><th class="number">Shares</th></tr></thead><tbody>${rows||'<tr><td colspan="6">TikTok returned no public videos.</td></tr>'}</tbody></table></div></details>`:''}
  <p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open TikTok channel ↗</a></p></article>`;
}

function renderTiktokHistory(history){
 const metrics=[['views','Views'],['likes','Likes'],['comments','Comments'],['shares','Shares']];
 const engagement=row=>metrics.slice(1).every(([key])=>Number.isFinite(row[key]))?row.likes+row.comments+row.shares:null;
 const rows=history.daily.filter(row=>row.day>history.firstSnapshot&&row.day<=history.lastSnapshot).slice(-30);
 const number=value=>Number.isFinite(value)?fmt(value):'—';
 const signed=value=>value>0?'+'+fmt(value):fmt(value);
 const totals=metrics.map(([key,label])=>{
  const selected=history.current[key],prior=history.prior[key];
  const comparable=selected.days===history.current.days&&prior.days===history.prior.days;
  return `<tr><th scope="row">${label}</th><td class="number">${number(selected.total)} <small>(${selected.days}/${history.current.days} days)</small></td><td class="number">${number(prior.total)} <small>(${prior.days}/${history.prior.days} days)</small></td><td class="number">${comparable?signed(selected.total-prior.total):'—'}</td></tr>`;
 });
 const period=({start,end})=>`${start} to ${end}`;
 return `<section class="tiktok-history"><h3>TikTok trends over time</h3>
 <p>${history.lastSnapshot?`Latest reading: ${history.lastSnapshot} (Eastern time).`:'Waiting for the first daily reading.'} Changes begin after two consecutive readings.</p>
 <p>Daily values are net changes between readings for videos present in both. Missing days or counts stay blank. These figures cover recent public videos returned by TikTok.</p>
 ${rows.length?`<div class="tiktok-charts">
  <section><h3>Daily views</h3>${renderTiktokDailyLine(rows,row=>row.views,'Daily net change in views')}</section>
  <section><h3>Daily engagement</h3><p>Likes, comments and shares combined.</p>${renderTiktokDailyLine(rows,engagement,'Daily net change in likes, comments and shares')}</section>
 </div><details><summary>View daily values</summary><div class="table-wrap"><table><thead><tr><th>Date</th>${metrics.map(([,label])=>`<th class="number">${label}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr><td>${row.day}</td>${metrics.map(([key])=>`<td class="number">${number(row[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`:''}
 <h4>Month-to-date comparison</h4>
 <p>Matching days of each month. Change appears when both periods have a reading for every day.</p>
 <div class="table-wrap"><table><thead><tr><th>Metric</th><th class="number">${period(history.current)}</th><th class="number">${period(history.prior)}</th><th class="number">Change</th></tr></thead><tbody>${totals.join('')}</tbody></table></div>
 </section>`;
}

function renderTiktokDailyLine(rows,metric,label){
 const values=rows.map(metric);
 const available=values.filter(Number.isFinite);
 if(!available.length)return '<p>Waiting for comparable readings.</p>';
 const low=Math.min(0,...available),high=Math.max(1,...available),left=45,right=440,top=12,bottom=118;
 const y=value=>bottom-(value-low)/(high-low)*(bottom-top);
 const x=index=>rows.length===1?(left+right)/2:left+index*(right-left)/(rows.length-1);
 const marks=values.map((value,index)=>{
  if(!Number.isFinite(value))return '';
  const previous=values[index-1];
  return `${Number.isFinite(previous)?`<line class="chart-line" x1="${x(index-1)}" y1="${y(previous)}" x2="${x(index)}" y2="${y(value)}"/>`:''}<circle cx="${x(index)}" cy="${y(value)}" r="3" fill="var(--blue)"><title>${rows[index].day} · ${fmt(value)}</title></circle>`;
 });
 return `<svg class="chart" viewBox="0 0 452 145" role="img" aria-label="${label}. Exact counts are in the daily values table.">
 ${[...new Set([low,0,high])].map(value=>`<line class="chart-grid" x1="${left}" x2="${right}" y1="${y(value)}" y2="${y(value)}"/><text x="0" y="${y(value)+3}">${fmt(value)}</text>`).join('')}
 ${marks.join('')}<text x="${left}" y="138">${rows[0].day}</text>${rows.length>1?`<text text-anchor="end" x="${right}" y="138">${rows.at(-1).day}</text>`:''}</svg>`;
}

function tiktokVideoDate(timestamp){
 const date=new Date(timestamp*1000);
 return Number.isFinite(timestamp)&&Number.isFinite(date.getTime())?date.toISOString().slice(0,10):'';
}

function renderTiktokCharts(videos){
 if(!videos.length)return '<p>TikTok returned no public videos.</p>';
 const totals=[['Views','views'],['Likes','likes'],['Comments','comments'],['Shares','shares']].map(([label,key])=>{
  const counts=videos.map(video=>video[key]).filter(Number.isFinite);
  return [label,counts.length?counts.reduce((sum,value)=>sum+value,0):null];
 });
 const breakdown=totals.slice(1).filter(([,value])=>value!==null);
 const dated=videos.filter(video=>video.date&&Number.isFinite(video.views)).sort((a,b)=>a.date.localeCompare(b.date));
 const ranking=renderSocialRanking('Top videos by views',videos,video=>video.views,'views',
  'The five most viewed videos in this report.', 'Video');
 return `<dl class="tiktok-totals">${totals.map(([label,value])=>`<div><dt>${label}</dt><dd>${value===null?'—':fmt(value)}</dd></div>`).join('')}</dl>
 <div class="tiktok-charts">
  <section><h3>Views by video</h3><p>Each point shows a video's lifetime views, ordered by publish date.</p>
  ${dated.length?renderTiktokViewsLine(dated):'<p>TikTok returned no dated view counts.</p>'}</section>
  <section><h3>Engagement breakdown</h3><p>Share of reported likes, comments and shares.</p>
  ${renderSocialDonut(breakdown,'TikTok returned no likes, comments or shares for these videos.')}</section>
  ${ranking}
 </div>`;
}

function renderTiktokViewsLine(videos){
 const left=44,right=442,top=14,bottom=124;
 const maximum=Math.max(1,...videos.map(video=>video.views));
 const points=videos.map((video,index)=>({
  x:videos.length===1?(left+right)/2:left+index*(right-left)/(videos.length-1),
  y:bottom-video.views/maximum*(bottom-top),video
 }));
 const line=points.map(({x,y})=>`${x},${y}`).join(' ');
 return `<svg class="chart" viewBox="0 0 454 152" role="img" aria-label="Lifetime views per video in publish order. Exact counts are in the video table.">
  ${[0,.5,1].map(fraction=>{
   const y=bottom-fraction*(bottom-top);
   return `<line class="chart-grid" x1="${left}" x2="${right}" y1="${y}" y2="${y}"/><text x="0" y="${y+3}">${fmt(maximum*fraction)}</text>`;
  }).join('')}
  <polyline class="chart-line" points="${line}"/>
  ${points.map(({x,y,video})=>`<circle cx="${x}" cy="${y}" r="3" fill="var(--blue)"><title>${video.date} · ${fmt(video.views)} views · ${esc(video.title?.slice(0,90)||'TikTok video')}</title></circle>`).join('')}
  <text x="${left}" y="146">${videos[0].date}</text>
  ${videos.length>1?`<text text-anchor="end" x="${right}" y="146">${videos.at(-1).date}</text>`:''}
 </svg>`;
}

function socialMonthRanges({earliest,latest}){
 const today=new Date(Date.parse(latest)+86400000);
 const year=today.getUTCFullYear();
 const monthLabel=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
 const ranges=[];
 for(let month=today.getUTCMonth();;month--){
  const first=new Date(Date.UTC(year,month,1));
  const start=first.toISOString().slice(0,10);
  if(start<earliest)break;
  const days=Math.min(30,new Date(Date.UTC(year,month+1,0)).getUTCDate(),new Date(Date.UTC(year,month,0)).getUTCDate());
  const monthEnd=new Date(Date.UTC(year,month,days)).toISOString().slice(0,10);
  const end=monthEnd<latest?monthEnd:latest;
  ranges.push({label:monthLabel.format(first),value:`${start}/${end}`,disabled:start>end});
 }
 return ranges;
}

function renderSocialDates(meta){
 const dateFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
 const yearFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
 const sameYear=[meta.current.start,meta.current.end,meta.previous.start,meta.previous.end].every(date=>date.slice(0,4)===meta.current.start.slice(0,4));
 const period=({start,end})=>esc((sameYear?dateFormat:yearFormat).formatRange(new Date(start),new Date(end)));
 const dateInput=(name,label,value)=>`<label style="display:grid;gap:4px;font-size:11px">${label}<input name="${name}" type="date" min="${esc(meta.earliest)}" max="${esc(meta.latest)}" value="${esc(value)}" required></label>`;
 const months=socialMonthRanges(meta),current=`${meta.current.start}/${meta.current.end}`;
 const selected=months.some(month=>month.value===current)?current:'';
 return `<div class="card" style="position:relative;display:flex;width:fit-content;max-width:100%;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-bottom:16px;padding:6px 10px;font-size:12px">
  <select id="meta-month" aria-label="Month" data-selected="${esc(selected)}" style="margin:0;width:9rem;max-width:100%;padding:4px 6px">${months.map(({label,value,disabled})=>`<option value="${esc(value)}"${value===selected?' selected':''}${disabled?' disabled':''}>${esc(label)}${disabled?' · No complete days':''}</option>`).join('')}<option value=""${selected?'':' selected'}>Custom dates</option></select>
  <span><strong>${period(meta.current)}</strong> <span title="${esc(meta.comparison)}">vs. ${period(meta.previous)}${sameYear?`, ${esc(meta.current.start.slice(0,4))}`:''}</span></span>
  <details id="meta-date-editor">
  <summary style="display:block;cursor:pointer;font-weight:600;color:#006c91">Change dates <span aria-hidden="true">▾</span></summary>
  <div class="card" style="position:absolute;inset-inline-start:0;top:calc(100% + 6px);z-index:5;width:min(25rem,calc(100vw - 36px));padding:12px;box-shadow:0 6px 20px #0002">
  <form id="meta-date-range" style="display:flex;align-items:end;flex-wrap:wrap;gap:8px">
   ${dateInput('start','Start date',meta.current.start)}${dateInput('end','End date',meta.current.end)}
   <button class="pill pill-blue" type="submit">Apply dates</button><button class="pill pill-outline" id="meta-date-reset" type="button">Reset dates</button>
   <span id="meta-date-message" role="status"></span>
  </form>
  <p class="fine" style="margin-top:8px">Select up to 30 complete days. Some older metrics may be unavailable from Meta.</p>
  </div>
  </details>
 </div>`;
}

function renderSocialComparison(report,facebook){
 if(!report.selected||!report.prior)return '';
 const format=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
 const value=n=>Number.isFinite(n)?format.format(n):'Unavailable';
 const metrics=[['reach',facebook?'Average daily reach':'Accounts reached'],['followers','Net followers gained'],['engagement',facebook?'Post engagements':'Content interactions']].map(([key,name])=>{
  const selected=report.selected[key],prior=report.prior[key];
  const change=Number.isFinite(selected)&&Number.isFinite(prior)?selected-prior:null;
  const percent=change!=null&&prior>0&&key!=='followers'?` (${change>0?'+':''}${format.format(change/prior*100)}%)`:'';
  return {name,selected,prior,change,delta:change==null?'—':`${change>0?'+':''}${value(change)}${percent}`};
 });
 const rows=metrics.map(({name,selected,prior,delta})=>`<tr><th scope="row">${name}</th><td class="number">${value(selected)}</td><td class="number">${value(prior)}</td><td class="number">${delta}</td></tr>`);
 return `<section><h3>Period comparison</h3>${renderSocialComparisonChart(metrics,value)}<div class="table-wrap"><table><thead><tr><th>Metric</th><th class="number">Selected</th><th class="number">Prior</th><th class="number">Change</th></tr></thead><tbody>${rows.join('')}</tbody></table></div><p class="fine">${facebook?'Facebook reach is average daily unique viewers.':'Instagram reach is unique accounts over the selected range.'} Net followers are follows minus unfollows.</p></section>`;
}

function renderSocialComparisonChart(metrics,value){
 const entries=metrics.map(({name,selected,prior,change,delta})=>{
  const direction=change==null?'Unavailable':change>0?'↑ Up':change<0?'↓ Down':'→ No change';
  const color=change>0?'#08634f':change<0?'#9f2e2e':'#536173';
  const label=`${name}. Selected ${value(selected)}. Prior ${value(prior)}. ${direction} ${delta}.`;
  const available=[selected,prior].filter(Number.isFinite);
  const low=Math.min(0,...available),high=Math.max(0,...available);
  const position=n=>((n-low)/(high-low||1))*320;
  const zero=position(0);
  const bars=[[prior,2,'#64748b'],[selected,15,'#007da8']].map(([n,y,fill])=>{
   if(!Number.isFinite(n))return '';
   const x=position(n);
   return n===0?`<circle cx="${zero}" cy="${y+4}" r="2.5" fill="${fill}"/>`:`<rect x="${Math.min(x,zero)}" y="${y}" width="${Math.abs(x-zero)}" height="8" rx="2" fill="${fill}"/>`;
  });
  return `<div role="img" aria-label="${esc(label)}" style="margin-top:12px"><div aria-hidden="true" style="display:flex;justify-content:space-between;gap:8px;font-size:12px"><strong>${name}</strong><span style="color:${color};text-align:right">${direction}${change==null||change===0?'':` ${delta}`}</span></div>${available.length?`<svg aria-hidden="true" width="100%" height="25" viewBox="-3 0 326 25" preserveAspectRatio="none"><line x1="${zero}" x2="${zero}" y1="0" y2="25" stroke="#cbd5e1"/>${bars.join('')}</svg>`:''}</div>`;
 });
 return `<div style="margin-top:12px"><p class="fine"><span style="color:#64748b">■</span> Prior &nbsp; <span style="color:#007da8">■</span> Selected · Each metric has its own scale.</p>${entries.join('')}</div>`;
}

function renderMetaPosts(platform,report,meta){
 const facebook=platform==='facebook',count=value=>value==null?'—':fmt(value);
 const columns=['Published','Post',...(facebook?['Shares']:['Likes','Comments'])];
 const rows=report.posts.map(post=>{
  const title=esc(post.title?.slice(0,140)||post.type||'Open post');
  const link=/^https:\/\/(?:www\.|m\.)?(?:facebook\.com|instagram\.com)\//i.test(post.url||'')?`<a href="${esc(post.url)}" target="_blank" rel="noopener noreferrer">${title}</a>`:title;
  return `<tr><td>${esc(post.date?.slice(0,10)||'—')}</td><td>${link}</td>${facebook?`<td>${count(post.shares)}</td>`:`<td>${count(post.reactions)}</td><td>${count(post.comments)}</td>`}</tr>`;
 });
 const charts=facebook?renderFacebookCharts(report):renderInstagramCharts(report);
 return `<p>${count(report.followers)} current followers · Updated ${esc(new Date(meta.fetchedAt).toLocaleString())}</p>${renderSocialComparison(report,facebook)}${charts}<details><summary>View recent posts</summary><div class="table-wrap"><table><thead><tr>${columns.map(column=>`<th>${column}</th>`).join('')}</tr></thead><tbody>${rows.join('')||`<tr><td colspan="${columns.length}">No posts returned by Meta.</td></tr>`}</tbody></table></div></details>`;
}

function renderFacebookCharts(report){
 const points=(report.views||[]).filter(day=>typeof day.date==='string'&&Number.isFinite(day.total))
  .sort((a,b)=>a.date.localeCompare(b.date)).map(day=>({dimensions:[day.date],value:day.total}));
 const total=points.reduce((sum,point)=>sum+point.value,0);
 return `<section><h3>Daily Facebook views</h3><p>${points.length?`${fmt(total)} views across ${points.length} reported days in the selected range.`:'Meta returned no daily views for the selected dates.'}</p>${points.length?trendChart(points):''}</section>`+
 renderSocialRanking('Most shared Facebook posts',report.posts,post=>post.shares,'shares');
}

function renderInstagramCharts(report){
 const interactions=post=>post.reactions==null||post.comments==null?null:post.reactions+post.comments;
 const formats={IMAGE:'Photos',VIDEO:'Videos',CAROUSEL_ALBUM:'Carousels'};
 const totals=new Map();
 for(const post of report.posts){
  const value=interactions(post);
  if(value==null)continue;
  const name=formats[post.type]||'Other';
  totals.set(name,(totals.get(name)||0)+value);
 }
 const chart=renderSocialDonut([...totals],'No likes or comments were reported for these posts.');
 return `<section><h3>Instagram engagement by format</h3><p>Share of reported likes and comments on the latest ${report.posts.length} posts.</p>${chart}</section>`+
 renderSocialRanking('Most engaged Instagram posts',report.posts,interactions,'likes and comments');
}

function renderSocialDonut(totals,emptyMessage){
 const total=totals.map(([,value])=>value).reduce((sum,value)=>sum+value,0);
 let offset=0;
 const segments=totals.map(([name,value],i)=>{
  const percent=total?value/total*100:0,start=offset;
  offset+=percent;
  return {name,value,percent,start,end:offset,color:colors[i%colors.length]};
 });
 const gradient=segments.map(item=>`${item.color} ${item.start}% ${item.end}%`).join(',');
 return total?`<div class="donut-wrap"><div class="donut" aria-hidden="true" style="border-radius:50%;background:radial-gradient(circle,#fff 54%,transparent 55%),conic-gradient(${gradient})"></div><div class="legend">${segments.map(item=>`<div class="legend-row"><span class="legend-name"><i class="legend-dot" style="background:${item.color}"></i>${esc(item.name)}</span><strong>${fmt(item.value)} (${item.percent.toFixed(1)}%)</strong></div>`).join('')}</div></div>` :`<p>${emptyMessage}</p>`;
}

function renderSocialRanking(title,posts,metric,unit,description=`Top posts from the latest ${posts.length} returned by Meta. Counts are post totals.`,column='Post'){
 const ranked=posts.map(post=>({post,value:metric(post)})).filter(item=>Number.isFinite(item.value)&&item.value>0)
  .sort((a,b)=>b.value-a.value).slice(0,5);
 const rows=ranked.map(({post,value})=>{
  const label=post.title?.trim().slice(0,75)||post.type||column;
  return `<tr><td>${esc(label)}<br><small>${esc(post.date?.slice(0,10)||'')}</small><span class="bar-track" aria-hidden="true"><i style="width:${value/ranked[0].value*100}%"></i></span></td><td class="number">${fmt(value)}</td></tr>`;
 });
 return `<section><h3>${title}</h3><p>${description}</p>${rows.length?`<div class="table-wrap"><table><thead><tr><th>${column}</th><th class="number">${unit}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`:`<p>No ${unit} were reported in this report.</p>`}</section>`;
}
