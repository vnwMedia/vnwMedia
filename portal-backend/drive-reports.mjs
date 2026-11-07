import readXlsxFile from 'read-excel-file/node';
import {decrypt,fail,now} from './security.mjs';
import {googleFetch,tokenRequest} from './google.mjs';
import {parseRankings} from './keyword-rankings.mjs';
export const DRIVE_SCOPE='https://www.googleapis.com/auth/drive.readonly';
const FOLDER='application/vnd.google-apps.folder',XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export function reportMatches(name,client){
 const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
 const n=normalize(name),c=normalize(client);
 const remainder=name.slice(client.length).trim();
 return !/invoice/i.test(name)&&/seo[ _-]*report/i.test(name)&&n.startsWith(c)&&/^[, _-]*(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\s+SEO[ _-]*Report\.xlsx$/i.test(remainder);
}
function reportDate(value){
 if(value instanceof Date)return value.toISOString().slice(0,10);
 const s=String(value||'').trim();let m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
 if(m)return m.slice(1).join('-');
 m=s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
 return m?m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'):null;
}
export function snapshotFromSheets(sheets,currentMonth){
 const candidates=[];
 for(const sheet of sheets){const rows=sheet.data;
  for(let i=0;i<Math.min(rows.length,30);i++){
   const keywordCol=rows[i].findIndex(v=>/^keywords?(?: ranking)?$/i.test(String(v||'').trim()));
   if(keywordCol<0)continue;
   const dates=rows[i].map((v,col)=>({date:reportDate(v),col})).filter(x=>x.date&&x.date.slice(0,7)<=currentMonth).sort((a,b)=>b.date.localeCompare(a.date));
   if(!dates.length)continue;
   const {date,col}=dates[0],data=[];
   const numbered=keywordCol>0&&/^no\.?$/i.test(String(rows[i][keywordCol-1]??'').trim());
   for(const row of rows.slice(i+1)){
    const keyword=String(row[keywordCol]??'').trim();if(!keyword)continue;
    // Modern reports number their rows. Older Keywords Ranking sheets leave the first column empty.
    if(numbered&&!/^\d+$/.test(String(row[keywordCol-1]??'').trim()))continue;
    const position=row[col]??'';
    data.push([date.slice(0,7),date,keyword,/^(?:N\/A|NA|Not ranked|--|—)$/i.test(String(position).trim())?'':position]);
   }
   if(data.length<10)fail(400,'drive_report_format');
   const csv=['Month,Snapshot date,Keyword,Position',...data.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(','))].join('\n');
   candidates.push(parseRankings(csv)[0]);
  }
 }
 if(candidates.length!==1)fail(400,'drive_report_format');
 return candidates[0];
}
export function reportWindow(date=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit'}).formatToParts(date).map(x=>[x.type,x.value]));
 const current=parts.year+'-'+parts.month,d=new Date(current+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-11);
 return {current,cutoff:d.toISOString().slice(0,7)};
}
async function driveReader(env,row){
 const refresh=await decrypt(row.refresh_cipher,env.TOKEN_ENCRYPTION_KEY,row.workspace_id);
 const tokens=await tokenRequest(env,{grant_type:'refresh_token',refresh_token:refresh});
 return async(path)=>{
  const response=await googleFetch('https://www.googleapis.com/drive/v3/'+path,{headers:{Authorization:'Bearer '+tokens.access_token}});
  if(response.status===401)fail(409,'google_reauthorization_required');
  if(response.status===403||response.status===404)fail(409,'drive_access_denied');
  if(response.status===429)fail(429,'google_rate_limited');
  if(!response.ok)fail(502,'drive_unavailable');return response;
 };
}
export async function discoverReports(read,root,client){
 const queue=[{id:root,depth:0}],files=[];let folders=0,entries=0;
 const window=reportWindow();
 const recentFolder=name=>{const year=name.match(/(\d{4})$/)?.[1];return !year||(year>=window.cutoff.slice(0,4)&&year<=window.current.slice(0,4));};
 while(queue.length){const folder=queue.shift();if(++folders>100)fail(409,'drive_folder_too_large');let page;
  do{
   const params=new URLSearchParams({q:`trashed=false and '${folder.id}' in parents`,fields:'nextPageToken,files(id,name,mimeType,modifiedTime,size)',pageSize:'100',supportsAllDrives:'true',includeItemsFromAllDrives:'true'});if(page)params.set('pageToken',page);
   const result=await (await read('files?'+params)).json();
   for(const file of result.files||[]){if(++entries>10000)fail(409,'drive_folder_too_large');
    if(file.mimeType===FOLDER){if(folder.depth<3&&recentFolder(file.name)&&(/^(?:SEO (?:Invoices|Reports) \d{4}|Archive|January \d{4}|February \d{4}|March \d{4}|April \d{4}|May \d{4}|June \d{4}|July \d{4}|August \d{4}|September \d{4}|October \d{4}|November \d{4}|December \d{4})$/i.test(file.name)))queue.push({id:file.id,depth:folder.depth+1});}
    else if(file.mimeType===XLSX&&reportMatches(file.name,client))files.push(file);
   }page=result.nextPageToken;
  }while(page);
 }
 return files;
}
function reportCandidates(files,window){
  // Filename year/month bounds avoid downloading older archives. Actual month is validated inside each workbook.
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const candidates=files.filter(f=>{const m=f.name.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i);if(!m)return false;const key=m[2]+'-'+String(months.findIndex(x=>x.toLowerCase()===m[1].toLowerCase())+1).padStart(2,'0');f.reportMonth=key;return key>=window.cutoff&&key<=window.current;});
  const unique=new Set();for(const f of candidates){if(unique.has(f.reportMonth))fail(409,'drive_duplicate_reports');unique.add(f.reportMonth);}
 return candidates;
}
async function readSnapshot(read,file,currentMonth){
   if(Number(file.size)>5000000)fail(409,'drive_report_too_large');
   const response=await read('files/'+encodeURIComponent(file.id)+'?alt=media&supportsAllDrives=true');
   const chunks=[];let length=0;for await(const chunk of response.body){length+=chunk.length;if(length>5000000)fail(409,'drive_report_too_large');chunks.push(chunk);}
   const sheets=await readXlsxFile(Buffer.concat(chunks));
   const snapshot=snapshotFromSheets(sheets,currentMonth);
   if(snapshot.month!==file.reportMonth)fail(409,'drive_report_month_mismatch');
 return snapshot;
}
export async function verifyDriveSource(env,row){
 const read=await driveReader(env,row),window=reportWindow();
 const files=await discoverReports(read,row.folder_id,row.client_prefix);
 const latest=reportCandidates(files,window).sort((a,b)=>b.reportMonth.localeCompare(a.reportMonth))[0];
 if(!latest)fail(409,'drive_no_matching_reports');
 await readSnapshot(read,latest,window.current);
}
export async function syncDrive(env,id,{force=false}={}){
 const t=now(),lease=crypto.randomUUID();
 const claimed=await env.DB.prepare("UPDATE drive_connections SET lease_id=?,lease_until=? WHERE workspace_id=? AND status='connected' AND folder_id IS NOT NULL AND lease_until<? AND next_check<=?").bind(lease,t+900,id,t,force?t+86400:t).run();
 if(!claimed.meta.changes)return {busy:true};
 const row=await env.DB.prepare('SELECT * FROM drive_connections WHERE workspace_id=? AND lease_id=?').bind(id,lease).first();
 try{
  const read=await driveReader(env,row),files=await discoverReports(read,row.folder_id,row.client_prefix),window=reportWindow();
  const saved=await env.DB.prepare('SELECT file_id,modified_time FROM drive_report_files WHERE workspace_id=?').bind(id).all();
  const seen=new Map(saved.results.map(x=>[x.file_id,x.modified_time]));let imported=0;
  const candidates=reportCandidates(files,window);
  for(const file of candidates.sort((a,b)=>a.reportMonth.localeCompare(b.reportMonth))){
   if(seen.get(file.id)===file.modifiedTime)continue;
   const snapshot=await readSnapshot(read,file,window.current);
   snapshot.source={provider:'google-drive',fileId:file.id,name:file.name,modifiedTime:file.modifiedTime};
   // Lease and token are checked before each atomic import; reconnect/disconnect cannot redirect a running job.
   const active=await env.DB.prepare('SELECT lease_id FROM drive_connections WHERE workspace_id=? AND lease_id=? AND refresh_cipher=? AND lease_until>?').bind(id,lease,row.refresh_cipher,now()).first();if(!active)fail(409,'drive_sync_changed');
   await env.DB.batch([
    env.DB.prepare('INSERT INTO keyword_ranking_months(workspace_id,month,snapshot) VALUES(?,?,?) ON CONFLICT(workspace_id,month) DO UPDATE SET snapshot=excluded.snapshot').bind(id,snapshot.month,JSON.stringify(snapshot)),
    env.DB.prepare('DELETE FROM drive_report_files WHERE workspace_id=? AND file_id=?').bind(id,file.id),
    env.DB.prepare('INSERT INTO drive_report_files(workspace_id,file_id,modified_time) VALUES(?,?,?)').bind(id,file.id,file.modifiedTime)
   ]);imported++;
  }
  await env.DB.prepare('UPDATE drive_connections SET last_check=?,last_error=NULL,last_imported=?,next_check=?,lease_until=0 WHERE workspace_id=? AND lease_id=?').bind(now(),imported,t+86400,id,lease).run();return {imported};
 }catch(error){
  const code=error.code||'drive_report_format';
  await env.DB.prepare('UPDATE drive_connections SET last_check=?,last_error=?,next_check=?,lease_until=0,status=? WHERE workspace_id=? AND lease_id=?').bind(now(),code,t+3600,code==='google_reauthorization_required'?'reauthorize':'connected',id,lease).run();throw error;
 }
}
export async function syncDueDrive(env){
 if(!env.DB)return;
 const rows=await env.DB.prepare("SELECT workspace_id FROM drive_connections WHERE status='connected' AND folder_id IS NOT NULL AND next_check<=? AND lease_until<? LIMIT 10").bind(now(),now()).all();
 for(const row of rows.results)try{await syncDrive(env,row.workspace_id);}catch{/* Status is recorded privately; never log provider data. */}
}
