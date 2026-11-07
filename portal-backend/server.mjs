import express from 'express';
import mysql from 'mysql2/promise';
import {readFile,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {Readable} from 'node:stream';
import {pathToFileURL} from 'node:url';
import worker from './worker.mjs';
import {syncDueDrive} from './drive-reports.mjs';
import {MySQLDatabase} from './mysql.mjs';
const publicRoot=fileURLToPath(new URL('./public/',import.meta.url));
const contentTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.svg':'image/svg+xml'};
export function staticAssets(root=publicRoot){return {async fetch(request){
 try{let pathname=decodeURIComponent(new URL(request.url).pathname);if(pathname.endsWith('/'))pathname+='index.html';const file=resolve(root,'.'+pathname);
 const contentType=/^\/tiktok[a-zA-Z0-9]+\.txt$/.test(pathname)?'text/plain; charset=utf-8':contentTypes[extname(file)];
 if(!file.startsWith(resolve(root)+sep)||!contentType||!(await stat(file)).isFile())return new Response('Not found',{status:404});
 return new Response(request.method==='HEAD'?null:await readFile(file),{headers:{'Content-Type':contentType}});
 }catch{return new Response('Not found',{status:404});}
}};}
export function createApp(env){
 const app=express();app.disable('x-powered-by');
 app.use(async (req,res)=>{
  try{
   // The configured external origin is authoritative. Never trust user-supplied forwarding headers.
   const origin=env.PORTAL_ORIGIN||'https://setup.invalid';
   const headers=new Headers();for(const [name,value]of Object.entries(req.headers))if(value!==undefined&&name!=='host'&&!name.startsWith('x-forwarded')&&name!=='cf-connecting-ip')headers.set(name,Array.isArray(value)?value.join(','):value);
   // Shared IP bucket avoids trusting proxy headers until Hostinger's trusted proxy list is configured.
   headers.set('CF-Connecting-IP','hostinger-shared');
   const options={method:req.method,headers};if(!['GET','HEAD'].includes(req.method)){options.body=Readable.toWeb(req);options.duplex='half';}
   const response=await worker.fetch(new Request(new URL(req.originalUrl,origin),options),env);
   res.status(response.status);response.headers.forEach((value,name)=>{if(name!=='set-cookie')res.setHeader(name,value);});
   const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
   if(response.body&&req.method!=='HEAD')Readable.fromWeb(response.body).pipe(res);else res.end();
  }catch{res.status(500).set('Cache-Control','no-store').json({error:'request_failed'});}
 });return app;
}
export async function start(){
 const env={PORTAL_ORIGIN:process.env.PORTAL_ORIGIN,GOOGLE_CLIENT_ID:process.env.GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET:process.env.GOOGLE_CLIENT_SECRET,TOKEN_ENCRYPTION_KEY:process.env.TOKEN_ENCRYPTION_KEY,ASSETS:staticAssets()};
 env.META_VNW_PAGE_TOKEN=process.env.META_VNW_PAGE_TOKEN;
 env.META_GRAPH_VERSION=process.env.META_GRAPH_VERSION;
 env.TIKTOK_CLIENT_KEY=process.env.TIKTOK_CLIENT_KEY;
 env.TIKTOK_CLIENT_SECRET=process.env.TIKTOK_CLIENT_SECRET;
 env.YOUTUBE_GOOGLE_CLIENT_ID=process.env.YOUTUBE_GOOGLE_CLIENT_ID;
 env.YOUTUBE_GOOGLE_CLIENT_SECRET=process.env.YOUTUBE_GOOGLE_CLIENT_SECRET;
 if(env.PORTAL_ORIGIN){const origin=new URL(env.PORTAL_ORIGIN);if(origin.protocol!=='https:'||origin.origin!==env.PORTAL_ORIGIN)throw new Error('PORTAL_ORIGIN must be an HTTPS origin without a trailing slash.');}
 if(process.env.DB_NAME&&process.env.DB_USER&&process.env.DB_PASSWORD){
  const pool=mysql.createPool({host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,connectionLimit:5,waitForConnections:true,queueLimit:20,multipleStatements:false,charset:'utf8mb4',supportBigNumbers:true});
  const database=new MySQLDatabase(pool);
  if(process.env.AUTO_MIGRATE==='true'){
   import('./migrate-mysql.mjs').then(()=>{env.DB=database;}).catch(()=>console.error('Portal database setup failed. Check private database configuration.'));
  }else env.DB=database;
 }
 const port=Number(process.env.PORT||3000),server=createApp(env).listen(port,'0.0.0.0',()=>console.log('VNW client portal server listening.'));
 // Hostinger can suspend idle processes; opportunistic cleanup also runs on normal requests below.
 const syncTimer=setInterval(()=>syncDueDrive(env).catch(()=>{}),60000);syncTimer.unref();server.on('close',()=>clearInterval(syncTimer));
 let lastClean=0;server.on('request',()=>{if(env.DB&&Date.now()-lastClean>3600000){lastClean=Date.now();worker.scheduled(null,env).catch(()=>{});}});
 return {server,env};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)start().catch(()=>{console.error('Portal startup failed. Check private host configuration.');process.exitCode=1;});
