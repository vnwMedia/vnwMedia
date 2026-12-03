import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {reportingEmail} from './reporting-account.mjs';
import {verifyPortalBuild} from './verify-build.mjs';
import {pathToFileURL} from 'node:url';

// Start from the deployed release so unrelated, newer report layouts survive.
const [baseline,output]=process.argv.slice(2).map(path=>resolve(path));
assert(baseline&&output&&baseline!==output,'Choose separate baseline and output directories');
assert(!existsSync(output),'The output directory must be new');
cpSync(baseline,output,{recursive:true});
for(const name of ['worker.mjs','reporting-account.mjs'])
 cpSync(new URL('./'+name,import.meta.url),join(output,name));
const entry=join(output,'public/client-login/index.html');
const html=readFileSync(entry,'utf8');
const current=html.match(/src="(client-portal-business-\d+\.js)"/)?.[1];
assert(current,'The deployed portal bundle was not found');
let bundle=readFileSync(join(output,'public',current),'utf8');
for(const old of ['Agency account: vnwinecoor@vnwmedia.com','Connect vnwinecoor@vnwmedia.com.','Sign in to Google as vnwinecoor@vnwmedia.com.','Use vnwinecoor@vnwmedia.com for reporting connections.']){
 assert(bundle.includes(old),'Expected account guidance was not found: '+old);
 bundle=bundle.replaceAll(old,old.replace('vnwinecoor@vnwmedia.com',reportingEmail));
}
bundle=bundle.replaceAll('Choose the Google account that owns the VNW Media YouTube channel.',`Sign in to Google as ${reportingEmail} with access to this YouTube channel.`)
 .replaceAll('Google authorized a different account.',`Sign in to Google as ${reportingEmail}.`);
assert(bundle.includes('const errors={'),'The portal error messages were not found');
bundle=bundle.replace('const errors={',"const errors={time_limited_google_access:'Google granted temporary reporting access. Use a Production app and ongoing access before reconnecting. Your saved connection was not replaced.',");
const next='client-portal-business-163.js';
writeFileSync(join(output,'public',next),bundle);
writeFileSync(entry,html.replace(current,next));
verifyPortalBuild(pathToFileURL(join(output,'public')+'/'));
writeFileSync(join(output,'.portal-release-id'),crypto.randomUUID()+'\n');
console.log('Prepared account-only portal release 163 from '+current+'; existing styles and client mappings retained.');
