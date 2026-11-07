async function renderSocial(seq){
 const {channels}=await api('/api/workspaces/'+state.workspace.id+'/social');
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
  const status=url?'Channel identified. Reporting authorization is pending.':'No channel assigned to this workspace.';
  return `<article class="card">${cardHead(name,description,url?'AUTHORIZATION PENDING':'NOT CONNECTED')}<p>${status}</p>${url?`<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open ${name} channel ↗</a></p>`:''}</article>`;
 }).join('')+'</div>';
 $('#notice').textContent='Private workspace · '+state.workspace.name+' · Social media';
}
