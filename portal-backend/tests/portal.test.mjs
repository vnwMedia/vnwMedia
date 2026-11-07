import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../worker.mjs';
import {hash,now,encrypt,decrypt,b64,random} from '../security.mjs';
import {verifyIdentity,reportRequests} from '../google.mjs';
import {metaRanges} from '../meta-report.mjs';
class D1 {
 constructor(){this.sql=new DatabaseSync(':memory:');this.sql.exec(readFileSync(new URL('../migrations/0001_portal.sql',import.meta.url),'utf8'));}
 prepare(query){const stmt=this.sql.prepare(query);let args=[];return {bind(...values){args=values;return this;},async first(){return stmt.get(...args)||null;},async all(){return {results:stmt.all(...args)};},async run(){return {meta:stmt.run(...args)};}};}
 async batch(statements){this.sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());this.sql.exec('COMMIT');return result;}catch(e){this.sql.exec('ROLLBACK');throw e;}}
}
const origin='https://portal.example.com';
async function setup(){
 const DB=new D1();
 DB.sql.exec(`INSERT INTO users(id,email,google_sub,is_admin,invite_expires) VALUES ('admin','agency@example.com','admin-sub',1,0),('alice','alice@example.com','alice-sub',0,0),('bob','bob@example.com','bob-sub',0,0); INSERT INTO workspaces VALUES('alpha','Alpha Business'),('beta','Beta Business'); INSERT INTO memberships VALUES('alpha','alice'),('beta','bob');`);
 for(const id of ['admin','alice','bob'])await DB.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(await hash(id+'-token'),id,now()+10000).run();
 return {DB,PORTAL_ORIGIN:origin,GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-secret',TOKEN_ENCRYPTION_KEY:random(),ASSETS:{fetch:()=>new Response('static')}};
}
const request=(path,user='alice',method='GET',data,originHeader=origin)=>new Request(origin+path,{method,headers:{Cookie:'__Host-vnw-session='+user+'-token',...(method!=='GET'?{Origin:originHeader,'Content-Type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});
async function connection(env,id,property){await env.DB.prepare('INSERT INTO analytics_connections VALUES(?,?,?,?,?,?)').bind(id,property,await encrypt('refresh-'+id,env.TOKEN_ENCRYPTION_KEY,id),'agency@example.com','connected',now()).run();}
const originalFetch=globalThis.fetch;
test('TikTok binds the grant to the agency workspace and validates the account before reporting',async()=>{
 const env=await setup(),id='72eb5f77-7d5c-4c6d-be9d-aaa8fdbba329';
 await env.DB.prepare('INSERT INTO workspaces VALUES(?,?)').bind(id,'vnwmedia.com').run();
 env.TIKTOK_CLIENT_KEY='client-key';env.TIKTOK_CLIENT_SECRET='client-secret';
 const path='/api/workspaces/'+id+'/tiktok-authorize';
 const start=await worker.fetch(request(path,'admin','POST',{}),env);
 const auth=new URL((await start.json()).url);
 assert.equal(auth.origin,'https://www.tiktok.com');
 assert.equal(auth.searchParams.get('scope'),'user.info.basic,user.info.profile,video.list');
 const callback=new URL(auth.searchParams.get('redirect_uri'));
 callback.search=new URLSearchParams({state:auth.searchParams.get('state'),code:'test-code'});
 const cookie=start.headers.get('Set-Cookie').split(';')[0]+'; __Host-vnw-session=admin-token';
 const complete=()=>worker.fetch(new Request(callback,{headers:{Cookie:cookie}}),env);
 globalThis.fetch=async(url,options)=>{
  const target=new URL(url);
  assert.equal(target.hostname,'open.tiktokapis.com');
  if(target.pathname==='/v2/oauth/token/'){
   assert.equal(options.body.get('code'),'test-code');
   return Response.json({access_token:'test-access',refresh_token:'test-refresh',open_id:'subject',scope:auth.searchParams.get('scope'),expires_in:7200,refresh_expires_in:86400});
  }
  assert.equal(options.headers.Authorization,'Bearer test-access');
  if(target.pathname==='/v2/user/info/')return Response.json({data:{user:{open_id:'subject',username:'vnwmedia'}},error:{code:'ok'}});
  return Response.json({data:{videos:[{id:'123',title:'Agency video',view_count:35,like_count:5,comment_count:2,share_count:1}]},error:{code:'ok'}});
 };
 try{
  assert.equal((await complete()).status,303);
  assert.equal((await complete()).status,400);
  const result=await (await worker.fetch(request('/api/workspaces/'+id+'/social','admin'),env)).text();
  assert.equal(JSON.parse(result).tiktok.videos[0].views,35);
  assert(!result.includes('test-access')&&!result.includes('test-refresh'));
  assert.equal((await worker.fetch(request(path,'bob','POST',{}),env)).status,404);
 }finally{globalThis.fetch=originalFetch;}
});
test('social reporting returns only the channels assigned to the authorized workspace',async()=>{
 const env=await setup(),id='6735f694-dd63-4ff6-a0af-38fdfa777e96';
 await env.DB.prepare('INSERT INTO workspaces VALUES(?,?)').bind(id,'Calvin Schwartz').run();
 await env.DB.prepare('INSERT INTO memberships VALUES(?,?)').bind(id,'bob').run();
 const path='/api/workspaces/'+id+'/social';
 assert.equal((await worker.fetch(request(path),env)).status,404);
 const report=await (await worker.fetch(request(path,'bob'),env)).json();
 assert.deepEqual(Object.keys(report.channels),['youtube','tiktok']);
 assert.deepEqual(await (await worker.fetch(request('/api/workspaces/alpha/social'),env)).json(),{channels:{}});
 const agencyId='72eb5f77-7d5c-4c6d-be9d-aaa8fdbba329';
 await env.DB.prepare('INSERT INTO workspaces VALUES(?,?)').bind(agencyId,'vnwmedia.com').run();
 const agencyPath='/api/workspaces/'+agencyId+'/social';
 assert.equal((await worker.fetch(request(agencyPath,'bob'),env)).status,404);
 const agency=await (await worker.fetch(request(agencyPath,'admin'),env)).json();
 assert.deepEqual(Object.keys(agency.channels),['facebook','instagram','tiktok','linkedin','youtube']);
 assert.equal(agency.channels.tiktok,'https://www.tiktok.com/@vnwmedia');
 env.META_GRAPH_VERSION='v27.0';env.META_VNW_PAGE_TOKEN='test-page-token';
 const reads=[];
 mockGoogle(async(url,options)=>{
  assert.equal(url.hostname,'graph.facebook.com');
  assert.equal(options.headers.Authorization,'Bearer test-page-token');
  assert.equal(url.searchParams.has('access_token'),false);
  reads.push(url.pathname);
  if(url.pathname.endsWith('/published_posts'))return Response.json({data:[{shares:{count:9}}]});
  if(url.pathname.endsWith('/insights')){
   if(url.pathname.includes('/123/'))return Response.json({data:[
    {name:'reach',total_value:{value:42}},{name:'total_interactions',total_value:{value:12}},
    {name:'follows_and_unfollows',total_value:{breakdowns:[{dimension_keys:['follow_type'],results:[{dimension_values:['FOLLOWER'],value:3},{dimension_values:['NON_FOLLOWER'],value:1}]}]}}
   ]});
   const since=Number(url.searchParams.get('since')),until=Number(url.searchParams.get('until'));
   const values=Array.from({length:(until-since)/86400},(_,index)=>({value:30,end_time:new Date((since+(index+1)*86400)*1000).toISOString()}));
   return Response.json({data:[{name:'page_media_view',values},{name:'page_total_media_view_unique',values}]});
  }
  if(url.pathname.endsWith('/media'))return Response.json({data:[{like_count:12,comments_count:2}]});
  if(url.searchParams.get('fields').includes('instagram_business_account'))return Response.json({id:'175860625844689',instagram_business_account:{id:'123',username:'vnwmediallc',followers_count:138}});
  return Response.json({id:'175860625844689',followers_count:1900});
 });
 try{
  assert.equal((await worker.fetch(request(agencyPath,'bob'),env)).status,404);
  assert.equal(reads.length,0);
  const result=await (await worker.fetch(request(agencyPath,'admin'),env)).text();
  const {meta}=JSON.parse(result);
  assert.equal(meta.facebook.posts[0].shares,9);
  assert.equal(meta.facebook.views[0].total,30);
  assert.equal(meta.facebook.selected.reach,30);
  assert.equal(meta.facebook.selected.followers,null);
  assert.equal(meta.instagram.posts[0].reactions,12);
  assert.equal(meta.instagram.selected.followers,2);
  assert(!result.includes('test-page-token'));
 }finally{globalThis.fetch=originalFetch;}
});
test('Meta comparisons align prior-month dates and enforce the 30-day limit',()=>{
 const now=new Date('2026-11-07T17:00:00Z');
 const defaults=metaRanges(null,null,now);
 assert.deepEqual([defaults.current.start,defaults.current.end,defaults.previous.start,defaults.previous.end],['2026-10-01','2026-10-30','2026-09-01','2026-09-30']);
 assert.equal(defaults.earliest,'2025-12-01');
 const oldest=metaRanges('2025-12-01','2025-12-30',now);
 assert.equal(oldest.previous.start,'2025-11-01');
 assert.throws(()=>metaRanges('2025-11-30','2025-11-30',now),/invalid_meta_range/);
 assert.equal(metaRanges(null,null,new Date('2026-12-01T05:00:00Z')).earliest,'2026-01-01');
 const custom=metaRanges('2026-10-29','2026-11-03',now);
 assert.deepEqual([custom.previous.start,custom.previous.end,custom.comparison],['2026-10-23','2026-10-28','Previous period']);
 assert.throws(()=>metaRanges('2026-10-01','2026-10-31',now),/invalid_meta_range/);
});
function mockGoogle(handler){globalThis.fetch=handler;}
function reports(){return {reports:[{rows:[{metricValues:[{value:'120'},{value:'80'},{value:'0.5'},{value:'6'}]}],metadata:{timeZone:'America/New_York',currencyCode:'USD'}},{rows:[{metricValues:[{value:'100'},{value:'70'},{value:'0.4'},{value:'4'}]}]},{rows:[{dimensionValues:[{value:'20261101'}],metricValues:[{value:'120'}]}]},{rows:[{dimensionValues:[{value:'Organic Search'}],metricValues:[{value:'120'}]}]},{rows:[{dimensionValues:[{value:'1'},{value:'12'}],metricValues:[{value:'120'}]}]}]};}
test('anonymous requests are denied and private responses cannot be cached',async()=>{const env=await setup();const res=await worker.fetch(new Request(origin+'/api/session'),env);assert.equal(res.status,401);assert.equal(res.headers.get('Cache-Control'),'no-store');assert.equal(res.headers.get('X-Frame-Options'),'DENY');});
test('client sees only their own workspace; agency sees both',async()=>{const env=await setup();for(const [id,expected]of [['alice',['alpha']],['bob',['beta']],['admin',['alpha','beta']]]){const res=await worker.fetch(request('/api/session',id),env);assert.deepEqual((await res.json()).workspaces.map(w=>w.id),expected);}});
test('client cannot read or change another client connection, report, membership, or OAuth flow',async()=>{const env=await setup();for(const [suffix,method,data]of [['analytics','GET'],['connection','GET'],['property','POST',{propertyId:'999'}],['authorize','POST',{}],['members','POST',{email:'intruder@example.com'}],['members/bob','DELETE']]){const res=await worker.fetch(request('/api/workspaces/beta/'+suffix,'alice',method,data),env);assert.equal(res.status,404,suffix);}});
test('client cannot perform admin actions even in own workspace',async()=>{const env=await setup();for(const [path,method,data]of [['/api/admin/workspaces','POST',{name:'Intruder'}],['/api/workspaces/alpha/authorize','POST',{}],['/api/workspaces/alpha/property','POST',{propertyId:'123'}],['/api/workspaces/alpha/members','POST',{email:'x@example.com'}],['/api/workspaces/alpha/members/alice','DELETE'],['/api/workspaces/alpha/connection','DELETE']]){assert.equal((await worker.fetch(request(path,'alice',method,data),env)).status,403,path);}});
test('removed membership and disabled user lose access on their next request',async()=>{const env=await setup();env.DB.sql.exec("DELETE FROM memberships WHERE user_id='alice'");assert.equal((await worker.fetch(request('/api/workspaces/alpha/analytics'),env)).status,404);env.DB.sql.exec("UPDATE users SET enabled=0 WHERE id='bob'");assert.equal((await worker.fetch(request('/api/session','bob'),env)).status,401);});
test('cross-origin writes are rejected',async()=>{const env=await setup();assert.equal((await worker.fetch(request('/api/admin/workspaces','admin','POST',{name:'Intruder'},'https://evil.example'),env)).status,403);assert.equal((await worker.fetch(request('/api/logout','alice','POST',{},'https://evil.example'),env)).status,403);});
test('session expiry and sign-out invalidate access',async()=>{const env=await setup();env.DB.sql.exec("UPDATE sessions SET expires=1 WHERE user_id='bob'");assert.equal((await worker.fetch(request('/api/session','bob'),env)).status,401);const out=await worker.fetch(request('/api/logout','alice','POST',{}),env);assert.equal(out.status,200);assert.match(out.headers.get('Set-Cookie'),/Max-Age=0/);assert.equal((await worker.fetch(request('/api/session'),env)).status,401);});
test('admin can create workspaces, provision client invitations and remove access',async()=>{const env=await setup();const created=await worker.fetch(request('/api/admin/workspaces','admin','POST',{name:'Gamma'}),env);assert.equal(created.status,201);const {id}=await created.json();assert.equal((await worker.fetch(request('/api/workspaces/'+id+'/members','admin','POST',{email:'client@example.com'}),env)).status,200);const members=await (await worker.fetch(request('/api/workspaces/'+id+'/members','admin'),env)).json();assert.equal(members.members[0].email,'client@example.com');assert.equal(env.DB.sql.prepare('SELECT is_admin FROM users WHERE email=?').get('client@example.com').is_admin,0);assert.equal((await worker.fetch(request('/api/workspaces/'+id+'/members/'+members.members[0].id,'admin','DELETE'),env)).status,200);});
test('GA4 requests use only server-assigned property and normalize real reports',async()=>{const env=await setup();await connection(env,'alpha','123');await connection(env,'beta','456');const urls=[];mockGoogle(async(url,options)=>{urls.push(url);if(url.endsWith('/token'))return Response.json({access_token:'access'});assert.equal(options.headers.Authorization,'Bearer access');const payload=JSON.parse(options.body);assert.equal(payload.requests.length,5);assert.equal(payload.requests[0].dateRanges[0].endDate,'yesterday');return Response.json(reports());});try{const res=await worker.fetch(request('/api/workspaces/alpha/analytics?days=30'),env);assert.equal(res.status,200);const report=await res.json();assert.equal(report.propertyId,'123');assert.equal(report.totals.sessions,120);assert.equal(report.previous.sessions,100);assert.equal(report.channels[0].dimensions[0],'Organic Search');assert.equal(report.timeZone,'America/New_York');assert(urls.some(u=>u.includes('properties/123:batchRunReports')));assert(!urls.some(u=>u.includes('456')));assert.equal((await worker.fetch(request('/api/workspaces/alpha/analytics?days=30&property=456'),env)).status,400);}finally{globalThis.fetch=originalFetch;}});
test('revoked Google grants require reconnect and do not return sample data',async()=>{const env=await setup();await connection(env,'alpha','123');mockGoogle(async()=>Response.json({error:'invalid_grant'},{status:400}));try{const res=await worker.fetch(request('/api/workspaces/alpha/analytics'),env);assert.equal(res.status,409);assert.equal((await res.json()).error,'google_reauthorization_required');assert.equal(env.DB.sql.prepare('SELECT status FROM analytics_connections').get().status,'reauthorize');}finally{globalThis.fetch=originalFetch;}});
test('refresh token encryption is bound to client workspace and never exposed',async()=>{const env=await setup();await connection(env,'alpha','123');const row=env.DB.sql.prepare('SELECT * FROM analytics_connections').get();assert(!row.refresh_cipher.includes('refresh-alpha'));assert.equal(await decrypt(row.refresh_cipher,env.TOKEN_ENCRYPTION_KEY,'alpha'),'refresh-alpha');await assert.rejects(decrypt(row.refresh_cipher,env.TOKEN_ENCRYPTION_KEY,'beta'));const res=await worker.fetch(request('/api/workspaces/alpha/connection'),env);const text=await res.text();assert(!text.includes('cipher'));assert(!text.includes('agency@example.com'));});
test('OAuth uses PKCE, secure cookies, single-use browser-bound state and session-bound consent',async()=>{const env=await setup();const start=await worker.fetch(new Request(origin+'/auth/google/start'),env);assert.equal(start.status,303);const url=new URL(start.headers.get('Location'));assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert(url.searchParams.get('nonce'));assert.match(start.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Lax/);const state=url.searchParams.get('state');const bad=await worker.fetch(new Request(origin+'/auth/google/callback?state='+state+'&code=bad'),env);assert.equal(bad.status,400);const cookieHeader=start.headers.get('Set-Cookie').split(';')[0];const cancelled=()=>new Request(origin+'/auth/google/callback?state='+state+'&error=access_denied',{headers:{Cookie:cookieHeader}});assert.equal((await worker.fetch(cancelled(),env)).status,303);assert.equal((await worker.fetch(cancelled(),env)).status,400);const analytics=await worker.fetch(request('/api/workspaces/alpha/authorize','admin','POST',{}),env);const result=await analytics.json();assert.equal(new URL(result.url).searchParams.get('access_type'),'offline');assert(new URL(result.url).searchParams.get('scope').includes('analytics.readonly'));});
test('signed Google identity must match audience, nonce, expiry and verified email',async()=>{const env=await setup();const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);const kid=random(),jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);mockGoogle(async()=>Response.json({keys:[{...jwk,kid,alg:'RS256',use:'sig'}]}));const encode=x=>b64(new TextEncoder().encode(JSON.stringify(x)));const claims={iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,sub:'new-user',email:'invited@example.com',email_verified:true,exp:now()+300,iat:now(),nonce:'expected'};async function sign(c){const text=encode({alg:'RS256',kid})+'.'+encode(c);return text+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(text)));}try{assert.equal((await verifyIdentity(await sign(claims),env,'expected')).sub,'new-user');for(const change of [{aud:'wrong'},{nonce:'wrong'},{exp:1},{email_verified:false},{iss:'https://attacker.example'}])await assert.rejects(verifyIdentity(await sign({...claims,...change}),env,'expected'));}finally{globalThis.fetch=originalFetch;}});
test('missing configuration fails closed and unconnected clients see no fake results',async()=>{const env=await setup();assert.equal((await worker.fetch(request('/api/workspaces/alpha/analytics'),env)).status,409);assert.equal((await worker.fetch(request('/api/session'),{...env,GOOGLE_CLIENT_SECRET:''})).status,503);assert.equal(reportRequests(90)[0].dateRanges[0].startDate,'90daysAgo');});
test('complete invited login creates a hashed session; uninvited and expired invitations create none',async()=>{
 const env=await setup(),pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const kid=random(),jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const encode=x=>b64(new TextEncoder().encode(JSON.stringify(x)));
 env.DB.sql.prepare('INSERT INTO users(id,email,invite_expires) VALUES(?,?,?)').run('new-client','new@example.com',now()+600);
 env.DB.sql.prepare('INSERT INTO memberships VALUES(?,?)').run('alpha','new-client');
 for(const [email,expected]of [['new@example.com',303],['unknown@example.com',403],['expired@example.com',403]]){
  if(email==='expired@example.com')env.DB.sql.prepare('INSERT INTO users(id,email,invite_expires) VALUES(?,?,?)').run('expired','expired@example.com',1);
  const start=await worker.fetch(new Request(origin+'/auth/google/start'),env),url=new URL(start.headers.get('Location')),state=url.searchParams.get('state'),nonce=url.searchParams.get('nonce');
  const claims={iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,sub:email,email,email_verified:true,iat:now(),exp:now()+300,nonce};
  const text=encode({alg:'RS256',kid})+'.'+encode(claims),token=text+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(text)));
  mockGoogle(async(url)=>url.endsWith('/token')?Response.json({id_token:token}):Response.json({keys:[{...jwk,kid,alg:'RS256',use:'sig'}]}));
  try{
   const result=await worker.fetch(new Request(origin+'/auth/google/callback?state='+state+'&code=authorization-code',{headers:{Cookie:start.headers.get('Set-Cookie').split(';')[0]}}),env);
   assert.equal(result.status,expected,email);
   if(expected===303){
    const cookies=result.headers.getSetCookie(),sessionCookie=cookies.find(c=>c.startsWith('__Host-vnw-session='));assert(sessionCookie);assert.match(sessionCookie,/HttpOnly; Secure; SameSite=Lax/);
    const secret=sessionCookie.split(';')[0].split('=')[1];assert(!env.DB.sql.prepare('SELECT token_hash FROM sessions WHERE user_id=?').get('new-client').token_hash.includes(secret));
    const me=await worker.fetch(new Request(origin+'/api/session',{headers:{Cookie:sessionCookie.split(';')[0]}}),env);assert.deepEqual((await me.json()).workspaces.map(w=>w.id),['alpha']);
   }else assert(!result.headers.getSetCookie().some(c=>c.startsWith('__Host-vnw-session=')));
  }finally{globalThis.fetch=originalFetch;}
 }
});
test('backend handles empty Analytics responses without inventing metrics',async()=>{const env=await setup();await connection(env,'alpha','123');mockGoogle(async url=>url.endsWith('/token')?Response.json({access_token:'access'}):Response.json({reports:Array.from({length:5},()=>({metadata:{timeZone:'UTC'}}))}));try{const response=await worker.fetch(request('/api/workspaces/alpha/analytics'),env);assert.equal(response.status,200);const data=await response.json();assert.equal(data.empty,true);assert.equal(data.totals.sessions,0);assert.deepEqual(data.channels,[]);assert.deepEqual(data.heat,[]);}finally{globalThis.fetch=originalFetch;}});
test('property assignment validates Google access before changing stored client mapping',async()=>{const env=await setup();await connection(env,'alpha','123');mockGoogle(async url=>url.endsWith('/token')?Response.json({access_token:'access'}):Response.json({error:'denied'},{status:403}));try{const denied=await worker.fetch(request('/api/workspaces/alpha/property','admin','POST',{propertyId:'999'}),env);assert.equal(denied.status,409);assert.equal(env.DB.sql.prepare('SELECT property_id FROM analytics_connections').get().property_id,'123');mockGoogle(async url=>url.endsWith('/token')?Response.json({access_token:'access'}):Response.json({rows:[]}));assert.equal((await worker.fetch(request('/api/workspaces/alpha/property','admin','POST',{propertyId:'777'}),env)).status,200);assert.equal(env.DB.sql.prepare('SELECT property_id FROM analytics_connections').get().property_id,'777');}finally{globalThis.fetch=originalFetch;}});
test('Search Console enforces tenant and admin boundaries, fixed site assignment, and hides credentials',async()=>{
 const env=await setup();const cipher=await encrypt('search-alpha',env.TOKEN_ENCRYPTION_KEY,'alpha');
 await env.DB.prepare('INSERT INTO search_connections VALUES(?,?,?,?,?,?)').bind('alpha','https://alpha.example/',cipher,'vnwmedia.seo@gmail.com','connected',now()).run();
 assert.equal((await worker.fetch(request('/api/workspaces/alpha/search','bob'),env)).status,404);
 assert.equal((await worker.fetch(request('/api/workspaces/alpha/search-authorize','alice','POST',{}),env)).status,403);
 const info=await (await worker.fetch(request('/api/workspaces/alpha/search-connection'),env)).text();assert(!info.includes('gmail'));assert(!info.includes(cipher));
 assert.equal((await worker.fetch(request('/api/workspaces/alpha/search?siteUrl=https://other.example/'),env)).status,400);
 const calls=[];mockGoogle(async(url,options)=>{calls.push({url,options});return url.endsWith('/token')?Response.json({access_token:'search-access'}):Response.json({rows:[{keys:['example'],clicks:3,impressions:20,ctr:.15,position:4}]});});
 try{const response=await worker.fetch(request('/api/workspaces/alpha/search'),env);assert.equal(response.status,200);const data=await response.json();assert.equal(data.siteUrl,'https://alpha.example/');assert.equal(data.totals.clicks,3);assert(calls.filter(c=>!c.url.endsWith('/token')).every(c=>c.url.includes(encodeURIComponent('https://alpha.example/'))));
 mockGoogle(async url=>url.endsWith('/token')?Response.json({access_token:'search-access'}):Response.json({siteEntry:[]}));
 assert.equal((await worker.fetch(request('/api/workspaces/alpha/search-property','admin','POST',{siteUrl:'https://other.example/'}),env)).status,409);
 assert.equal(env.DB.sql.prepare('SELECT site_url FROM search_connections').get().site_url,'https://alpha.example/');
 const domain='sc-domain:alpha.example';
 mockGoogle(async url=>url.endsWith('/token')?Response.json({access_token:'search-access'}):Response.json({siteEntry:[{siteUrl:domain,permissionLevel:'siteOwner'}]}));
 assert.equal((await worker.fetch(request('/api/workspaces/alpha/search-property','admin','POST',{siteUrl:domain}),env)).status,200);
 assert.equal(env.DB.sql.prepare('SELECT site_url FROM search_connections').get().site_url,domain);
 }finally{globalThis.fetch=originalFetch;}
});
test('Search Console OAuth requests readonly scope and agency account hint',async()=>{const env=await setup();const result=await worker.fetch(request('/api/workspaces/alpha/search-authorize','admin','POST',{}),env);assert.equal(result.status,200);const url=new URL((await result.json()).url);assert(url.searchParams.get('scope').includes('webmasters.readonly'));assert.equal(url.searchParams.get('login_hint'),'vnwinecoor@vnwmedia.com');assert(!url.searchParams.get('scope').includes('analytics'));});
test('Ads reports enforce tenant boundaries and use only assigned customer with search-only requests',async()=>{
 const env=await setup();await env.DB.prepare('INSERT INTO ads_connections VALUES(?,?,?,?,?,?)').bind('alpha','3636253565',await encrypt('ads-alpha',env.TOKEN_ENCRYPTION_KEY,'alpha'),'vnwmedia.seo@gmail.com','connected',now()).run();
 assert.equal((await worker.fetch(request('/api/workspaces/alpha/ads','bob'),env)).status,404);
 assert.equal((await worker.fetch(request('/api/workspaces/alpha/ads-authorize','alice','POST',{}),env)).status,403);
 assert.equal((await worker.fetch(request('/api/workspaces/alpha/ads?customerId=9999999999'),env)).status,400);
 const info=await (await worker.fetch(request('/api/workspaces/alpha/ads-connection'),env)).text();assert(!info.includes('gmail'));assert(!info.includes('cipher'));
 const calls=[];mockGoogle(async(url,options)=>{
  if(url.endsWith('/token'))return Response.json({access_token:'ads-access'});const payload=JSON.parse(options.body);calls.push({url,payload});
  if(payload.query.startsWith('SELECT customer.id'))return Response.json({results:[{customer:{id:'3636253565',descriptiveName:'Harlem',currencyCode:'USD',timeZone:'America/New_York',manager:false,testAccount:false}}]});
  if(payload.query.includes('FROM campaign'))return Response.json({results:[{campaign:{id:'1',name:'HELP_Ads_May_25',status:'ENABLED',advertisingChannelType:'SEARCH'},metrics:{impressions:'100',clicks:'10',costMicros:'123450000',conversions:2.5,conversionsValue:300}}]});
  return Response.json({results:[{segments:{date:'2026-11-01'},metrics:{impressions:'100',clicks:'10',costMicros:'123450000',conversions:2.5,conversionsValue:300}}]});
 });
 try{const response=await worker.fetch(request('/api/workspaces/alpha/ads'),env);assert.equal(response.status,200);const r=await response.json();assert.equal(r.totals.cost,123.45);assert.equal(r.totals.conversions,2.5);assert.equal(r.currency,'USD');assert.equal(r.campaigns[0].name,'HELP_Ads_May_25');assert(calls.every(c=>c.url==='https://googleads.googleapis.com/v26/customers/3636253565/googleAds:search'));assert(calls.every(c=>Object.keys(c.payload).every(k=>['query','pageToken'].includes(k))));
 mockGoogle(async url=>url.endsWith('/token')?Response.json({access_token:'ads-access'}):Response.json({error:{details:[]}},{status:403}));assert.equal((await worker.fetch(request('/api/workspaces/alpha/ads-customer','admin','POST',{customerId:'999-999-9999'}),env)).status,409);assert.equal(env.DB.sql.prepare('SELECT customer_id FROM ads_connections').get().customer_id,'3636253565');
 }finally{globalThis.fetch=originalFetch;}
});
test('Ads OAuth hints agency account and requests the Google Ads scope separately',async()=>{const env=await setup();const response=await worker.fetch(request('/api/workspaces/alpha/ads-authorize','admin','POST',{}),env);assert.equal(response.status,200);const url=new URL((await response.json()).url);assert.equal(url.searchParams.get('login_hint'),'vnwinecoor@vnwmedia.com');assert(url.searchParams.get('scope').includes('/auth/adwords'));assert(!url.searchParams.get('scope').includes('analytics'));});

