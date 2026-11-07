import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshotFromSheets,reportMatches,discoverReports,reportWindow} from '../drive-reports.mjs';
const sheet=(date='2026-11-01')=>[{name:'Ranking',data:[['Keyword Ranking Report'],['No.','Keyword',new Date('2026-10-01'),new Date(date)],...Array.from({length:10},(_,i)=>[i+1,'Exact Keyword '+i,30,i===0?'6 & 7':i===1?null:i])]}];
test('monthly workbook parser keeps exact positions and blank ranks',()=>{const result=snapshotFromSheets(sheet(),'2026-11');assert.equal(result.month,'2026-11');assert.deepEqual(result.rows.slice(0,2),[['Exact Keyword 0','6 & 7'],['Exact Keyword 1',null]]);});
test('unrecognized ranks and ambiguous ranking sheets fail visibly',()=>{const sheets=sheet();sheets[0].data[2][3]='>100';assert.throws(()=>snapshotFromSheets(sheets,'2026-11'));assert.throws(()=>snapshotFromSheets([...sheet(),...sheet()],'2026-11'));});
test('report matching excludes invoices, other clients, and non Excel files',()=>{assert(reportMatches('Harlem Life East Plan, November 2026 SEO Report.xlsx','Harlem Life East Plan'));for(const name of ['Harlem Life East Plan invoice.xlsx','Another Client November 2026 SEO Report.xlsx','Harlem Life East Plan November 2026 SEO Report.pdf'])assert(!reportMatches(name,'Harlem Life East Plan'));});
test('year windows roll across December and January',()=>{assert.deepEqual(reportWindow(new Date('2027-01-06T12:00:00Z')),{current:'2027-01',cutoff:'2026-02'});});
test('discovery follows only SEO year and monthly folders and filters invoice files',async()=>{
 const nodes={root:[{id:'seo',name:'SEO Invoices 2026',mimeType:'application/vnd.google-apps.folder'},{id:'ppc',name:'PPC Invoices 2026',mimeType:'application/vnd.google-apps.folder'}],seo:[{id:'jan',name:'November 2026',mimeType:'application/vnd.google-apps.folder'}],jan:[{id:'report',name:'Harlem Life East Plan, November 2026 SEO Report.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},{id:'invoice',name:'Invoice.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}]};
 const visited=[];const read=async path=>{const q=new URL('https://example.com/'+path).searchParams.get('q');const id=q.match(/'([^']+)' in parents/)[1];visited.push(id);return Response.json({files:nodes[id]});};
 assert.deepEqual((await discoverReports(read,'root','Harlem Life East Plan')).map(x=>x.id),['report']);assert.deepEqual(visited,['root','seo','jan']);
});

test('report N/A values represent no recorded rank',()=>{const sheets=sheet();sheets[0].data[2][3]='N/A';assert.equal(snapshotFromSheets(sheets,'2026-11').rows[0][1],null);});
