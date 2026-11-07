async function driveConnections(seq){
 if(!state.user?.isAdmin)return;
 const base='/api/workspaces/'+state.workspace.id;
 const row=await api(base+'/drive-connection');if(seq!==state.sequence)return;
 const card=document.createElement('article');card.className='card';
 card.innerHTML='<h2>Automatic SEO reports · Google Drive</h2><p>Connect vnwinecoor@vnwmedia.com. The portal checks daily for new monthly Excel SEO reports and imports the exact keyword positions into this workspace.</p><p>Invoices are excluded. Only the current month and preceding 11 months appear in the dashboard.</p><p><strong>'+esc(row.status==='not_connected'?'Not connected':row.status==='reauthorize'?'Reconnect Google Drive':'Google Drive authorized')+'</strong></p>'+
 (row.last_check?'<p>Last checked: '+esc(new Date(row.last_check*1000).toLocaleString())+' · '+Number(row.last_imported||0)+' reports imported.</p>':'')+
 (row.last_error?'<p role="alert">Import needs attention: '+esc(row.last_error)+'. Existing reports remain available.</p>':'')+
 '<button class="pill pill-blue" data-drive-connect>Connect Google Drive</button>'+
 (row.status!=='not_connected'?'<form class="portal-form" data-drive-source><label>Reports parent folder ID<input name="folder" required value="'+esc(row.folder_id||'')+'"></label><label>Exact client name at start of report filename<input name="prefix" required value="'+esc(row.client_prefix||'')+'"></label><p>Use the parent containing SEO year folders so new years are discovered automatically. Files must be named Client name, Month YYYY SEO Report.xlsx.</p><button class="pill pill-blue">Save report source</button></form><button class="pill pill-outline" data-drive-sync>Check for new reports now</button>':'')+'<p role="status" data-drive-status></p>';
 $('#report').append(card);
 const message=card.querySelector('[data-drive-status]');
 card.querySelector('[data-drive-connect]').onclick=async()=>{try{const result=await api(base+'/drive-authorize','POST',{});location.assign(result.url);}catch(e){message.textContent=e.message;}};
 card.querySelector('form')?.addEventListener('submit',async event=>{event.preventDefault();try{await api(base+'/drive-source','POST',{folderId:event.target.elements.folder.value.trim(),clientPrefix:event.target.elements.prefix.value.trim()});message.textContent='Report source saved. Automatic daily checks are enabled.';}catch(e){message.textContent=e.message;}});
 card.querySelector('[data-drive-sync]')?.addEventListener('click',async event=>{event.target.disabled=true;message.textContent='Checking Drive for monthly reports…';try{const result=await api(base+'/drive-sync','POST',{});message.textContent=result.busy?'A check is already running, or the source is not ready.':result.imported+' new or updated monthly reports imported.';}catch(e){message.textContent=e.message;}finally{event.target.disabled=false;}});
}