test('ranking imports preserve blank and multiple positions and stay within the assigned workspace', async () => {
 const env = await setup();
 const path = '/api/workspaces/alpha/keyword-rankings';
 const time = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit'});
 const [month, year] = time.format(new Date()).split('/');
 const current = year+'-'+month;
 const d = new Date(current+'-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth()-1);
 const prior = d.toISOString().slice(0,7);
 const csv = `Month,Snapshot date,Keyword,Position\n${prior},${prior}-01,"care, NYC",6 & 7\n${current},${current}-01,"care, NYC",\n`;
 assert.equal((await worker.fetch(request(path,'alice','POST',{csv}),env)).status,403);
 assert.equal((await worker.fetch(request(path,'admin','POST',{csv}),env)).status,200);
 assert.equal((await worker.fetch(request(path,'bob'),env)).status,404);
 const {months} = await (await worker.fetch(request(path),env)).json();
 assert.deepEqual(months.filter(month=>month.date).map(month=>month.rows),[[['care, NYC','6 & 7']],[['care, NYC',null]]]);
 assert.equal(months.length,12);
 assert.equal(months.at(-1).month,current);
 const update = `Month,Snapshot date,Keyword,Position\n${current},${current}-02,"care, NYC",4\n`;
 assert.equal((await worker.fetch(request(path,'admin','POST',{csv:update}),env)).status,200);
 const updated = await (await worker.fetch(request(path),env)).json();
 assert.deepEqual(updated.months.filter(month=>month.date).map(month=>month.rows[0][1]),['6 & 7','4']);
});

test('ranking year rolls through December and January with empty incoming months', async () => {
 const env = await setup();
 await env.DB.prepare('INSERT INTO keyword_ranking_months VALUES(?,?,?)')
  .bind('alpha','2026-11',JSON.stringify({month:'2026-11',date:'2026-11-01',rows:[['exact keyword','8']]})).run();
 const RealDate = Date;
 try {
  for (const [date, firstMonth, lastMonth] of [
   ['2026-11-06T12:00:00Z','2025-12','2026-11'],
   ['2026-12-06T12:00:00Z','2026-01','2026-12'],
   ['2027-01-06T12:00:00Z','2026-02','2027-01']
  ]) {
   globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [date])); }
   };
   const response = await worker.fetch(request('/api/workspaces/alpha/keyword-rankings'),env);
   assert.equal(response.status,200);
   const {months} = await response.json();
   assert.equal(months.length,12);
   assert.equal(months[0].month,firstMonth);
   assert.equal(months.at(-1).month,lastMonth);
   if(lastMonth!=='2026-11') assert.deepEqual(months.at(-1).rows,[]);
  }
 } finally {
  globalThis.Date = RealDate;
 }
});

