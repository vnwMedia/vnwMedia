import {fail} from './security.mjs';

const pageId='175860625844689';
const instagramUsername='vnwmediallc';
const day=86400;
const dateLabel=value=>new Date(value*1000).toISOString().slice(0,10);
const timestamp=(year,month,date)=>Date.UTC(year,month,date)/1000;

export function metaRanges(start,end,now=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(({type,value})=>[type,value]));
 const year=Number(parts.year),month=Number(parts.month)-1,today=timestamp(year,month,Number(parts.day));
 const earliest=timestamp(year,month-11,1);
 const parse=value=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))fail(400,'invalid_meta_range');
  const time=Date.parse(value+'T00:00:00Z')/1000;
  if(!Number.isFinite(time)||dateLabel(time)!==value)fail(400,'invalid_meta_range');
  return time;
 };
 const defaults=start==null&&end==null;
 const since=defaults?timestamp(year,month-1,1):parse(start);
 const days=defaults?Math.min(30,(timestamp(year,month,1)-since)/day,(since-timestamp(year,month-2,1))/day):(parse(end)-since)/day+1;
 const until=since+days*day;
 if(days<1||days>30||until>today||since<earliest)fail(400,'invalid_meta_range');
 const first=new Date(since*1000),y=first.getUTCFullYear(),m=first.getUTCMonth(),d=first.getUTCDate();
 const matching=timestamp(y,m-1,d),monthStart=timestamp(y,m,1),monthEnd=timestamp(y,m+1,1);
 const aligned=matching<monthStart&&matching+days*day<=monthStart&&until<=monthEnd;
 const earlier=aligned?matching:since-days*day;
 const range=(from,to)=>({since:from,until:to,start:dateLabel(from),end:dateLabel(to-day)});
 return {current:range(since,until),previous:range(earlier,earlier+days*day),comparison:aligned?'Previous month':'Previous period',latest:dateLabel(today-day),earliest:dateLabel(earliest)};
}

function facebookSummary(data,range){
 const dates=new Map();
 for(const metric of data?.data||[]){
  const values=new Map();
  for(const entry of metric.values||[]){
   const end=Date.parse(entry.end_time)/1000;
   if(!Number.isFinite(end)||!Number.isFinite(entry.value))continue;
   const date=dateLabel(end-day);
   if(date>=range.start&&date<=range.end)values.set(date,entry.value);
  }
  dates.set(metric.name,values);
 }
 const values=name=>[...(dates.get(name)?.values()||[])];
 const sum=name=>{
  const numbers=values(name);
  return numbers.length===(range.until-range.since)/day?numbers.reduce((a,b)=>a+b,0):null;
 };
 const reach=values('page_total_media_view_unique');
 const follows=sum('page_daily_follows_unique'),unfollows=sum('page_daily_unfollows_unique');
 return {reach:reach.length===(range.until-range.since)/day?reach.reduce((a,b)=>a+b,0)/reach.length:null,
  engagement:sum('page_post_engagements'),followers:follows!=null&&unfollows!=null?follows-unfollows:null,
  views:[...(dates.get('page_media_view')||[])].map(([date,total])=>({date,total}))};
}

function instagramSummary(metrics,followers){
 const total=name=>{
  const value=metrics?.data?.find(metric=>metric.name===name)?.total_value?.value;
  return Number.isFinite(value)?value:null;
 };
 const breakdown=followers?.data?.find(metric=>metric.name==='follows_and_unfollows')?.total_value?.breakdowns?.find(item=>item.dimension_keys?.[0]==='follow_type');
 const count=key=>breakdown?.results?.find(item=>item.dimension_values?.[0]===key)?.value;
 const gained=count('FOLLOWER'),lost=count('NON_FOLLOWER');
 return {reach:total('reach'),engagement:total('total_interactions'),followers:Number.isFinite(gained)&&Number.isFinite(lost)?gained-lost:null};
}

export async function getMetaReport(env,start=null,end=null){
 const token=env.META_VNW_PAGE_TOKEN,version=env.META_GRAPH_VERSION;
 if(!token||!/^v\d+\.\d+$/.test(version||''))fail(409,'meta_not_connected');
 const {current,previous,comparison,latest,earliest}=metaRanges(start,end);
 async function read(resource,params){
  const url=new URL(`https://graph.facebook.com/${version}/${resource}`);
  url.search=new URLSearchParams(params);
  const response=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});
  const data=await response.json();
  if(!response.ok||data.error)fail(502,'meta_report_unavailable');
  return data;
 }
 const facebook=async()=>{
  const period=async range=>facebookSummary(await read(`${pageId}/insights`,{
   metric:'page_media_view,page_total_media_view_unique,page_post_engagements,page_daily_follows_unique,page_daily_unfollows_unique',
   period:'day',since:range.since,until:range.until
  }).catch(()=>null),range);
  const [page,posts,selected,prior]=await Promise.all([
   read(pageId,{fields:'id,name,followers_count'}),
   read(`${pageId}/published_posts`,{fields:'created_time,permalink_url,message,shares',limit:20}),
   period(current),period(previous)
  ]);
  if(page.id!==pageId||!Array.isArray(posts.data))fail(502,'meta_report_unavailable');
  return {followers:page.followers_count??null,views:selected.views,selected,prior,posts:posts.data.map(post=>({
   date:post.created_time,title:post.message,url:post.permalink_url,shares:post.shares?.count??null
  }))};
 };
 const instagram=async()=>{
  const page=await read(pageId,{fields:'id,instagram_business_account{id,username,followers_count}'});
  const account=page.instagram_business_account;
  if(page.id!==pageId||!/^\d+$/.test(account?.id||'')||account?.username?.toLowerCase()!==instagramUsername)fail(502,'meta_report_unavailable');
  const period=async range=>{
   const params={period:'day',metric_type:'total_value',since:range.since,until:range.until};
   const [metrics,followers]=await Promise.all([
    read(`${account.id}/insights`,{...params,metric:'reach,total_interactions'}).catch(()=>null),
    read(`${account.id}/insights`,{...params,metric:'follows_and_unfollows',breakdown:'follow_type'}).catch(()=>null)
   ]);
   return instagramSummary(metrics,followers);
  };
  const [media,selected,prior]=await Promise.all([
   read(`${account.id}/media`,{fields:'timestamp,permalink,caption,media_type,like_count,comments_count',limit:20}),
   period(current),period(previous)
  ]);
  if(!Array.isArray(media.data))fail(502,'meta_report_unavailable');
  return {followers:account.followers_count??null,selected,prior,posts:media.data.map(post=>({
   date:post.timestamp,title:post.caption,url:post.permalink,type:post.media_type,
   reactions:post.like_count??null,comments:post.comments_count??null
  }))};
 };
 const [facebookResult,instagramResult]=await Promise.allSettled([facebook(),instagram()]);
 return {source:'meta',fetchedAt:new Date().toISOString(),current:{start:current.start,end:current.end},previous:{start:previous.start,end:previous.end},comparison,latest,earliest,
  facebook:facebookResult.status==='fulfilled'?facebookResult.value:null,
  instagram:instagramResult.status==='fulfilled'?instagramResult.value:null};
}
