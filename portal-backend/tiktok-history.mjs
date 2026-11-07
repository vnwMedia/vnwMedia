import {getTiktokReport,tiktokConfigured} from './tiktok-report.mjs';

const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const metrics=['views','likes','comments','shares'];
const calendarDay=(date,offset)=>new Date(Date.parse(date)+offset*86400000).toISOString().slice(0,10);
const monthStart=(month,offset)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-1+offset,1)).toISOString().slice(0,10);
const validCount=value=>Number.isSafeInteger(value)&&value>=0;

export async function captureTiktokDay(env,id,report){
 if(!tiktokConfigured(env))return;
 const today=dateFormat.format(new Date());
 const existing=await env.DB.prepare('SELECT day FROM tiktok_snapshots WHERE workspace_id=? AND day=?').bind(id,today).first();
 if(existing)return;
 report??=await getTiktokReport(env,id);
 if(!report?.videos?.length)return;
 const videos={};
 for(const video of report.videos){
  const videoId=video.url?.match(/\/video\/(\d+)$/)?.[1];
  if(!videoId)continue;
  const counters=metrics.map(metric=>validCount(video[metric])?video[metric]:null);
  if(counters.some(value=>value!==null))videos[videoId]=counters;
 }
 if(!Object.keys(videos).length)return;
 const day=dateFormat.format(new Date(report.fetchedAt));
 await env.DB.prepare('INSERT OR IGNORE INTO tiktok_snapshots(workspace_id,day,counters) VALUES(?,?,?)').bind(id,day,JSON.stringify(videos)).run();
}

function dailyChange(previous,current,day){
 const row={day};
 for(const [index,metric] of metrics.entries()){
  const changes=Object.entries(current).flatMap(([id,counters])=>{
   const before=previous[id]?.[index],after=counters[index];
   return validCount(before)&&validCount(after)?[after-before]:[];
  });
  row[metric]=changes.length?changes.reduce((sum,value)=>sum+value,0):null;
 }
 return row;
}

export function summarizeTiktokHistory(rows,now=new Date()){
 const today=dateFormat.format(now);
 const start=monthStart(today,0),previous=monthStart(today,-1);
 const snapshots=new Map(rows.map(row=>[row.day,JSON.parse(row.counters)]));
 const daily=[];
 for(let day=previous;day<=today;day=calendarDay(day,1)){
  const before=snapshots.get(calendarDay(day,-1)),current=snapshots.get(day);
  daily.push(before&&current?dailyChange(before,current,day):{day});
 }
 const month=(start,end)=>{
  const period=daily.filter(row=>row.day>=start&&row.day<=end);
  const result={start,end,days:period.length};
  for(const metric of metrics){
   const values=period.map(row=>row[metric]).filter(Number.isFinite);
   result[metric]={days:values.length,total:values.length?values.reduce((sum,value)=>sum+value,0):null};
  }
  return result;
 };
 const elapsed=Number(today.slice(-2));
 const priorEnd=calendarDay(previous,Math.min(elapsed,Number(calendarDay(start,-1).slice(-2)))-1);
 const comparableEnd=calendarDay(start,Number(priorEnd.slice(-2))-1);
 return {today,firstSnapshot:rows[0]?.day??null,lastSnapshot:rows.at(-1)?.day??null,daily,current:month(start,comparableEnd),prior:month(previous,priorEnd)};
}

export async function getTiktokHistory(env,id){
 const first=calendarDay(monthStart(dateFormat.format(new Date()),-1),-1);
 const {results}=await env.DB.prepare('SELECT day,counters FROM tiktok_snapshots WHERE workspace_id=? AND day>=? ORDER BY day').bind(id,first).all();
 return summarizeTiktokHistory(results);
}
