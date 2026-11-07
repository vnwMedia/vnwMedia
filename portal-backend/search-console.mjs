import {decrypt,fail,now} from './security.mjs';
import {tokenRequest,googleFetch,precedingDateRange} from './google.mjs';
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
export async function getSearchReport(env,row,days,summary=false){
 const request=await searchRequest(env,row),dateRange=searchDates(days),url='https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(row.site_url)+'/searchAnalytics/query';
 const query=(dimensions,range=dateRange)=>request(url,{...range,type:'web',dataState:'final',dimensions,rowLimit:dimensions.length?1000:1});
 const reports=summary?[query([],precedingDateRange(dateRange)).catch(()=>null)]:[query(['query']),query(['page'])];
 const [total,daily,extra,pages]=await Promise.all([query([]),query(['date']),...reports]);
 const totals=total.rows?.[0]||{clicks:0,impressions:0,ctr:0,position:0};
 if(summary)return {dateRange,totals,daily:daily.rows||[],previousClicks:extra?(extra.rows?.[0]?.clicks??0):null};
 return {source:'search-console',siteUrl:row.site_url,dateRange,fetchedAt:new Date().toISOString(),totals,daily:daily.rows||[],queries:extra.rows||[],pages:pages.rows||[],note:'Final Web Search data, ending three days ago in Pacific time. Query/page tables contain up to 1,000 rows; Google may omit anonymized queries. Average position is Search Console average, not a fixed-location keyword rank.'};
}

export function searchMonths(date=new Date()){
 const end=searchDates(30,date).endDate;
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit'}).formatToParts(date).map(part=>[part.type,part.value]));
 const month=new Date(parts.year+'-'+parts.month+'-01T00:00:00Z');
 month.setUTCMonth(month.getUTCMonth()-11);
 return Array.from({length:12},()=>{
  const startDate=month.toISOString().slice(0,10);
  month.setUTCMonth(month.getUTCMonth()+1);
  const lastDate=new Date(month.getTime()-86400000).toISOString().slice(0,10);
  const endDate=lastDate<end?lastDate:end;
  return {month:startDate.slice(0,7),startDate,endDate:endDate>=startDate?endDate:null,partial:endDate<lastDate};
 });
}

export async function getSearchHistory(env,row,reference){
 const months=searchMonths(),available=months.filter(month=>month.endDate);
 const request=await searchRequest(env,row);
 const url='https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(row.site_url)+'/searchAnalytics/query';
 const query=(startDate,endDate,extra={})=>request(url,{startDate,endDate,type:'web',dataState:'final',dimensions:['query'],rowLimit:100,...extra});
 const top=await query(available[0].startDate,available.at(-1).endDate,{rowLimit:30});
 const terms=new Map(),escaped=[];
 for(const [term,tracked] of [...(reference?.rows||[]).map(([term])=>[term,true]),...(top.rows||[]).map(item=>[item.keys?.[0],false])]){
  if(typeof term!=='string'||!term.trim())continue;
  const key=term.toLowerCase();
  if(terms.has(key))continue;
  const literal=term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  if(terms.size>=100||escaped.join('|').length+literal.length+10>3900)continue;
  escaped.push(literal);
  terms.set(key,{term,tracked,positions:Array(12).fill(null)});
 }
 const filter={dimensionFilterGroups:[{filters:[{dimension:'query',operator:'includingRegex',expression:'(?i)^('+escaped.join('|')+')$'}]}]};
 if(terms.size){
  for(let start=0;start<months.length;start+=3){
   await Promise.all(months.slice(start,start+3).map(async(month,offset)=>{
    if(!month.endDate)return;
    const report=await query(month.startDate,month.endDate,filter);
    for(const item of report.rows||[]){
     const target=terms.get(item.keys?.[0]?.toLowerCase());
     if(target&&item.impressions>0&&Number.isFinite(item.position)){
      target.positions[start+offset]=item.position;
     }
    }
   }));
  }
 }
 return {months,terms:[...terms.values()],referenceDate:reference?.date||null,trackedCount:reference?.rows.length||0};
}
