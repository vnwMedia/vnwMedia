import test from 'node:test';
import assert from 'node:assert/strict';
import {adsMonthDates,getAdsCalls} from '../google-ads.mjs';
test('calendar months respect account time zone and cap the current month yesterday',()=>{
 assert.deepEqual(adsMonthDates('2026-10','America/New_York',new Date('2026-11-06T12:00:00Z')),{startDate:'2026-10-01',endDate:'2026-10-31'});
 assert.deepEqual(adsMonthDates('2026-11','America/New_York',new Date('2026-11-06T12:00:00Z')),{startDate:'2026-11-01',endDate:'2026-11-05'});
 assert.throws(()=>adsMonthDates("2026-10' OR 1=1",'UTC'));assert.throws(()=>adsMonthDates('2027-01','UTC',new Date('2026-11-06')));
});
test('call query uses assigned account and exact month boundaries without fabricating phone numbers',async()=>{
 let query;const calls=await getAdsCalls(async(id,q)=>{assert.equal(id,'3636253565');query=q;return [{campaign:{name:'Harlem campaign'},callView:{resourceName:'customers/3636253565/callViews/1',startCallDateTime:'2026-10-02 14:00:00',callDurationSeconds:'10',callerCountryCode:'1',callStatus:'RECEIVED'}}];},'3636253565',{startDate:'2026-10-01',endDate:'2026-10-31'});
 assert.match(query,/FROM call_view/);assert.match(query,/campaign.name/);assert.equal(calls[0].campaign,'Harlem campaign');assert.match(query,/>= '2026-10-01 00:00:00'/);assert.match(query,/< '2026-11-01 00:00:00'/);assert(!query.includes('caller_phone_number'));assert.equal(calls[0].durationSeconds,10);assert.equal(calls[0].areaCode,null);assert(!('phoneNumber' in calls[0]));
});
