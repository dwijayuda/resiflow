import {useEffect,useRef,useState,type ChangeEvent} from 'react';
import {WorkspaceStore,type RecordMeta} from './store';
import {assert,decodeBundle,validateBundle,MAX_ARCHIVE,MAX_ENTRY,type Bundle} from './format';
import {appendPdf,checkPdf,migrateJSON,migrateCurrentV2,prepareWorkspaceParser,reReviewSources} from './migration';
import {canPick,filename,offerDownload,pickSave,saveDirect,type SaveHandle} from './files';
import {newBatch,transition,type Command} from '../domain/reference';
import {digest} from './format';
import DocumentReview from '../document/DocumentReview';
import ScanPanel from '../scan/ScanPanel';
import {reconcile} from '../scan/reconcile';
import PrintPanel from '../print/PrintPanel';
import {prepareThermalDraft,type ThermalDraft} from '../print/thermal-draft';
import {sourcePlan} from '../print/source-plan';
export default function WorkspacePanel(){
 const [profile,setProfile]=useState('local'),[profileDraft,setProfileDraft]=useState('local'),[name,setName]=useState('Workspace baru'),[rows,setRows]=useState<RecordMeta[]>([]),[selected,setSelected]=useState(''),[batch,setBatch]=useState(''),[message,setMessage]=useState('Memuat workspace lokal…'),[busy,setBusy]=useState(true);
 const [store,setStore]=useState<WorkspaceStore|null>(null);const [storageNote,setStorageNote]=useState('');const [parser,setParser]=useState<'loading'|'ready'|'unavailable'>('loading');const guard=useRef(false),file=useRef<{id:string;profile:string;handle:SaveHandle;hash:string}|null>(null),open=useRef<HTMLInputElement>(null),legacy=useRef<HTMLInputElement>(null),pdf=useRef<HTMLInputElement>(null);
 const [scanLocked,setScanLocked]=useState(false),[draftDirty,setDraftDirty]=useState(false);const scanSession=useRef<{id:string;batch:string;revision:number}|null>(null);
 const active=rows.find(r=>r.id===selected),ws=active?.workspace;
 useEffect(()=>{let cancelled=false;void prepareWorkspaceParser().then(()=>{if(!cancelled)setParser('ready');}).catch(()=>{if(!cancelled)setParser('unavailable');});return()=>{cancelled=true;};},[]);
 useEffect(()=>{let cancelled=false,db:WorkspaceStore|undefined;setBusy(true);setRows([]);setSelected('');setBatch('');file.current=null;setStore(null);setStorageNote('');
  void WorkspaceStore.open(profile).then(async s=>{db=s;const list=await s.list();if(cancelled){s.close();return;}setStore(s);setRows(list);setMessage('Workspace lokal siap.');}).catch(e=>{if(!cancelled)setMessage(String(e.message??e));}).finally(()=>{if(!cancelled)setBusy(false);});
  return()=>{cancelled=true;db?.close();};
 },[profile]);
 useEffect(()=>{setBatch(ws?.snapshot.batches[0]?.id??'');},[selected,profile]);
 const refresh=async(s:WorkspaceStore,id=selected)=>{const list=await s.list();setRows(list);setSelected(list.some(r=>r.id===id)?id:'');};
 async function action(fn:(s:WorkspaceStore)=>Promise<void>){
  if(!store||busy||guard.current||scanSession.current)return false;guard.current=true;setBusy(true);
  try{await fn(store);return true;}catch(e){setMessage('Gagal: '+(e instanceof Error?e.message:String(e)));return false;}finally{guard.current=false;setBusy(false);}
 }
 const select=(id:string)=>{file.current=null;setSelected(id);};
 const requireActive=()=>{assert(active,'Pilih workspace');return active;};
 async function mutate(s:WorkspaceStore,fn:(b:Bundle)=>Promise<void>|void){const a=requireActive(),{bundle}=await s.inspect(a.id);assert(bundle.workspace.snapshot.revision===a.workspace.snapshot.revision,'Workspace berubah di tab lain. Muat ulang daftar.');assert(!a.quarantined,'Riwayat impor hanya untuk pemeriksaan');await fn(bundle);bundle.workspace.snapshot.revision++;await s.write(a.id,a.workspace.snapshot.revision,bundle);await refresh(s,a.id);setMessage('Perubahan tersimpan di browser. Simpan file cadangan secara terpisah.');}
 async function restore(s:WorkspaceStore,b:Bundle){const meta=await s.restoreCopy(b);file.current=null;await refresh(s,meta.id);setMessage(meta.quarantined?'Salinan dipulihkan. Riwayat operasional impor hanya untuk pemeriksaan.':'Salinan dipulihkan. Data asli tidak ditimpa; label lama perlu diperiksa ulang.');}
 function input(e:ChangeEvent<HTMLInputElement>,fn:(s:WorkspaceStore,f:File)=>Promise<void>){const f=e.target.files?.[0];e.target.value='';if(f)void action(s=>fn(s,f));}
 async function scanCommit(codes:string[]){
  const session=scanSession.current;assert(session&&store,'Sesi scan tidak tersedia');
  const {meta,bundle}=await store.inspect(session.id);assert(!meta.quarantined&&bundle.workspace.snapshot.revision===session.revision,'Workspace berubah; hentikan scan');
  const current=bundle.workspace.snapshot.batches.find(x=>x.id===session.batch);assert(current,'Batch tidak tersedia');
  const out=reconcile(current,codes);
  if(out.next.rev!==current.rev){bundle.workspace.snapshot.batches=bundle.workspace.snapshot.batches.map(x=>x.id===current.id?out.next:x);bundle.workspace.snapshot.revision++;const receipt=await store.write(session.id,session.revision,bundle);assert(receipt.revision===bundle.workspace.snapshot.revision,'Receipt mismatch');session.revision=receipt.revision;await refresh(store,session.id);}
  return {results:out.results,revision:session.revision};
 }
 async function scanCommand(c:Command){const ok=await action(async s=>{await mutate(s,b=>{const current=b.workspace.snapshot.batches.find(x=>x.id===batch);assert(current,'Batch tidak tersedia');const next=transition(current,{batch:current.id,expectedRev:current.rev,command:c}).next;b.workspace.snapshot.batches=b.workspace.snapshot.batches.map(x=>x.id===batch?next:x);});});assert(ok,'Tidak tersimpan');}
 async function printPreview(id:string){let draft:ThermalDraft|undefined;const ok=await action(async s=>{const a=requireActive(),{meta,bundle}=await s.inspect(a.id);assert(!meta.quarantined&&bundle.workspace.snapshot.revision===a.workspace.snapshot.revision,'Workspace berubah; muat ulang');const current=bundle.workspace.snapshot.batches.find(x=>x.id===batch);assert(current,'Batch tidak tersedia');draft=await prepareThermalDraft(bundle,current,id);const after=await s.inspect(a.id);assert(after.bundle.workspace.snapshot.revision===a.workspace.snapshot.revision,'Workspace berubah saat pemeriksaan');});assert(ok&&draft,'Pemeriksaan draf gagal. Lihat pesan workspace.');return draft;}
 async function releasePrint(draft:ThermalDraft){const ok=await action(async s=>{await mutate(s,async b=>{const current=b.workspace.snapshot.batches.find(x=>x.id===batch);assert(current&&current.id===draft.batchId&&current.rev===draft.batchRevision&&b.workspace.snapshot.revision===draft.workspaceRevision,'Draf sudah kedaluwarsa');const plan=sourcePlan(current,draft.jobId);assert(JSON.stringify(plan)===JSON.stringify(draft.reviews.map(x=>x.source))&&await digest(draft.bytes)===draft.hash,'Draf berubah');const next=transition(current,{batch:current.id,expectedRev:current.rev,command:{kind:'generate',id:draft.jobId,hash:draft.hash,outputs:draft.outputs}}).next;b.workspace.snapshot.batches=b.workspace.snapshot.batches.map(x=>x.id===batch?next:x);if(!b.blobs.some(x=>x.sha256===draft.hash))b.blobs.push({sha256:draft.hash,bytes:new Uint8Array(draft.bytes)});});});assert(ok,'Artefak tidak tersimpan');}
 async function printCommand(c:Command){assert(c.kind==='plan'||c.kind==='cancel'||c.kind==='interrupt'||c.kind==='confirm'||c.kind==='undo-confirm','Perintah cetak tidak valid');if(c.kind!=='confirm')return scanCommand(c);const ok=await action(async s=>{await mutate(s,async b=>{const current=b.workspace.snapshot.batches.find(x=>x.id===batch),job=current?.jobs.find(j=>j.id===c.id);assert(current&&job?.phase==='generated'&&job.artifact,'Artefak tidak tersedia');assert(current.events.some(e=>e.command.kind==='offer'&&e.command.id===c.id),'Unduhan belum ditawarkan');await validateBundle(b);const next=transition(current,{batch:current.id,expectedRev:current.rev,command:c}).next;b.workspace.snapshot.batches=b.workspace.snapshot.batches.map(x=>x.id===batch?next:x);});});assert(ok,'Konfirmasi tidak tersimpan');}
 async function downloadPrint(id:string){const ok=await action(async s=>{const a=requireActive();let offered:Uint8Array|undefined,hash:string|undefined;
  // Persist the single app offer before any browser download side effect.
  await mutate(s,async b=>{const current=b.workspace.snapshot.batches.find(x=>x.id===batch),job=current?.jobs.find(j=>j.id===id);assert(current&&job?.phase==='generated'&&job.artifact,'Artefak aktif tidak tersedia');await validateBundle(b);
   const blob=b.blobs.find(x=>x.sha256===job.artifact!.hash);assert(blob,'Artefak hilang');await checkPdf(blob.bytes,job.artifact.outputs.length);
   const next=transition(current,{batch:current.id,expectedRev:current.rev,command:{kind:'offer',id}}).next;
   b.workspace.snapshot.batches=b.workspace.snapshot.batches.map(x=>x.id===batch?next:x);offered=new Uint8Array(blob.bytes);hash=job.artifact.hash;
  });
  const after=await s.inspect(a.id);assert(after.bundle.workspace.snapshot.revision===a.workspace.snapshot.revision+1&&offered&&hash,'Workspace berubah; periksa ulang fisik');
  const url=URL.createObjectURL(new Blob([new Uint8Array(offered)],{type:'application/pdf'})),link=document.createElement('a');link.href=url;link.download='resiflow-thermal-'+hash.slice(0,12)+'.pdf';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 });assert(ok,'Unduhan tidak ditawarkan; periksa status sebelum mengulangi');}
 const disabled=busy||!store||scanLocked,editDisabled=disabled||!active||active.quarantined;
 return <section className="r2-workspace" aria-label="Workspace file lokal">
 <details><summary><strong>Workspace lokal (.resiflow)</strong> — penyimpanan dan pemulihan</summary>
 <p id="r2-parser" role="status">{parser==='ready'?'Pemroses PDF lokal siap':parser==='loading'?'Memuat pemroses PDF lokal…':'Pemroses PDF belum tersedia; sambungkan internet untuk impor. Ekspor data tetap tersedia.'}</p>
 <p>Workspace baru menyimpan PDF sumber dan metadata secara lokal. Pemeriksaan resi tahap lama di bawah tetap terpisah; hasil impor belum dianggap terverifikasi. Tidak ada unggahan.</p>
 <div className="row"><label>Profil lokal <input id="r2-profile" value={profileDraft} maxLength={100} onChange={e=>setProfileDraft(e.target.value)} disabled={disabled}/></label><button id="r2-switch" disabled={disabled} onClick={()=>{if(!/^[a-zA-Z0-9_-]{1,100}$/.test(profileDraft)){setMessage('Profil hanya huruf, angka, - atau _.');return;}setProfile(profileDraft);}}>Ganti profil</button><span id="r2-current-profile">{profile}</span></div>
 <p className="hint">Pemisahan profil mencegah kesalahan pemilihan, bukan perlindungan akun atau enkripsi. Panel operasi lama menggunakan database terpisah dan tidak mengikuti profil ini.</p>
 <div className="row"><button id="r2-persist" disabled={disabled} onClick={()=>void action(async()=>{assert(navigator.storage?.persist,'Penyimpanan persisten tidak didukung');const ok=await navigator.storage.persist();setStorageNote(ok?'Permintaan persistensi diberikan; tetap simpan file cadangan.':'Persistensi tidak diberikan; tetap simpan file cadangan.');})}>Minta penyimpanan persisten</button><span id="r2-storage-note">{storageNote}</span></div>
 <div className="row"><label>Nama workspace <input id="r2-name" value={name} onChange={e=>setName(e.target.value)} maxLength={150} disabled={disabled}/></label><button id="r2-create" disabled={disabled} onClick={()=>void action(async s=>{const a=await s.create(name.trim());file.current=null;await refresh(s,a.id);setMessage('Workspace baru tersimpan di browser.');})}>Baru</button>
 <button id="r2-refresh" disabled={disabled} onClick={()=>void action(async s=>{await refresh(s);setMessage('Daftar dimuat ulang.');})}>Muat ulang daftar</button></div>
 <div className="row"><label>Workspace <select id="r2-select" value={selected} onChange={e=>select(e.target.value)} disabled={disabled}><option value="">Pilih workspace</option>{rows.map(r=><option key={r.id} value={r.id}>{r.workspace.name}{r.quarantined?' (periksa saja)':''}</option>)}</select></label>
 <button id="r2-open" disabled={disabled} onClick={()=>open.current?.click()}>Buka file salinan</button>
 <input hidden disabled={disabled} id="r2-open-input" ref={open} type="file" accept=".resiflow" onChange={e=>input(e,async(s,f)=>{assert(f.size<=MAX_ARCHIVE,'File terlalu besar');await restore(s,await decodeBundle(new Uint8Array(await f.arrayBuffer()),checkPdf));})}/>
 <button id="r2-migrate" disabled={disabled} onClick={()=>legacy.current?.click()}>Pulihkan JSON lama</button>
 <input hidden disabled={disabled} id="r2-legacy-input" ref={legacy} type="file" accept=".json" onChange={e=>input(e,async(s,f)=>{assert(f.size<=MAX_ARCHIVE,'File terlalu besar');await restore(s,await migrateJSON(await f.text()));})}/>
 <button id="r2-migrate-db" disabled={disabled} onClick={()=>void action(async s=>{await restore(s,await migrateCurrentV2());})}>Salin database lama</button></div>
 {active&&ws&&<>
 <div id="r2-status" role="status">Revisi {ws.snapshot.revision} · {active.checkpoint?.revision===ws.snapshot.revision?'Revisi terakhir ditulis ke file':'Belum ada checkpoint file untuk revisi ini'}{active.quarantined?' · Riwayat impor belum dipercaya':''}</div>
 <p id="r2-count">{ws.snapshot.batches.length} batch · {ws.sources.length} PDF sumber · {ws.snapshot.batches.reduce((n,b)=>n+b.documents.reduce((k,d)=>k+d.pageCount,0),0)} halaman</p>
 <div className="row"><button id="r2-add-batch" disabled={editDisabled} onClick={()=>void action(async s=>{const id=crypto.randomUUID();await mutate(s,b=>{b.workspace.snapshot.batches.push(newBatch(id));});setBatch(id);})}>Batch baru</button>
 <label>Batch <select id="r2-batch" value={batch} onChange={e=>setBatch(e.target.value)} disabled={editDisabled}><option value="">Pilih batch</option>{ws.snapshot.batches.map((b,i)=><option value={b.id} key={b.id}>Batch {i+1}</option>)}</select></label>
 <button id="r2-add-pdf" disabled={editDisabled||!batch} onClick={()=>pdf.current?.click()}>Tambah PDF sumber</button><input hidden disabled={editDisabled||!batch} id="r2-pdf-input" ref={pdf} type="file" accept="application/pdf,.pdf" onChange={e=>input(e,async(s,f)=>{assert(f.size<=MAX_ENTRY,'PDF terlalu besar');const a=requireActive(),{bundle}=await s.inspect(a.id);assert(!a.quarantined&&bundle.workspace.snapshot.revision===a.workspace.snapshot.revision,'Workspace berubah; muat ulang.');const added=await appendPdf(bundle,batch,f.name,new Uint8Array(await f.arrayBuffer()));if(!added){setMessage('PDF duplikat dilewati.');return;}bundle.workspace.snapshot.revision++;await s.write(a.id,a.workspace.snapshot.revision,bundle);await refresh(s,a.id);setMessage('PDF tersimpan; seluruh halaman belum diklasifikasi.');})}/></div>
 {!active.quarantined&&store&&ws.snapshot.batches.find(b=>b.id===batch)&&<DocumentReview onDraftDirty={setDraftDirty} key={active.id+':'+batch} batch={ws.snapshot.batches.find(b=>b.id===batch)!} disabled={disabled} load={async hash=>{const {bundle}=await store.inspect(active.id);assert(bundle.workspace.snapshot.revision===active.workspace.snapshot.revision,'Workspace berubah; muat ulang.');const blob=bundle.blobs.find(b=>b.sha256===hash);assert(blob&&await digest(blob.bytes)===hash,'PDF sumber hilang atau rusak');return blob.bytes;}} commit={async c=>{const ok=await action(async s=>{await mutate(s,b=>{const current=b.workspace.snapshot.batches.find(x=>x.id===batch);assert(current,'Batch tidak tersedia');const next=transition(current,{batch:current.id,expectedRev:current.rev,command:c}).next;b.workspace.snapshot.batches=b.workspace.snapshot.batches.map(x=>x.id===batch?next:x);});});assert(ok,'Klasifikasi tidak tersimpan. Muat ulang jika revisi berubah.');}}/>}
 {!active.quarantined&&store&&ws.snapshot.batches.find(b=>b.id===batch)&&<ScanPanel key={profile+':'+active.id+':'+batch} scope={profile+':'+active.id+':'+batch} revision={ws.snapshot.revision} batch={ws.snapshot.batches.find(b=>b.id===batch)!} disabled={busy||!store||draftDirty} begin={()=>{assert(!draftDirty&&!scanSession.current&&!guard.current&&!busy,'Sesi lain aktif');scanSession.current={id:active.id,batch,revision:ws.snapshot.revision};setScanLocked(true);return ws.snapshot.revision;}} end={()=>{scanSession.current=null;setScanLocked(false);}} commit={scanCommit} command={scanCommand}/>}
 {!active.quarantined&&store&&ws.snapshot.batches.find(b=>b.id===batch)&&<PrintPanel key={active.id+':'+batch} batch={ws.snapshot.batches.find(b=>b.id===batch)!} disabled={disabled||draftDirty} command={printCommand} prepare={printPreview} release={releasePrint} download={downloadPrint}/>}
 <ul>{ws.sources.map(s=><li key={s.hash}>{s.name} · {s.hash.slice(0,12)}</li>)}</ul>
 {active.quarantined&&<><details><summary>Riwayat operasional (hanya pemeriksaan)</summary><pre className="r2-claims">{JSON.stringify(ws.snapshot.batches,null,2)}</pre></details><p>Buat salinan PDF sumber untuk pemeriksaan ulang. Riwayat, hasil cetak dan status lama tetap berada pada salinan asli; tidak dipromosikan menjadi bukti baru.</p><button id="r3-rereview" disabled={disabled} onClick={()=>void action(async s=>{const a=requireActive(),{bundle}=await s.inspect(a.id);assert(bundle.workspace.snapshot.revision===a.workspace.snapshot.revision,'Workspace berubah; muat ulang.');await restore(s,await reReviewSources(bundle));})}>Buat salinan untuk periksa ulang</button></>}
 {ws.legacy&&<details><summary>Riwayat versi lama (belum dipercaya)</summary><pre className="r2-claims">{ws.legacy.claims}</pre></details>}
 <div className="row">
 <button id="r2-download" disabled={disabled} onClick={()=>void action(async s=>{const a=requireActive(),{bundle}=await s.inspect(a.id);const receipt=await offerDownload(bundle);setMessage('Unduhan revisi '+receipt.revision+' ditawarkan. Periksa file di perangkat; belum ada konfirmasi simpan.');})}>Unduh .resiflow</button>
 <button id="r2-save-as" disabled={disabled||!canPick()} onClick={()=>void action(async s=>{const a=requireActive(),handle=await pickSave(filename(a.workspace.name));const result=await saveDirect(s,a.id,handle,null,n=>confirm('Timpa file '+n+'?'));file.current={id:a.id,profile,handle,hash:result.hash};await refresh(s);setMessage('File ditulis dan checksum dibaca ulang.');})}>Simpan sebagai</button>
 <button id="r2-save" disabled={disabled||file.current?.id!==active.id||file.current?.profile!==profile} onClick={()=>void action(async s=>{const a=requireActive(),h=file.current;assert(h&&h.id===a.id&&h.profile===profile,'Pilih file lagi');const result=await saveDirect(s,a.id,h.handle,h.hash,()=>false);h.hash=result.hash;await refresh(s);setMessage('Checkpoint file tersimpan dan diverifikasi.');})}>Simpan</button>
 </div>
 <p className="hint">Jika pemilih file tidak tersedia atau izin ditolak, gunakan Unduh. File checkpoint bukan bukti bahwa file tidak dipindahkan atau diubah setelahnya.</p>
 </>}
 <p id="r2-message" role="status" aria-live="polite">{message}</p>
 </details>
 </section>;
}
