import {decrypt,encrypt,fail,now} from './security.mjs';

export const tiktokScopes=['user.info.basic','user.info.profile','video.list'];
export const tiktokConfigured=env=>Boolean(env.TIKTOK_CLIENT_KEY&&env.TIKTOK_CLIENT_SECRET);
export const tiktokCallbackPath='/auth/tiktok/callback';
const base='https://open.tiktokapis.com';
const handle='vnwmedia';

async function exchange(env,params){
 const response=await fetch(base+'/v2/oauth/token/',{
  method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},signal:AbortSignal.timeout(12000),
  body:new URLSearchParams({client_key:env.TIKTOK_CLIENT_KEY,client_secret:env.TIKTOK_CLIENT_SECRET,...params})
 });
 const token=await response.json().catch(()=>fail(502,'tiktok_token_response'));
 if(token.error==='invalid_grant')fail(409,'tiktok_reconnect_required');
 if(token.error==='invalid_client')fail(502,'tiktok_invalid_client');
 if(token.error==='invalid_request')fail(502,'tiktok_invalid_request');
 if(!response.ok||token.error||!token.access_token||!token.refresh_token||!token.open_id||!(token.expires_in>0)||!(token.refresh_expires_in>0))fail(502,'tiktok_token_response');
 if(!tiktokScopes.every(scope=>token.scope?.split(',').includes(scope)))fail(403,'tiktok_permissions_required');
 return {access:token.access_token,refresh:token.refresh_token,subject:token.open_id,accessUntil:now()+Number(token.expires_in),refreshUntil:now()+Number(token.refresh_expires_in)};
}

async function read(token,path,fields,input){
 const url=new URL(path,base);url.searchParams.set('fields',fields);
 const headers={Authorization:'Bearer '+token};
 if(input)headers['Content-Type']='application/json';
 const response=await fetch(url,{headers,signal:AbortSignal.timeout(12000),...(input?{method:'POST',body:JSON.stringify(input)}:{})});
 const rejection=path.includes('/user/')?'tiktok_profile_response':'tiktok_video_response';
 const result=await response.json().catch(()=>fail(502,rejection));
 if(response.status===401||result.error?.code==='access_token_invalid')fail(409,'tiktok_reconnect_required');
 if(!response.ok||result.error?.code!=='ok'||!result.data)fail(502,rejection);
 return result.data;
}

async function report(credentials){
 const {user}=await read(credentials.access,'/v2/user/info/','open_id,username');
 if(user?.open_id!==credentials.subject||user?.username?.toLowerCase()!==handle)fail(403,'tiktok_wrong_account');
 const {videos}=await read(credentials.access,'/v2/video/list/','id,title,video_description,create_time,view_count,like_count,comment_count,share_count',{max_count:20});
 if(!Array.isArray(videos))fail(502,'tiktok_video_response');
 return {handle,fetchedAt:new Date().toISOString(),videos:videos.map(video=>({
  title:video.title||video.video_description||'TikTok video',publishedAt:video.create_time,
  url:/^\d+$/.test(video.id)?`https://www.tiktok.com/@${handle}/video/${video.id}`:null,
  views:video.view_count,likes:video.like_count,comments:video.comment_count,shares:video.share_count
 }))};
}

export async function saveTiktokConnection(env,id,code){
 const token=await exchange(env,{grant_type:'authorization_code',code,redirect_uri:env.PORTAL_ORIGIN+tiktokCallbackPath});
 await report(token);
 const cipher=await encrypt(JSON.stringify(token),env.TOKEN_ENCRYPTION_KEY,'tiktok:'+id);
 const result=await env.DB.prepare('UPDATE tiktok_connections SET credential=? WHERE workspace_id=? AND lease_until<=?').bind(cipher,id,now()).run();
 if(!result.meta.changes){
  const existing=await env.DB.prepare('SELECT workspace_id FROM tiktok_connections WHERE workspace_id=?').bind(id).first();
  if(existing)fail(409,'tiktok_busy');
  await env.DB.prepare('INSERT INTO tiktok_connections(workspace_id,credential) VALUES(?,?)').bind(id,cipher).run();
 }
}

export async function getTiktokReport(env,id){
 const row=await env.DB.prepare('SELECT credential FROM tiktok_connections WHERE workspace_id=?').bind(id).first();
 if(!row)return null;
 const aad='tiktok:'+id;
 let token=JSON.parse(await decrypt(row.credential,env.TOKEN_ENCRYPTION_KEY,aad));
 if(token.accessUntil<=now()+60){
  if(token.refreshUntil<=now())fail(409,'tiktok_reconnect_required');
  const lease=now()+30;
  const held=await env.DB.prepare('UPDATE tiktok_connections SET lease_until=? WHERE workspace_id=? AND credential=? AND lease_until<=?').bind(lease,id,row.credential,now()).run();
  if(!held.meta.changes)fail(409,'tiktok_busy');
  try{
   const refreshed=await exchange(env,{grant_type:'refresh_token',refresh_token:token.refresh});
   if(refreshed.subject!==token.subject)fail(403,'tiktok_wrong_account');
   token=refreshed;
   const cipher=await encrypt(JSON.stringify(token),env.TOKEN_ENCRYPTION_KEY,aad);
   const updated=await env.DB.prepare('UPDATE tiktok_connections SET credential=?,lease_until=0 WHERE workspace_id=? AND credential=? AND lease_until=?').bind(cipher,id,row.credential,lease).run();
   if(!updated.meta.changes)fail(409,'tiktok_busy');
  }finally{
   await env.DB.prepare('UPDATE tiktok_connections SET lease_until=0 WHERE workspace_id=? AND credential=? AND lease_until=?').bind(id,row.credential,lease).run();
  }
 }
 return report(token);
}
