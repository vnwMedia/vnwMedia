import {fail} from './security.mjs';

const pageId='175860625844689';
const instagramUsername='vnwmediallc';

export async function getMetaReport(env){
 const token=env.META_VNW_PAGE_TOKEN,version=env.META_GRAPH_VERSION;
 if(!token||!/^v\d+\.\d+$/.test(version||''))fail(409,'meta_not_connected');
 async function read(resource,params){
  const url=new URL(`https://graph.facebook.com/${version}/${resource}`);
  url.search=new URLSearchParams(params);
  const response=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});
  const data=await response.json();
  if(!response.ok||data.error)fail(502,'meta_report_unavailable');
  return data;
 }
 const facebook=async()=>{
  const [page,posts]=await Promise.all([
   read(pageId,{fields:'id,name,followers_count'}),
   read(`${pageId}/published_posts`,{fields:'created_time,permalink_url,message,shares',limit:20})
  ]);
  if(page.id!==pageId||!Array.isArray(posts.data))fail(502,'meta_report_unavailable');
  const until=Math.floor(Date.now()/1000);
  const insights=await read(`${pageId}/insights`,{
   metric:'page_media_view',period:'day',since:until-28*86400,until
  }).catch(()=>null);
  const views=insights?.data?.find(metric=>metric.name==='page_media_view')?.values||[];
  return {followers:page.followers_count??null,views:views.map(day=>({end:day.end_time,total:day.value})),posts:posts.data.map(post=>({
   date:post.created_time,title:post.message,url:post.permalink_url,shares:post.shares?.count??null
  }))};
 };
 const instagram=async()=>{
  const page=await read(pageId,{fields:'id,instagram_business_account{id,username,followers_count}'});
  const account=page.instagram_business_account;
  if(page.id!==pageId||!/^\d+$/.test(account?.id||'')||account?.username?.toLowerCase()!==instagramUsername)fail(502,'meta_report_unavailable');
  const media=await read(`${account.id}/media`,{fields:'timestamp,permalink,caption,media_type,like_count,comments_count',limit:20});
  if(!Array.isArray(media.data))fail(502,'meta_report_unavailable');
  return {followers:account.followers_count??null,posts:media.data.map(post=>({
   date:post.timestamp,title:post.caption,url:post.permalink,type:post.media_type,
   reactions:post.like_count??null,comments:post.comments_count??null
  }))};
 };
 const [facebookResult,instagramResult]=await Promise.allSettled([facebook(),instagram()]);
 return {source:'meta',fetchedAt:new Date().toISOString(),
  facebook:facebookResult.status==='fulfilled'?facebookResult.value:null,
  instagram:instagramResult.status==='fulfilled'?instagramResult.value:null};
}
