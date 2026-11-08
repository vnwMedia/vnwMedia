import {decrypt,fail} from './security.mjs';
import {tokenRequest,googleFetch,precedingDateRange} from './google.mjs';
export const ADS_SCOPE='https://www.googleapis.com/auth/adwords';
export const ADS_VERSION='v26';
export async function adsReader(env,row){
 if(row.status!=='connected')fail(409,'google_reauthorization_required');
 if(!['vnwmedia.seo@gmail.com','vnwinecoor@vnwmedia.com'].includes(row.google_email.toLowerCase()))fail(403,'agency_account_required');
 const refresh=await decrypt(row.refresh_cipher,env.TOKEN_ENCRYPTION_KEY,row.workspace_id);
 let token;try{token=(await tokenRequest(env,{grant_type:'refresh_token',refresh_token:refresh})).access_token;}catch(error){
  if(error.code==='google_reauthorization_required')await env.DB.prepare("UPDATE ads_connections SET status='reauthorize' WHERE workspace_id=? AND refresh_cipher=?").bind(row.workspace_id,row.refresh_cipher).run();throw error;
 }
 // This reader has a single Google endpoint: googleAds:search. No mutation endpoint exists.
 return async(customerId,query)=>{
  if(!/^\d{10}$/.test(customerId))fail(400,'invalid_ads_customer');
  const rows=[];let pageToken;
  for(let page=0;page<5;page++){
   const response=await googleFetch(`https://googleads.googleapis.com/${ADS_VERSION}/customers/${customerId}/googleAds:search`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query,...(pageToken?{pageToken}:{})})});
   if(!response.ok){
    const details=await response.json().catch(()=>({}));const codes=(details.error?.details||[]).flatMap(d=>(d.errors||[]).flatMap(e=>Object.values(e.errorCode||{})));
    if(codes.includes('CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION'))fail(409,'ads_production_approval_required');
    if(response.status===401)fail(409,'google_reauthorization_required');
    if(response.status===403||response.status===404)fail(409,'ads_access_denied');
    if(response.status===429)fail(429,'google_rate_limited');fail(502,'ads_unavailable');
   }
   const data=await response.json();rows.push(...(data.results||[]));pageToken=data.nextPageToken;if(!pageToken)return rows;
  }
  fail(502,'ads_report_too_large');
 };
}
export async function adsCustomer(read,customerId){
 const rows=await read(customerId,'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager, customer.test_account FROM customer LIMIT 1');
 const customer=rows[0]?.customer;if(!customer||String(customer.id)!==customerId||customer.manager||customer.testAccount)fail(409,'invalid_ads_account');return customer;
}
export function adsDates(days,timeZone,date=new Date()){
 if(![30,90].includes(days))fail(400,'invalid_date_range');
 const today=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(date),end=new Date(today+'T00:00:00Z');end.setUTCDate(end.getUTCDate()-1);const start=new Date(end);start.setUTCDate(start.getUTCDate()-days+1);return {startDate:start.toISOString().slice(0,10),endDate:end.toISOString().slice(0,10)};
}
const fields='metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value';
function metrics(m={}){const impressions=Number(m.impressions||0),clicks=Number(m.clicks||0),cost=Number(m.costMicros||0)/1e6,conversions=Number(m.conversions||0);return {impressions,clicks,cost,conversions,conversionValue:Number(m.conversionsValue||0),ctr:impressions?clicks/impressions:0,averageCpc:clicks?cost/clicks:0,costPerConversion:conversions?cost/conversions:null};}
export function adsMonthDates(month,timeZone,date=new Date()){
 if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month))fail(400,'invalid_date_range');
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(x=>[x.type,x.value]));
 const today=parts.year+'-'+parts.month+'-'+parts.day,current=today.slice(0,7),cutoff=new Date(current+'-01T00:00:00Z');cutoff.setUTCMonth(cutoff.getUTCMonth()-11);
 if(month<cutoff.toISOString().slice(0,7)||month>current)fail(400,'invalid_date_range');
 const end=new Date(month+'-01T00:00:00Z');end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
 const yesterday=new Date(today+'T00:00:00Z');yesterday.setUTCDate(yesterday.getUTCDate()-1);
 return {startDate:month+'-01',endDate:(end<yesterday?end:yesterday).toISOString().slice(0,10)};
}
export async function getAdsCalls(read,customerId,dateRange){
 if(dateRange.endDate<dateRange.startDate)return [];
 const next=new Date(dateRange.endDate+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
 const rows=await read(customerId,`SELECT call_view.resource_name, campaign.name, call_view.start_call_date_time, call_view.end_call_date_time, call_view.call_duration_seconds, call_view.call_status, call_view.caller_country_code, call_view.caller_area_code, call_view.type, call_view.call_tracking_display_location FROM call_view WHERE call_view.start_call_date_time >= '${dateRange.startDate} 00:00:00' AND call_view.start_call_date_time < '${next.toISOString().slice(0,10)} 00:00:00' ORDER BY call_view.start_call_date_time DESC`);
 return rows.filter(r=>r.callView).map(({callView:c,campaign})=>({id:c.resourceName,campaign:campaign?.name||null,start:c.startCallDateTime,end:c.endCallDateTime,durationSeconds:Number(c.callDurationSeconds||0),status:c.callStatus,countryCode:c.callerCountryCode||null,areaCode:c.callerAreaCode||null,type:c.type,displayLocation:c.callTrackingDisplayLocation}));
}
export async function getAdsReport(env,row,days,month=null,summary=false){
 const read=await adsReader(env,row),customer=await adsCustomer(read,row.customer_id),dateRange=month?adsMonthDates(month,customer.timeZone):adsDates(days,customer.timeZone),where=`segments.date BETWEEN '${dateRange.startDate}' AND '${dateRange.endDate}'`;
 const hasDays=dateRange.endDate>=dateRange.startDate;
 const prior=hasDays?precedingDateRange(dateRange):null;
 const dailyWhere=prior?`segments.date BETWEEN '${prior.startDate}' AND '${dateRange.endDate}'`:where;
 const dailyRows=()=>read(row.customer_id,`SELECT segments.date, ${fields} FROM customer WHERE ${dailyWhere} ORDER BY segments.date`);
 const [campaigns,rows]=!hasDays?[[],[]]:await Promise.all([
  summary?[]:read(row.customer_id,`SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, ${fields} FROM campaign WHERE ${where} ORDER BY metrics.cost_micros DESC`),
  dailyRows()
 ]);
 const daily=prior?rows.filter(r=>r.segments.date>=dateRange.startDate):rows;
 const totalsFor=entries=>metrics(entries.reduce((totals,row)=>{for(const key of ['impressions','clicks','costMicros','conversions','conversionsValue'])totals[key]=(totals[key]||0)+Number(row.metrics?.[key]||0);return totals;},{}));
 const totals=totalsFor(daily),previous=prior?totalsFor(rows.filter(r=>r.segments.date<dateRange.startDate)):null;
 const activity=daily.map(r=>({date:r.segments.date,...metrics(r.metrics)}));
 if(summary)return {dateRange,currency:customer.currencyCode,totals,daily:activity,previousClicks:previous?.clicks??null};
 let calls=[],callsError=null;
 try{calls=await getAdsCalls(read,row.customer_id,dateRange);}catch(error){callsError=error.code||'ads_unavailable';}
 return {source:'google-ads',calls,callsError,month,callNote:'Google Ads call reporting only. The reporting API returns caller country and area codes when available. Times use the account time zone. Reported calls and conversions are separate measures.',customerId:row.customer_id,accountName:customer.descriptiveName,currency:customer.currencyCode,timeZone:customer.timeZone,dateRange,fetchedAt:new Date().toISOString(),totals,previous,previousDateRange:prior,campaigns:campaigns.map(r=>({id:r.campaign.id,name:r.campaign.name,status:r.campaign.status,type:r.campaign.advertisingChannelType,...metrics(r.metrics)})),daily:activity,note:'Selected reporting period in the Google Ads account time zone; the current month ends yesterday. All campaigns with reported activity are included. Conversions can be fractional and can change as attribution completes. Conversion value reflects Google Ads configuration; it is not independently verified revenue.'};
}
