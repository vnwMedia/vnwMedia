import {captureTiktokDay,getTiktokHistory} from './tiktok-history.mjs';
import {DRIVE_SCOPE,syncDrive,syncDueDrive,verifyDriveSource} from './drive-reports.mjs';
import { parseRankings } from './keyword-rankings.mjs';
import {now,fail,random,hash,cookie,setCookie,sameOrigin,session,admin,workspaceAccess,encrypt,body,limit,audit} from './security.mjs';
import {ANALYTICS_SCOPE,tokenRequest,verifyIdentity,accessToken,analyticsPost,getAnalytics} from './google.mjs';
import {SEARCH_SCOPE,searchRequest,getSearchReport,getSearchHistory} from './search-console.mjs';
import {ADS_SCOPE,adsReader,adsCustomer,getAdsReport} from './google-ads.mjs';
import {getMetaReport} from './meta-report.mjs';
import {getTiktokReport,saveTiktokConnection,tiktokCallbackPath,tiktokConfigured,tiktokScopes} from './tiktok-report.mjs';
import {getYouTubeReport,revokeYouTube,youtubeAccount,youtubeConfigured,youtubeCredentials,youtubeHandle,youtubeScopes} from './youtube-report.mjs';
const reportingEmail='vnwinecoor@vnwmedia.com';
const agencyWorkspaceId='72eb5f77-7d5c-4c6d-be9d-aaa8fdbba329';
const socialChannels={
 '6735f694-dd63-4ff6-a0af-38fdfa777e96':{
  youtube:'https://www.youtube.com/channel/UC31IWC8K6msaKfBAVyfJuRQ',
  tiktok:'https://www.tiktok.com/@earthood'
 },
 [agencyWorkspaceId]:{
  facebook:'https://www.facebook.com/vnwmedia/',
  instagram:'https://www.instagram.com/vnwmediallc/',
  tiktok:'https://www.tiktok.com/@vnwmedia',
  linkedin:'https://www.linkedin.com/company/vnw-media-llc',
  youtube:'https://www.youtube.com/@'+youtubeHandle
 }
};
const json=(data,status=200)=>Response.json(data,{status});
const redirect=(path,cookies=[])=>{const headers=new Headers({Location:path});for(const c of cookies) headers.append('Set-Cookie',c);return new Response(null,{status:303,headers});};
function configured(env) { return !!(env.DB&&env.GOOGLE_CLIENT_SECRET&&env.TOKEN_ENCRYPTION_KEY&&env.GOOGLE_CLIENT_ID&&!env.GOOGLE_CLIENT_ID.startsWith('REPLACE')&&env.PORTAL_ORIGIN?.startsWith('https://')&&!env.PORTAL_ORIGIN.includes('.invalid')); }
function label(value,max=120) {if(typeof value!=='string'||!value.trim()||value.trim().length>max) fail(400,'invalid_input');return value.trim();}
const tiktokCookie='__Host-vnw-tiktok';
async function beginTiktok(env,user,id){
 admin(user);
 if(id!==agencyWorkspaceId||!tiktokConfigured(env))fail(404,'not_found');
 await limit(env,'tiktok-oauth:'+user.id,6,600);
 const state=random(),browser=random();
 await env.DB.prepare('INSERT INTO oauth_attempts(state_hash,browser_hash,verifier,nonce,purpose,session_hash,workspace_id,expires) VALUES(?,?,?,?,?,?,?,?)').bind(await hash(state),await hash(browser),'','','tiktok',user.sessionHash,id,now()+600).run();
 const url=new URL('https://www.tiktok.com/v2/auth/authorize/');
 url.search=new URLSearchParams({client_key:env.TIKTOK_CLIENT_KEY,response_type:'code',scope:tiktokScopes.join(','),redirect_uri:env.PORTAL_ORIGIN+tiktokCallbackPath,state,disable_auto_auth:'1'});
 const response=json({url:url.href});response.headers.set('Set-Cookie',setCookie(tiktokCookie,browser,600));return response;
}
async function tiktokCallback(req,env,url){
 if(!tiktokConfigured(env))fail(404,'not_found');
 const user=await session(req,env);admin(user);
 const state=url.searchParams.get('state'),browser=cookie(req,tiktokCookie);
 if(!state||!browser)fail(400,'invalid_oauth_state');
 const attempt=await env.DB.prepare("DELETE FROM oauth_attempts WHERE state_hash=? AND browser_hash=? AND expires>? AND purpose='tiktok' AND session_hash=? AND workspace_id=? RETURNING *").bind(await hash(state),await hash(browser),now(),user.sessionHash,agencyWorkspaceId).first();
 if(!attempt)fail(400,'invalid_oauth_state');
 await workspaceAccess(env,user,agencyWorkspaceId);
 const destination='/client-login/?workspace='+encodeURIComponent(agencyWorkspaceId)+'&view=social';
 const cleared=setCookie(tiktokCookie,'',0);
 const code=url.searchParams.get('code');
 if(!code||url.searchParams.has('error'))return redirect(destination+'&tiktok=cancelled',[cleared]);
 try{await saveTiktokConnection(env,agencyWorkspaceId,code);}
 catch(error){
  const outcomes={
   tiktok_wrong_account:'wrong-account',tiktok_permissions_required:'permissions',
   tiktok_invalid_client:'app-credentials',tiktok_invalid_request:'token-request',
   tiktok_token_response:'token-response',tiktok_profile_response:'profile-response',
   tiktok_video_response:'video-response',tiktok_reconnect_required:'expired',tiktok_busy:'busy',
   ER_NO_SUCH_TABLE:'storage',ER_DUP_ENTRY:'storage',ER_NO_REFERENCED_ROW_2:'storage'
  };
  const status=Object.hasOwn(outcomes,error.code)?outcomes[error.code]:'failed';
  return redirect(destination+'&tiktok='+status,[cleared]);
 }
 await audit(env,user,agencyWorkspaceId,'tiktok_authorized');
 return redirect(destination,[cleared]);
}
async function beginOAuth(req,env,purpose,user=null,workspaceId=null) {
 await limit(env,'oauth:'+ (user?.id||req.headers.get('CF-Connecting-IP')||'unknown'),20,600);
 const state=random(),browser=random(),verifier=random(),nonce=random();
 const expiry=now()+600;
 await env.DB.prepare('INSERT INTO oauth_attempts(state_hash,browser_hash,verifier,nonce,purpose,session_hash,workspace_id,expires) VALUES(?,?,?,?,?,?,?,?)').bind(await hash(state),await hash(browser),verifier,nonce,purpose,user?.sessionHash||null,workspaceId,expiry).run();
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 const params={client_id:env.GOOGLE_CLIENT_ID,redirect_uri:env.PORTAL_ORIGIN+'/auth/google/callback',response_type:'code',scope:'openid email',state,nonce,code_challenge:await hash(verifier),code_challenge_method:'S256',prompt:'select_account'};
 if(purpose==='analytics') Object.assign(params,{login_hint:reportingEmail,scope:'openid email '+ANALYTICS_SCOPE,access_type:'offline',prompt:'consent select_account'});
 if(purpose==='search') Object.assign(params,{scope:'openid email '+SEARCH_SCOPE,access_type:'offline',prompt:'consent select_account',login_hint:reportingEmail});
 if(purpose==='drive') Object.assign(params,{scope:'openid email '+DRIVE_SCOPE,access_type:'offline',prompt:'consent select_account',login_hint:reportingEmail});
 if(purpose==='ads') Object.assign(params,{scope:'openid email '+ADS_SCOPE,access_type:'offline',prompt:'consent select_account',login_hint:reportingEmail});
 if(purpose==='youtube') Object.assign(params,{client_id:env.YOUTUBE_GOOGLE_CLIENT_ID,scope:['openid','email',...youtubeScopes].join(' '),access_type:'offline',prompt:'consent select_account',login_hint:youtubeAccount});
 url.search=new URLSearchParams(params).toString();return redirect(url.href,[setCookie('__Host-vnw-oauth',browser,600)]);
}
async function callback(req,env,url) {
 const state=url.searchParams.get('state'),browser=cookie(req,'__Host-vnw-oauth');if(!state||!browser) fail(400,'invalid_oauth_state');
 // DELETE RETURNING atomically consumes state. Bound browser cookie prevents login CSRF.
 const attempt=await env.DB.prepare("DELETE FROM oauth_attempts WHERE state_hash=? AND browser_hash=? AND expires>? AND purpose<>'tiktok' RETURNING *").bind(await hash(state),await hash(browser),now()).first();
 if(!attempt) fail(400,'invalid_oauth_state');
 const cleared=setCookie('__Host-vnw-oauth','',0);
 const youtubeDestination='/client-login/?workspace='+encodeURIComponent(agencyWorkspaceId)+'&view=social';
 if(attempt.purpose==='youtube'&&url.searchParams.has('error'))return redirect(youtubeDestination+'&youtube=cancelled',[cleared]);
 if(url.searchParams.has('error')) return redirect('/client-login/?auth=cancelled',[cleared]);
 const code=url.searchParams.get('code');if(!code) fail(400,'missing_oauth_code');
 if(attempt.purpose==='youtube'&&!youtubeConfigured(env))fail(503,'youtube_setup_required');
 const credentials=attempt.purpose==='youtube'?youtubeCredentials(env):env;
 const tokens=await tokenRequest(credentials,{grant_type:'authorization_code',code,code_verifier:attempt.verifier,redirect_uri:env.PORTAL_ORIGIN+'/auth/google/callback'});
 const identity=await verifyIdentity(tokens.id_token,credentials,attempt.nonce);
 if(attempt.purpose==='login') {
  const email=identity.email.toLowerCase();
  // Existing users are identified by immutable Google subject, not reassignable email.
  let user=await env.DB.prepare('SELECT id FROM users WHERE google_sub=? AND enabled=1').bind(identity.sub).first();
  if(!user) user=await env.DB.prepare('UPDATE users SET google_sub=? WHERE email=? COLLATE NOCASE AND google_sub IS NULL AND enabled=1 AND invite_expires>? RETURNING id').bind(identity.sub,email,now()).first();
  if(!user) fail(403,'invitation_required');
  const token=random();
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)').bind(await hash(token),user.id,now()+28800).run();
  await audit(env,user,null,'signed_in');
  return redirect('/client-login/',[cleared,setCookie('__Host-vnw-session',token,28800)]);
 }
 const user=await session(req,env);admin(user);
 if(user.sessionHash!==attempt.session_hash) fail(403,'oauth_session_changed');
 await workspaceAccess(env,user,attempt.workspace_id);
 const id=attempt.workspace_id;
 const purpose=attempt.purpose;
 if(purpose==='youtube'){
  if(id!==agencyWorkspaceId||user.email.toLowerCase()!==reportingEmail)fail(404,'not_found');
  if(identity.email.toLowerCase()!==youtubeAccount)return redirect(youtubeDestination+'&youtube=wrong-account',[cleared]);
  if(!youtubeScopes.every(scope=>tokens.scope?.split(' ').includes(scope))||!tokens.refresh_token)
   return redirect(youtubeDestination+'&youtube=permissions',[cleared]);
  const cipher=await encrypt(tokens.refresh_token,env.TOKEN_ENCRYPTION_KEY,id);
  try{
   const existing=await env.DB.prepare('SELECT * FROM youtube_connections WHERE workspace_id=?').bind(id).first();
   const report=await getYouTubeReport(env,id,cipher,existing?.channel_id);
   if(existing){
    const updated=await env.DB.prepare('UPDATE youtube_connections SET refresh_cipher=? WHERE workspace_id=? AND refresh_cipher=?').bind(cipher,id,existing.refresh_cipher).run();
    if(!updated.meta.changes)fail(409,'connection_changed');
   }else{
    await env.DB.prepare('INSERT INTO youtube_connections(workspace_id,channel_id,refresh_cipher) VALUES(?,?,?)').bind(id,report.id,cipher).run();
   }
  }catch(error){
   return redirect(youtubeDestination+'&youtube='+(error.code==='youtube_wrong_channel'?'wrong-channel':'failed'),[cleared]);
  }
  await audit(env,user,id,'youtube_authorized');
  return redirect(youtubeDestination,[cleared]);
 }
 const connectionTypes={
  analytics:['analytics_connections',ANALYTICS_SCOPE,'property_id'],
  search:['search_connections',SEARCH_SCOPE,'site_url'],
  ads:['ads_connections',ADS_SCOPE,'customer_id'],
  drive:['drive_connections',DRIVE_SCOPE,'folder_id']
 };
 const [table,scope,resource]=connectionTypes[purpose];
 if(identity.email.toLowerCase()!==reportingEmail)fail(403,'agency_account_required');
 if(!tokens.scope?.split(' ').includes(scope))fail(403,purpose+'_consent_required');
 if(!tokens.refresh_token)fail(409,'offline_access_required');
 const cipher=await encrypt(tokens.refresh_token,env.TOKEN_ENCRYPTION_KEY,id);
 const existing=await env.DB.prepare(`SELECT * FROM ${table} WHERE workspace_id=?`).bind(id).first();
 if(existing){
  const candidate={...existing,refresh_cipher:cipher,google_email:identity.email,status:'connected'};
  if(existing[resource]){
   if(purpose==='analytics')await getAnalytics(env,candidate,30);
   if(purpose==='search')await getSearchReport(env,candidate,30);
   if(purpose==='ads'){
    const report=await getAdsReport(env,candidate,30);
    if(report.callsError)fail(502,report.callsError);
   }
   if(purpose==='drive')await verifyDriveSource(env,candidate);
  }else if(existing.google_email.toLowerCase()!==reportingEmail){
   // An unassigned legacy connection has no report against which to verify a replacement.
   fail(409,'report_source_required');
  }
  const update=purpose==='drive'
   ? env.DB.prepare('UPDATE drive_connections SET refresh_cipher=?,google_email=?,status=?,next_check=0 WHERE workspace_id=? AND refresh_cipher=? AND folder_id=? AND client_prefix=? AND lease_until<?').bind(cipher,identity.email,'connected',id,existing.refresh_cipher,existing.folder_id,existing.client_prefix,now())
   : env.DB.prepare(`UPDATE ${table} SET refresh_cipher=?,google_email=?,status=?,updated_at=? WHERE workspace_id=? AND refresh_cipher=? AND (${resource}=? OR (${resource} IS NULL AND ? IS NULL))`).bind(cipher,identity.email,'connected',now(),id,existing.refresh_cipher,existing[resource],existing[resource]);
  if(!(await update.run()).meta.changes)fail(409,'connection_changed');
 }else if(purpose==='drive'){
  await env.DB.prepare("INSERT INTO drive_connections(workspace_id,refresh_cipher,google_email,status) VALUES(?,?,?,'connected')").bind(id,cipher,identity.email).run();
 }else{
  await env.DB.prepare(`INSERT INTO ${table}(workspace_id,${resource},refresh_cipher,google_email,status,updated_at) VALUES(?,NULL,?,?,'connected',?)`).bind(id,cipher,identity.email,now()).run();
 }
 await audit(env,user,id,purpose+'_authorized');
 return redirect('/client-login/?workspace='+encodeURIComponent(id),[cleared]);
}
async function route(req,env) {
 const url=new URL(req.url),path=url.pathname;
 if(url.origin!==env.PORTAL_ORIGIN&&configured(env)) fail(421,'wrong_origin');
 if(path==='/api/config') return json({mode:'secure',configured:configured(env)});
 if(path.startsWith('/api/')||path.startsWith('/auth/')) {
  if(!configured(env)) fail(503,'server_setup_required');
  if(!['GET','POST','DELETE'].includes(req.method)) fail(405,'method_not_allowed');
  if(req.method!=='GET') sameOrigin(req,env);
  if(path==='/auth/google/start'&&req.method==='GET') {
   if(req.headers.get('Sec-Fetch-Site')==='cross-site') fail(403,'origin_rejected');
   return beginOAuth(req,env,'login');
  }
  if(path==='/auth/google/callback'&&req.method==='GET') return callback(req,env,url);
  if(path===tiktokCallbackPath&&req.method==='GET') return tiktokCallback(req,env,url);
  if(path==='/api/scheduled/drive'&&req.method==='GET') {
   await Promise.all([syncDueDrive(env),captureTiktokDay(env,agencyWorkspaceId).catch(()=>console.error('TikTok daily snapshot failed.'))]);
   return json({ok:true});
  }
  const user=await session(req,env);
  if(path==='/api/session'&&req.method==='GET') {
   const result=await env.DB.prepare('SELECT w.id,w.name FROM workspaces w WHERE ?=1 OR EXISTS(SELECT 1 FROM memberships m WHERE m.workspace_id=w.id AND m.user_id=?) ORDER BY w.name').bind(user.is_admin,user.id).all();
   return json({user:{email:user.email,isAdmin:user.is_admin===1},workspaces:result.results});
  }
  if(path==='/api/logout'&&req.method==='POST') {
   await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(user.sessionHash).run();
   const result=json({ok:true});result.headers.set('Set-Cookie',setCookie('__Host-vnw-session','',0));return result;
  }
  if(path==='/api/admin/workspaces'&&req.method==='POST') {
   admin(user);await limit(env,'admin:'+user.id,30);
   const input=await body(req),name=label(input.name),id=crypto.randomUUID();
   await env.DB.prepare('INSERT INTO workspaces(id,name) VALUES(?,?)').bind(id,name).run();await audit(env,user,id,'workspace_created');
   return json({id,name},201);
  }
  const match=path.match(/^\/api\/workspaces\/([a-zA-Z0-9-]{1,64})\/(analytics|connection|authorize|property|members|search|search-history|search-connection|search-authorize|search-property|ads|ads-connection|ads-authorize|ads-customer|keyword-rankings|drive-connection|drive-authorize|drive-source|drive-sync|social|tiktok-authorize|youtube-authorize|youtube-connection)(?:\/([a-zA-Z0-9-]{1,64}))?$/);
  if(!match) fail(404,'not_found');
  const [,id,action,memberId]=match;
  await workspaceAccess(env,user,id);
  if(memberId&&action!=='members') fail(404,'not_found');
  if(action==='tiktok-authorize'&&req.method==='POST')return beginTiktok(env,user,id);
  if(action==='youtube-authorize'&&req.method==='POST'){
   admin(user);
   if(id!==agencyWorkspaceId||user.email.toLowerCase()!==reportingEmail)fail(404,'not_found');
   if(!youtubeConfigured(env))fail(503,'youtube_setup_required');
   if((await body(req)).acceptPrivacy!==true)fail(400,'youtube_privacy_required');
   const result=await beginOAuth(req,env,'youtube',user,id),response=json({url:result.headers.get('Location')});
   response.headers.set('Set-Cookie',result.headers.get('Set-Cookie'));
   return response;
  }
  if(action==='youtube-connection'&&req.method==='DELETE'){
   admin(user);
   if(id!==agencyWorkspaceId||user.email.toLowerCase()!==reportingEmail||!youtubeConfigured(env))fail(404,'not_found');
   const connection=await env.DB.prepare('SELECT refresh_cipher FROM youtube_connections WHERE workspace_id=?').bind(id).first();
   if(connection)await revokeYouTube(env,id,connection.refresh_cipher);
   await env.DB.prepare('DELETE FROM youtube_connections WHERE workspace_id=? AND refresh_cipher=?').bind(id,connection?.refresh_cipher||'').run();
   await audit(env,user,id,'youtube_disconnected');
   return json({ok:true});
  }
  if(action==='social'&&req.method==='GET') {
   const channels=socialChannels[id]||{};
   if(id!==agencyWorkspaceId)return json({channels});
   await limit(env,'social:'+user.id+':'+id,12);
   const youtubeOwner=user.is_admin===1&&user.email.toLowerCase()===reportingEmail;
   const youtubeCanConnect=youtubeOwner&&youtubeConfigured(env);
   const youtubeConnection=youtubeCanConnect?await env.DB.prepare('SELECT * FROM youtube_connections WHERE workspace_id=?').bind(id).first():null;
   const [meta,tiktok,youtube]=await Promise.all([
    env.META_VNW_PAGE_TOKEN&&env.META_GRAPH_VERSION?getMetaReport(env,url.searchParams.get('start'),url.searchParams.get('end')):null,
    tiktokConfigured(env)?getTiktokReport(env,id).catch(error=>({error:error.code==='tiktok_reconnect_required'?'reconnect':'unavailable'})):null,
    youtubeConnection?getYouTubeReport(env,id,youtubeConnection.refresh_cipher,youtubeConnection.channel_id)
     .catch(error=>({error:['youtube_wrong_channel','google_reauthorization_required'].includes(error.code)?'reconnect':'unavailable'})):null
   ]);
   let tiktokHistory=null;
   if(tiktokConfigured(env)){
    try{
     if(tiktok?.videos?.length)await captureTiktokDay(env,id,tiktok);
     tiktokHistory=await getTiktokHistory(env,id);
    }catch{console.error('TikTok history unavailable.');}
   }
   return json({channels,meta,tiktok,tiktokHistory,tiktokCanConnect:tiktokConfigured(env)&&user.is_admin===1,youtube,youtubeCanConnect,youtubeSetupRequired:youtubeOwner&&!youtubeCanConnect});
  }
  if(action==='keyword-rankings'&&req.method==='GET') {
   const monthFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit'});
   const parts=Object.fromEntries(monthFormat.formatToParts(new Date()).map(({type,value})=>[type,value]));
   const currentMonth=parts.year+'-'+parts.month;
   const cursor=new Date(currentMonth+'-01T00:00:00Z');
   cursor.setUTCMonth(cursor.getUTCMonth()-11);
   const cutoff=cursor.toISOString().slice(0,7);
   const result=await env.DB.prepare('SELECT month,snapshot FROM keyword_ranking_months WHERE workspace_id=? AND month>=? AND month<=? ORDER BY month')
    .bind(id,cutoff,currentMonth).all();
   if(!result.results.length)return json({months:[]});
   const recorded=new Map(result.results.map(row=>[row.month,JSON.parse(row.snapshot)]));
   const months=[];
   for(let i=0;i<12;i++){
    const month=cursor.toISOString().slice(0,7);
    months.push(recorded.get(month)||{month,date:null,rows:[]});
    cursor.setUTCMonth(cursor.getUTCMonth()+1);
   }
   return json({months});
  }
  if(action==='keyword-rankings'&&req.method==='POST') {
   admin(user);
   await limit(env,'ranking-import:'+user.id,6);
   const {csv}=await body(req, 524288);
   const months=parseRankings(csv).sort((a,b)=>a.month.localeCompare(b.month));
   const statements=months.map(snapshot=>env.DB.prepare(
    'INSERT INTO keyword_ranking_months(workspace_id,month,snapshot) VALUES(?,?,?) ON CONFLICT(workspace_id,month) DO UPDATE SET snapshot=excluded.snapshot'
   ).bind(id,snapshot.month,JSON.stringify(snapshot)));
   statements.push(env.DB.prepare('INSERT INTO audit_events(id,actor_id,workspace_id,action,created_at) VALUES(?,?,?,?,?)')
    .bind(crypto.randomUUID(),user.id,id,'keyword_rankings_imported',now()));
   await env.DB.batch(statements);
   return json({imported:months.length});
  }
  if(action==='analytics'&&req.method==='GET') {
   await limit(env,'reports:'+user.id+':'+id,12);
   const keys=[...url.searchParams.keys()];if(keys.some(k=>k!=='days')) fail(400,'unsupported_parameter');
   const days=Number(url.searchParams.get('days')||30);if(![30,90].includes(days)) fail(400,'invalid_date_range');
   const connection=await env.DB.prepare('SELECT * FROM analytics_connections WHERE workspace_id=?').bind(id).first();
   if(!connection?.property_id) fail(409,'analytics_not_connected');
   return json(await getAnalytics(env,connection,days));
  }
  if(action==='connection'&&req.method==='GET') {
   const row=await env.DB.prepare('SELECT property_id,status,google_email FROM analytics_connections WHERE workspace_id=?').bind(id).first();
   // Provider account email is visible only to agency admins.
   return json({connected:!!row?.property_id,propertyId:row?.property_id||null,status:row?.status||'not_connected',...(user.is_admin===1?{googleEmail:row?.google_email||null}:{})});
  }
  if(action==='search-connection'&&req.method==='GET') {
   const row=await env.DB.prepare('SELECT site_url,status,google_email FROM search_connections WHERE workspace_id=?').bind(id).first();
   return json({connected:!!row?.site_url,siteUrl:row?.site_url||null,status:row?.status||'not_connected',...(user.is_admin===1?{googleEmail:row?.google_email||null}:{})});
  }
  if(action==='search-history'&&req.method==='GET') {
   await limit(env,'search-history:'+user.id+':'+id,6);
   const row=await env.DB.prepare('SELECT * FROM search_connections WHERE workspace_id=?').bind(id).first();
   if(!row?.site_url)fail(409,'search_not_connected');
   const report=await env.DB.prepare('SELECT snapshot FROM keyword_ranking_months WHERE workspace_id=? AND month<=? ORDER BY month DESC LIMIT 1').bind(id,new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit'}).format(new Date())).first();
   return json(await getSearchHistory(env,row,report?JSON.parse(report.snapshot):null));
  }
  if(action==='search'&&req.method==='GET') {
   await limit(env,'search:'+user.id+':'+id,12);
   if([...url.searchParams.keys()].some(k=>!['days','summary'].includes(k)))fail(400,'unsupported_parameter');
   const days=Number(url.searchParams.get('days')||30);if(![30,90].includes(days))fail(400,'invalid_date_range');
   const row=await env.DB.prepare('SELECT * FROM search_connections WHERE workspace_id=?').bind(id).first();
   if(!row?.site_url)fail(409,'search_not_connected');return json(await getSearchReport(env,row,days,url.searchParams.get('summary')==='1'));
  }
  if(action==='ads-connection'&&req.method==='GET') {
   const row=await env.DB.prepare('SELECT customer_id,status,google_email FROM ads_connections WHERE workspace_id=?').bind(id).first();
   return json({connected:!!row?.customer_id,customerId:row?.customer_id||null,status:row?.status||'not_connected',...(user.is_admin===1?{googleEmail:row?.google_email||null}:{})});
  }
  if(action==='ads'&&req.method==='GET') {
   await limit(env,'ads:'+user.id+':'+id,12);
   if([...url.searchParams.keys()].some(k=>!['days','month','summary'].includes(k)))fail(400,'unsupported_parameter');
   const days=Number(url.searchParams.get('days')||30);if(![30,90].includes(days))fail(400,'invalid_date_range');
   const row=await env.DB.prepare('SELECT * FROM ads_connections WHERE workspace_id=?').bind(id).first();
   if(!row?.customer_id)fail(409,'ads_not_connected');return json(await getAdsReport(env,row,days,url.searchParams.get('month'),url.searchParams.get('summary')==='1'));
  }
  admin(user);await limit(env,'admin:'+user.id,30);
  if(action==='drive-connection'&&req.method==='GET') {
   const row=await env.DB.prepare('SELECT google_email,status,folder_id,client_prefix,last_check,last_error,last_imported,next_check FROM drive_connections WHERE workspace_id=?').bind(id).first();return json(row||{status:'not_connected'});
  }
  if(action==='drive-authorize'&&req.method==='POST') {
   const result=await beginOAuth(req,env,'drive',user,id),response=json({url:result.headers.get('Location')});response.headers.set('Set-Cookie',result.headers.get('Set-Cookie'));return response;
  }
  if(action==='drive-source'&&req.method==='POST') {
   const input=await body(req),folder=String(input.folderId||''),prefix=label(input.clientPrefix,120);
   if(!/^[a-zA-Z0-9_-]{10,128}$/.test(folder))fail(400,'invalid_drive_folder');
   const changed=await env.DB.prepare('UPDATE drive_connections SET folder_id=?,client_prefix=?,next_check=0 WHERE workspace_id=? AND lease_until<?').bind(folder,prefix,id,now()).run();if(!changed.meta.changes)fail(409,'drive_not_ready');
   await env.DB.prepare('DELETE FROM drive_report_files WHERE workspace_id=?').bind(id).run();await audit(env,user,id,'drive_source_assigned');return json({ok:true});
  }
  if(action==='drive-sync'&&req.method==='POST') {await limit(env,'drive-sync:'+id,2);const result=await syncDrive(env,id,{force:true});await audit(env,user,id,'drive_sync_requested');return json(result);}
  if(action==='drive-connection'&&req.method==='DELETE') {
   const running=await env.DB.prepare('SELECT lease_until FROM drive_connections WHERE workspace_id=?').bind(id).first();if(running?.lease_until>now())fail(409,'drive_sync_running');
   await env.DB.batch([env.DB.prepare('DELETE FROM drive_connections WHERE workspace_id=?').bind(id),env.DB.prepare("DELETE FROM oauth_attempts WHERE workspace_id=? AND purpose='drive'").bind(id),env.DB.prepare('DELETE FROM drive_report_files WHERE workspace_id=?').bind(id)]);await audit(env,user,id,'drive_disconnected');return json({ok:true});
  }
  if(action==='search-authorize'&&req.method==='POST') {
   const result=await beginOAuth(req,env,'search',user,id),response=json({url:result.headers.get('Location')});response.headers.set('Set-Cookie',result.headers.get('Set-Cookie'));return response;
  }
  if(action==='search-property'&&req.method==='POST') {
   const input=await body(req),site=String(input.siteUrl||'');
   if(site.length>512||!(/^(https?:\/\/[^\s]+\/|sc-domain:[a-z0-9.-]+)$/.test(site)))fail(400,'invalid_site');
   const row=await env.DB.prepare('SELECT * FROM search_connections WHERE workspace_id=?').bind(id).first();if(!row)fail(409,'search_not_connected');
   const token=await searchRequest(env,row);const sites=await token('https://www.googleapis.com/webmasters/v3/sites');
   if(!sites.siteEntry?.some(x=>x.siteUrl===site&&x.permissionLevel!=='siteUnverifiedUser'))fail(409,'search_access_denied');
   await env.DB.prepare('UPDATE search_connections SET site_url=?,updated_at=? WHERE workspace_id=? AND refresh_cipher=?').bind(site,now(),id,row.refresh_cipher).run();await audit(env,user,id,'search_property_assigned');return json({ok:true});
  }
  if(action==='search-connection'&&req.method==='DELETE') {
   await env.DB.batch([env.DB.prepare('DELETE FROM search_connections WHERE workspace_id=?').bind(id),env.DB.prepare("DELETE FROM oauth_attempts WHERE workspace_id=? AND purpose='search'").bind(id)]);await audit(env,user,id,'search_disconnected');return json({ok:true});
  }
  if(action==='ads-authorize'&&req.method==='POST') {
   const result=await beginOAuth(req,env,'ads',user,id),response=json({url:result.headers.get('Location')});response.headers.set('Set-Cookie',result.headers.get('Set-Cookie'));return response;
  }
  if(action==='ads-customer'&&req.method==='POST') {
   const input=await body(req),customerId=String(input.customerId||'').replaceAll('-','');if(!/^\d{10}$/.test(customerId))fail(400,'invalid_ads_customer');
   const row=await env.DB.prepare('SELECT * FROM ads_connections WHERE workspace_id=?').bind(id).first();if(!row)fail(409,'ads_not_connected');
   const read=await adsReader(env,row);const customer=await adsCustomer(read,customerId);
   await env.DB.prepare('UPDATE ads_connections SET customer_id=?,updated_at=? WHERE workspace_id=? AND refresh_cipher=?').bind(customerId,now(),id,row.refresh_cipher).run();await audit(env,user,id,'ads_customer_assigned');return json({ok:true,name:customer.descriptiveName});
  }
  if(action==='ads-connection'&&req.method==='DELETE') {
   await env.DB.batch([env.DB.prepare('DELETE FROM ads_connections WHERE workspace_id=?').bind(id),env.DB.prepare("DELETE FROM oauth_attempts WHERE workspace_id=? AND purpose='ads'").bind(id)]);await audit(env,user,id,'ads_disconnected');return json({ok:true});
  }
  if(action==='authorize'&&req.method==='POST') {
   const result=await beginOAuth(req,env,'analytics',user,id);const response=json({url:result.headers.get('Location')});response.headers.set('Set-Cookie',result.headers.get('Set-Cookie'));return response;
  }
  if(action==='property'&&req.method==='POST') {
   const input=await body(req),property=String(input.propertyId||'');if(!/^\d{1,15}$/.test(property)) fail(400,'invalid_property');
   const conn=await env.DB.prepare('SELECT * FROM analytics_connections WHERE workspace_id=?').bind(id).first();if(!conn) fail(409,'analytics_not_connected');
   const token=await accessToken(env,conn);
   await analyticsPost(token,property,'runReport',{dateRanges:[{startDate:'yesterday',endDate:'yesterday'}],metrics:[{name:'sessions'}],limit:1});
   await env.DB.prepare('UPDATE analytics_connections SET property_id=?,updated_at=? WHERE workspace_id=? AND refresh_cipher=?').bind(property,now(),id,conn.refresh_cipher).run();
   await audit(env,user,id,'analytics_property_assigned');return json({ok:true});
  }
  if(action==='connection'&&req.method==='DELETE') {
   await env.DB.batch([env.DB.prepare('DELETE FROM analytics_connections WHERE workspace_id=?').bind(id),env.DB.prepare("DELETE FROM oauth_attempts WHERE workspace_id=? AND purpose='analytics'").bind(id)]);
   await audit(env,user,id,'analytics_disconnected');return json({ok:true});
  }
  if(action==='members'&&req.method==='GET'&&!memberId) {
   const result=await env.DB.prepare('SELECT u.id,u.email,u.enabled,u.invite_expires FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.workspace_id=? ORDER BY u.email').bind(id).all();return json({members:result.results});
  }
  if(action==='members'&&req.method==='POST'&&!memberId) {
   const input=await body(req),email=label(input.email,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400,'invalid_email');
   const userId=crypto.randomUUID();
   await env.DB.batch([
    env.DB.prepare('INSERT INTO users(id,email,invite_expires) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET invite_expires=excluded.invite_expires').bind(userId,email,now()+604800),
    env.DB.prepare('INSERT OR IGNORE INTO memberships(workspace_id,user_id) SELECT ?,id FROM users WHERE email=? COLLATE NOCASE').bind(id,email)
   ]);await audit(env,user,id,'member_invited');return json({ok:true,delivery:'manual',expiresInDays:7});
  }
  if(action==='members'&&req.method==='DELETE'&&memberId) {
   await env.DB.prepare('DELETE FROM memberships WHERE workspace_id=? AND user_id=?').bind(id,memberId).run();await audit(env,user,id,'member_removed');return json({ok:true});
  }
  fail(405,'method_not_allowed');
 }
 if(req.method!=='GET'&&req.method!=='HEAD') fail(405,'method_not_allowed');
 if(path==='/') return redirect('/client-login/');
 return env.ASSETS.fetch(req);
}
export default {
 async fetch(req,env) {
  let result;
  try {result=await route(req,env);} catch(error) {
   // Never expose OAuth codes, secrets, provider response bodies or stack traces.
   result=json({error:error.code||'request_failed'},error.status||500);
  }
  const response=new Response(result.body,result);
  response.headers.set('Cache-Control','no-store');response.headers.set('X-Content-Type-Options','nosniff');response.headers.set('Referrer-Policy','no-referrer');response.headers.set('X-Frame-Options','DENY');response.headers.set('Strict-Transport-Security','max-age=31536000');
  response.headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  return response;
 },
 async scheduled(event,env) {
  await env.DB.batch(['sessions','oauth_attempts','rate_limits'].map(table=>env.DB.prepare(`DELETE FROM ${table} WHERE expires<=?`).bind(now())));
 }
};
