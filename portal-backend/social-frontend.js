async function renderSocial(seq){
 const {channels,meta}=await api('/api/workspaces/'+state.workspace.id+'/social');
 if(seq!==state.sequence)return;
 const platforms={
  facebook:['Facebook','Page and post reach, engagement and follower trends.'],
  instagram:['Instagram','Post and Reel reach, views, interactions and follower trends.'],
  tiktok:['TikTok','Public video views, likes, comments and shares.'],
  linkedin:['LinkedIn','Company Page visits, followers and post engagement.'],
  youtube:['YouTube','Video views, engagement, watch time and subscriber activity.']
 };
 const keys=Object.keys(channels);
 $('#report').innerHTML='<div class="connection-grid">'+(keys.length?keys:['youtube','tiktok']).map(key=>{
  const [name,description]=platforms[key];
  const url=channels[key];
  const report=meta?.[key],unavailable=meta&&Object.hasOwn(meta,key)&&!report;
  const status=unavailable?'Meta could not return this report. Check the portal’s reporting access.':url?'Channel identified. Reporting authorization is pending.':'No channel assigned to this workspace.';
  const badge=report?'LIVE DATA':unavailable?'UNAVAILABLE':url?'AUTHORIZATION PENDING':'NOT CONNECTED';
  return `<article class="card">${cardHead(name,description,badge)}${report?renderMetaPosts(key,report,meta.fetchedAt):`<p>${status}</p>`}${url?`<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open ${name} channel ↗</a></p>`:''}</article>`;
 }).join('')+'</div>';
 $('#notice').textContent='Private workspace · '+state.workspace.name+' · Social media';
}

function renderMetaPosts(platform,report,fetchedAt){
 const facebook=platform==='facebook',count=value=>value==null?'—':fmt(value);
 const columns=['Published','Post',facebook?'Reactions':'Likes','Comments',...(facebook?['Shares']:[])];
 const rows=report.posts.map(post=>{
  const title=esc(post.title?.slice(0,140)||post.type||'Open post');
  const link=/^https:\/\/(?:www\.|m\.)?(?:facebook\.com|instagram\.com)\//i.test(post.url||'')?`<a href="${esc(post.url)}" target="_blank" rel="noopener noreferrer">${title}</a>`:title;
  return `<tr><td>${esc(post.date?.slice(0,10)||'—')}</td><td>${link}</td><td>${count(post.reactions)}</td><td>${count(post.comments)}</td>${facebook?`<td>${count(post.shares)}</td>`:''}</tr>`;
 });
 return `<p>${count(report.followers)} followers · Updated ${esc(new Date(fetchedAt).toLocaleString())}</p><p>Latest posts with totals reported by Meta.</p><div class="table-wrap"><table><thead><tr>${columns.map(column=>`<th>${column}</th>`).join('')}</tr></thead><tbody>${rows.join('')||`<tr><td colspan="${columns.length}">No posts returned by Meta.</td></tr>`}</tbody></table></div>`;
}