test('Drive authorization and controls are admin-only and tenant bound',async()=>{
 const env=await setup();
 for(const [suffix,method]of [['drive-connection','GET'],['drive-authorize','POST'],['drive-source','POST'],['drive-sync','POST']]){
  assert.equal((await worker.fetch(request('/api/workspaces/beta/'+suffix,'alice',method,method==='POST'?{}:undefined),env)).status,404);
  assert.equal((await worker.fetch(request('/api/workspaces/alpha/'+suffix,'alice',method,method==='POST'?{}:undefined),env)).status,403);
 }
 const response=await worker.fetch(request('/api/workspaces/alpha/drive-authorize','admin','POST',{}),env);
 assert.equal(response.status,200);const url=new URL((await response.json()).url);
 assert.equal(url.searchParams.get('login_hint'),'vnwinecoor@vnwmedia.com');assert.match(url.searchParams.get('scope'),/drive.readonly/);assert(!url.searchParams.get('scope').includes('drive.file'));
});

test('account migration preserves the existing property and grant when verification fails',async()=>{
 const env=await setup();
 await connection(env,'alpha','123');
 env.DB.sql.prepare("UPDATE analytics_connections SET google_email=? WHERE workspace_id='alpha'").run('vnwmedia.seo@gmail.com');
 const read=()=>env.DB.sql.prepare("SELECT * FROM analytics_connections WHERE workspace_id='alpha'").get();
 const previous=read();
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const kid=random(),jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const encode=x=>b64(new TextEncoder().encode(JSON.stringify(x)));
 for(const allowed of [false,true]){
  const start=await worker.fetch(request('/api/workspaces/alpha/authorize','admin','POST',{}),env);
  const url=new URL((await start.json()).url);
  const email='vnwinecoor@vnwmedia.com';
  const claims={iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,sub:email,email,email_verified:true,iat:now(),exp:now()+300,nonce:url.searchParams.get('nonce')};
  const text=encode({alg:'RS256',kid})+'.'+encode(claims);
  const token=text+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(text)));
  mockGoogle(async(target,options)=>{
   if(target.endsWith('/token')){
    if(new URLSearchParams(options.body).get('grant_type')==='refresh_token')return Response.json({access_token:'new-access'});
    return Response.json({id_token:token,refresh_token:'new-refresh',scope:'https://www.googleapis.com/auth/analytics.readonly'});
   }
   if(target.includes('properties/123:batchRunReports')){
    assert.equal(options.headers.Authorization,'Bearer new-access');
    return allowed?Response.json(reports()):Response.json({}, {status:403});
   }
   return Response.json({keys:[{...jwk,kid,alg:'RS256',use:'sig'}]});
  });
  try{
   const callback=origin+'/auth/google/callback?state='+url.searchParams.get('state')+'&code=authorization-code';
   const cookies=start.headers.get('Set-Cookie').split(';')[0]+'; __Host-vnw-session=admin-token';
   const result=await worker.fetch(new Request(callback,{headers:{Cookie:cookies}}),env);
   if(!allowed){assert.equal(result.status,409);assert.deepEqual(read(),previous);}
   else{
    assert.equal(result.status,303);
    assert.equal(read().property_id,'123');
    assert.equal(read().google_email,email);
    assert.equal(await decrypt(read().refresh_cipher,env.TOKEN_ENCRYPTION_KEY,'alpha'),'new-refresh');
   }
  }finally{globalThis.fetch=originalFetch;}
 }
});

