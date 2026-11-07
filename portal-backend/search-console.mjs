import {decrypt,fail,now} from './security.mjs';
import {tokenRequest,googleFetch} from './google.mjs';
export const SEARCH_SCOPE='https://www.googleapis.com/auth/webmasters.readonly';
export async function searchRequest(env,row){
 if(row.status!=='connected')fail(409,'google_reauthorization_required');
 const refresh=await decrypt(row.refresh_cipher,env.TOKEN_ENCRYPTION_KEY,row.workspace_id);
 let result;try{result=await tokenRequest(env,{grant_type:'refresh_token',refresh_token:refresh});}catch(error){
  if(error.code==='google_reauthorization_required')await env.DB.prepare("UPDATE search_connections SET status='reauthorize' WHERE workspace_id=? AND refresh_cipher=?").bind(row.workspace_id,row.refresh_cipher).run();throw error;
 }
 return async(url,payload)=>{
  // Only fixed Search Console origins are callable, never client-supplied endpoints.
  if(!url.startsWith('https://www.googleapis.com/webmasters/v3/'))fail(400,'invalid_site');
  const response=await googleFetch(url,{method:payload?'POST':'GET',headers:{Authorization:'Bearer '+result.access_token,'Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})});
  if(response.status===401)fail(409,'google_reauthorization_required');
  if(response.status===403||response.status===404)fail(409,'search_access_denied');
  if(response.status===429)fail(429,'google_rate_limited');if(!response.ok)fail(502,'search_unavailable');return response.json();
 };
}
export function searchDates(days,date=new Date()){
 const pacific=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
 const end=new Date(pacific+'T00:00:00Z');end.setUTCDate(end.getUTCDate()-3);const start=new Date(end);start.setUTCDate(start.getUTCDate()-days+1);
 return {startDate:start.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10)};
}
export async function getSearchReport(env,row,days){
 const request=await searchRequest(env,row),dateRange=searchDates(days),url='https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(row.site_url)+'/searchAnalytics/query';
 const query=dimensions=>request(url,{...dateRange,type:'web',dataState:'final',dimensions,rowLimit:dimensions.length?1000:1});
 const [total,daily,queries,pages]=await Promise.all([query([]),query(['date']),query(['query']),query(['page'])]);
 return {source:'search-console',siteUrl:row.site_url,dateRange,fetchedAt:new Date().toISOString(),totals:total.rows?.[0]||{clicks:0,impressions:0,ctr:0,position:0},daily:daily.rows||[],queries:queries.rows||[],pages:pages.rows||[],note:'Final Web Search data, ending three days ago in Pacific time. Query/page tables contain up to 1,000 rows; Google may omit anonymized queries. Average position is Search Console average, not a fixed-location keyword rank.'};
}
