// Hostinger imports entry files through its runner; start unconditionally.
import {start} from './server.mjs';
start().catch(()=>{console.error('Portal startup failed. Check private host configuration.');process.exitCode=1;});