test('Search Console yearly history matches workbook keywords and preserves missing months',async()=>{
 const env=await setup();
 const cipher=await encrypt('search-alpha',env.TOKEN_ENCRYPTION_KEY,'alpha');
 await env.DB.prepare('INSERT INTO search_connections VALUES(?,?,?,?,?,?)').bind('alpha','sc-domain:alpha.example',cipher,'vnwinecoor@vnwmedia.com','connected',now()).run();
 await env.DB.prepare('INSERT INTO keyword_ranking_months VALUES(?,?,?)').bind('alpha','2020-02',JSON.stringify({month:'2020-02',date:'2020-02-29',rows:[['design (nj)',null],['missing query',null]]})).run();
 const requests=[];
 mockGoogle(async(url,options)=>{
  if(url.endsWith('/token'))return Response.json({access_token:'access'});
  assert(url.includes('sc-domain%3Aalpha.example'));
  const query=JSON.parse(options.body);
  requests.push(query);
  return Response.json({rows:[{keys:[query.dimensionFilterGroups?'design (nj)':'top query'],impressions:4,position:8.25}]});
 });
 try{
  assert.equal((await worker.fetch(request('/api/workspaces/alpha/search-history','bob'),env)).status,404);
  const response=await worker.fetch(request('/api/workspaces/alpha/search-history'),env);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.months.length,12);
  assert.equal(result.referenceDate,'2020-02-29');
  assert.equal(result.terms[0].tracked,true);
  assert(result.terms[0].positions.includes(8.25));
  assert(result.terms[1].positions.every(position=>position===null));
  assert(result.terms.some(term=>term.term==='top query'&&!term.tracked));
  assert(requests[1].dimensionFilterGroups[0].filters[0].expression.includes('design \\(nj\\)'));
 }finally{globalThis.fetch=originalFetch;}
});
