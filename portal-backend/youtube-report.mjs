import {decrypt,fail} from './security.mjs';
import {googleFetch,tokenRequest} from './google.mjs';

export const youtubeScopes=[
 'https://www.googleapis.com/auth/youtube.readonly',
 'https://www.googleapis.com/auth/yt-analytics.readonly'
];
export const youtubeHandle='vnwmedia_';
export const youtubeAccount='vnwinecoor@gmail.com';;
export const youtubeCredentials=env=>({GOOGLE_CLIENT_ID:env.YOUTUBE_GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET:env.YOUTUBE_GOOGLE_CLIENT_SECRET});
export const youtubeConfigured=env=>Boolean(env.YOUTUBE_GOOGLE_CLIENT_ID&&env.YOUTUBE_GOOGLE_CLIENT_SECRET&&env.YOUTUBE_GOOGLE_CLIENT_ID!==env.GOOGLE_CLIENT_ID);
const dataApi='https://www.googleapis.com/youtube/v3/';
const metrics=['views','likes','comments','shares','estimatedMinutesWatched','subscribersGained','subscribersLost'];
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
const channelIdPattern=/^UC[A-Za-z0-9_-]{22}$/;
const videoIdPattern=/^[A-Za-z0-9_-]{11}$/;

export async function getYouTubeReport(env,workspaceId,cipher,expectedId=null){
 const refresh=await decrypt(cipher,env.TOKEN_ENCRYPTION_KEY,workspaceId);
 const {access_token:token}=await tokenRequest(youtubeCredentials(env),{grant_type:'refresh_token',refresh_token:refresh});
 if(!token)fail(502,'youtube_unavailable');
 const get=async(base,params)=>{
  const response=await googleFetch(base+'?'+new URLSearchParams(params),{headers:{Authorization:'Bearer '+token}});
  if(response.status===401)fail(409,'google_reauthorization_required');
  if(!response.ok)fail(502,'youtube_unavailable');
  return response.json();
 };
 const mine=get(dataApi+'channels',{part:'snippet,statistics,contentDetails',mine:'true',maxResults:50});
 const assigned=expectedId?null:get(dataApi+'channels',{part:'id',forHandle:youtubeHandle});
 const [owned,target]=await Promise.all([mine,assigned]);
 const id=expectedId||target?.items?.[0]?.id;
 const channel=owned.items?.find(item=>item.id===id);
 if(!channelIdPattern.test(id||'')||!channel)fail(409,'youtube_wrong_channel');

 const today=Date.parse(dateFormat.format(new Date())),date=offset=>new Date(today-offset*86400000).toISOString().slice(0,10);
 const startDate=date(30),endDate=date(1);
 const analytics=params=>get('https://youtubeanalytics.googleapis.com/v2/reports',{ids:'channel=='+id,startDate,endDate,...params});
 const uploads=channel.contentDetails?.relatedPlaylists?.uploads;
 const playlist=uploads?get(dataApi+'playlistItems',{part:'contentDetails',playlistId:uploads,maxResults:20}):null;
 const [report,activity,recent]=await Promise.all([
  analytics({metrics:metrics.join(',')}),
  analytics({dimensions:'day',sort:'day',metrics:'views'}),
  playlist
 ]);
 const headers=report.columnHeaders?.map(column=>column.name)||[];
 const numeric=value=>Number.isFinite(value)?value:null;
 const totals=Object.fromEntries(metrics.map(metric=>{
  return [metric,numeric(report.rows?.[0]?.[headers.indexOf(metric)])];
 }));
 const activityHeaders=activity.columnHeaders?.map(column=>column.name)||[];
 const dayColumn=activityHeaders.indexOf('day'),viewsColumn=activityHeaders.indexOf('views');
 const daily=(activity.rows||[]).flatMap(row=>/^\d{4}-\d{2}-\d{2}$/.test(row[dayColumn]||'')&&Number.isFinite(row[viewsColumn])
  ?[{dimensions:[row[dayColumn]],value:row[viewsColumn]}]:[]);
 const videoIds=(recent?.items||[]).map(item=>item.contentDetails?.videoId).filter(id=>videoIdPattern.test(id||''));
 const videoReport=videoIds.length?await get(dataApi+'videos',{part:'snippet,statistics,status',id:videoIds.join(',')}):null;
 const count=raw=>typeof raw==='string'&&/^\d+$/.test(raw)&&Number.isSafeInteger(Number(raw))?Number(raw):null;
 const publicVideos=new Map((videoReport?.items||[])
  .filter(video=>video.snippet?.channelId===id&&video.status?.privacyStatus==='public')
  .map(video=>[video.id,video]));
 const videos=videoIds.flatMap(id=>{
  const video=publicVideos.get(id);
  return video?[{title:video.snippet.title,date:video.snippet.publishedAt?.slice(0,10),url:'https://www.youtube.com/watch?v='+id,
   views:count(video.statistics?.viewCount),likes:count(video.statistics?.likeCount),comments:count(video.statistics?.commentCount)}]:[];
 });
 return {id,name:channel.snippet?.title||'VNW Media',startDate,endDate,totals,
  subscribers:channel.statistics?.hiddenSubscriberCount?null:count(channel.statistics?.subscriberCount),
  daily,videos};
}

export async function revokeYouTube(env,workspaceId,cipher){
 const token=await decrypt(cipher,env.TOKEN_ENCRYPTION_KEY,workspaceId);
 const response=await googleFetch('https://oauth2.googleapis.com/revoke',{method:'POST',body:new URLSearchParams({token})});
 if(!response.ok){
  const error=await response.json().catch(()=>null);
  if(response.status!==400||error?.error!=='invalid_token')fail(502,'youtube_unavailable');
 }
}
