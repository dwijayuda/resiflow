import {test,expect} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {freshWorkspace,digest,encodeBundle,decodeBundle} from '../../src/workspace/format.ts';
import {newBatch,transition,regionRef,GRID} from '../../src/domain/reference.ts';
async function fixture(n=2){const d=await PDFDocument.create();for(let i=0;i<n;i++)d.addPage([283.46,425.2]);return Buffer.from(await d.save());}
const payload=(buffer,name='synthetic.pdf')=>({name,mimeType:name.endsWith('.json')?'application/json':name.endsWith('.resiflow')?'application/zip':'application/pdf',buffer});
async function boot(page){const requests=[];const origin=new URL(process.env.R0_STATIC_HTTPS==='1'?'https://127.0.0.1:4174':'http://127.0.0.1:4173').origin;page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==origin||!['GET','HEAD'].includes(r.method())||r.postData()||/R2_PRIVATE_CANARY/i.test(r.url())))requests.push(r.url());});await page.goto('/');await page.locator('.r2-workspace summary').first().click();await expect(page.locator('#r2-create')).toBeEnabled();return requests;}
async function create(page,name='Local Test'){await page.locator('#r2-name').fill(name);await page.locator('#r2-create').click();await expect(page.locator('#r2-status')).toContainText('Revisi 0');await page.locator('#r2-add-batch').click();await expect(page.locator('#r2-count')).toContainText('1 batch');}
async function add(page,pdf){await page.locator('#r2-pdf-input').setInputFiles(payload(pdf,'R2_PRIVATE_CANARY.pdf'));await expect(page.locator('#r2-count')).toContainText('1 PDF sumber');await expect(page.locator('#r2-message')).toContainText('belum diklasifikasi');}
async function download(page){const d=page.waitForEvent('download');await page.locator('#r2-download').click();return readFile(await (await d).path());}
test('R2 fallback portable binary PDF, copy restore, reload and profile separation',async({page,context})=>{
 const requests=await boot(page);const pdf=await fixture();await create(page);await add(page,pdf);
 await page.locator('#r2-pdf-input').setInputFiles(payload(pdf));await expect(page.locator('#r2-message')).toContainText('duplikat');await expect(page.locator('#r2-status')).toContainText('Revisi 2');
 const archive=await download(page);if(process.env.R2_EXPORT_FIXTURE==='1')await writeFile('r2-portability.resiflow',archive);expect(archive.subarray(0,4)).toEqual(Buffer.from([80,75,3,4]));expect(archive.includes(pdf)).toBe(true);await expect(page.locator('#r2-status')).toContainText('Belum ada checkpoint');
 const oldId=await page.locator('#r2-select').inputValue();await page.locator('#r2-open-input').setInputFiles(payload(archive,'test.resiflow'));await expect(page.locator('#r2-message')).toContainText('Salinan dipulihkan');const copy=await page.locator('#r2-select').inputValue();expect(copy).not.toBe(oldId);await expect(page.locator('#r2-count')).toContainText('2 halaman');
 await page.reload();await page.locator('.r2-workspace summary').first().click();await expect(page.locator('#r2-select option')).toHaveCount(3);await expect(page.locator('#r2-parser')).toHaveText('Pemroses PDF lokal siap');await page.locator('#r2-select').selectOption(copy);await expect(page.locator('#r2-count')).toContainText('1 PDF sumber');
 await context.setOffline(true);try{const restored=await download(page);expect(restored.includes(pdf)).toBe(true);await page.locator('#r2-open-input').setInputFiles(payload(restored,'offline.resiflow'));await expect(page.locator('#r2-message')).toContainText('Salinan dipulihkan');await expect(page.locator('#r2-count')).toContainText('2 halaman');}finally{await context.setOffline(false);}
 await page.locator('#r2-profile').fill('other');await page.locator('#r2-switch').click();await expect(page.locator('#r2-current-profile')).toHaveText('other');await expect(page.locator('#r2-select option')).toHaveCount(1);await page.locator('#r2-profile').fill('local');await page.locator('#r2-switch').click();await expect(page.locator('#r2-select option')).toHaveCount(4);expect(requests).toEqual([]);
});
test('R2 malformed archive and legacy claims do not overwrite working state',async({page})=>{
 const requests=await boot(page);await create(page);const bytes=await fixture();await add(page,bytes);const archive=await download(page),bad=Buffer.from(archive);bad[50]^=1;
 await page.locator('#r2-open-input').setInputFiles(payload(bad,'broken.resiflow'));await expect(page.locator('#r2-message')).toContainText('Gagal');await expect(page.locator('#r2-select option')).toHaveCount(2);await expect(page.locator('#r2-status')).toContainText('Revisi 2');
 const old={app:'resi-tracker',v:1,files:[{id:'old',name:'old.pdf',b64:bytes.toString('base64')}],items:[{code:'SPXID1234567890',status:1}]};await page.locator('#r2-legacy-input').setInputFiles(payload(Buffer.from(JSON.stringify(old)),'legacy.json'));await expect(page.locator('#r2-message')).toContainText('Salinan dipulihkan');await expect(page.locator('#r2-count')).toContainText('2 halaman');
 const data=await download(page);expect(data.includes(bytes)).toBe(true);expect(data.includes(Buffer.from('SPXID1234567890'))).toBe(true);expect(data.includes(Buffer.from('"kind":"unresolved"'))).toBe(true);expect(data.includes(Buffer.from('"printed":[]'))).toBe(true);expect(requests).toEqual([]);
});
test('R2 concurrent tabs refuse stale write then reload and retry',async({page,context})=>{
 await boot(page);await create(page);const id=await page.locator('#r2-select').inputValue(),other=await context.newPage();await boot(other);await other.locator('#r2-select').selectOption(id);await expect(other.locator('#r2-status')).toContainText('Revisi 1');await page.locator('#r2-add-batch').click();await expect(page.locator('#r2-status')).toContainText('Revisi 2');
 await other.locator('#r2-add-batch').click();await expect(other.locator('#r2-message')).toContainText('Gagal');await other.locator('#r2-refresh').click();await expect(other.locator('#r2-status')).toContainText('Revisi 2');await other.locator('#r2-add-batch').click();await expect(other.locator('#r2-count')).toContainText('3 batch');await other.close();
});
test('R2 actual IndexedDB abort and injected quota failure leave prior state intact',async({page})=>{
 await page.addInitScript(()=>{const original=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(...args){if(this.name==='pdfs'&&window.__r2fail){const mode=window.__r2fail;window.__r2fail=null;if(mode==='quota')throw new DOMException('Injected quota failure','QuotaExceededError');const q=original.apply(this,args);this.transaction.abort();return q;}return original.apply(this,args);};});
 await boot(page);await create(page);const bytes=await fixture();
 for(const mode of ['abort','quota']){await expect(page.locator('#r2-add-pdf')).toBeEnabled();await page.evaluate(m=>window.__r2fail=m,mode);await page.locator('#r2-pdf-input').setInputFiles(payload(bytes));await expect(page.locator('#r2-message')).toContainText('Gagal');await page.locator('#r2-refresh').click();await expect(page.locator('#r2-message')).toHaveText('Daftar dimuat ulang.');await expect(page.locator('#r2-refresh')).toBeEnabled();await expect(page.locator('#r2-count')).toContainText('0 PDF sumber');await expect(page.locator('#r2-status')).toContainText('Revisi 1');}
 await add(page,bytes);const archive=await download(page);await page.evaluate(()=>window.__r2fail='abort');await page.locator('#r2-open-input').setInputFiles(payload(archive,'test.resiflow'));await expect(page.locator('#r2-message')).toContainText('Gagal');await page.locator('#r2-refresh').click();await expect(page.locator('#r2-select option')).toHaveCount(2);await expect(page.locator('#r2-count')).toContainText('1 PDF sumber');
});
test('R2 direct file save verifies write, handles permission denial and external edits (picker test double)',async({page})=>{
 await page.addInitScript(()=>{let bytes=new Uint8Array(),staged;window.__r2file={deny:false,fail:false,edit:()=>{bytes=new Uint8Array([1,2,3]);}};window.showSaveFilePicker=async()=>({name:'test.resiflow',getFile:async()=>new File([bytes],'test.resiflow'),createWritable:async()=>{if(window.__r2file.deny)throw new DOMException('permission denied','NotAllowedError');return {write:async b=>{staged=new Uint8Array(b);if(window.__r2file.fail)throw Error('injected write interruption');},close:async()=>{bytes=staged;},abort:async()=>{staged=undefined;}};}});});
 await boot(page);await create(page);await page.locator('#r2-save-as').click();await expect(page.locator('#r2-status')).toContainText('Revisi terakhir ditulis ke file');await expect(page.locator('#r2-message')).toContainText('checksum');
 await page.locator('#r2-add-batch').click();await expect(page.locator('#r2-status')).toContainText('Belum ada checkpoint');await page.evaluate(()=>window.__r2file.deny=true);await page.locator('#r2-save').click();await expect(page.locator('#r2-message')).toContainText('permission denied');await page.evaluate(()=>{window.__r2file.deny=false;window.__r2file.fail=true;});await page.locator('#r2-save').click();await expect(page.locator('#r2-message')).toContainText('interruption');await expect(page.locator('#r2-status')).toContainText('Belum ada checkpoint');await page.evaluate(()=>{window.__r2file.fail=false;window.__r2file.edit();});await page.locator('#r2-save').click();await expect(page.locator('#r2-message')).toContainText('File changed');await expect(page.locator('#r2-status')).toContainText('Belum ada checkpoint');
});

test('R2 native browser file writes via actual FileSystemFileHandle (OPFS test handle)',async({page})=>{
 await page.addInitScript(()=>{window.showSaveFilePicker=async()=>{const root=await navigator.storage.getDirectory();return root.getFileHandle('r2-native-test.resiflow',{create:true});};});
 await boot(page);await create(page);const pdf=await fixture();await add(page,pdf);await page.locator('#r2-save-as').click();await expect(page.locator('#r2-status')).toContainText('Revisi terakhir ditulis ke file');await expect(page.locator('#r2-message')).toContainText('checksum');
 const data=Buffer.from(await page.evaluate(async()=>{const h=await (await navigator.storage.getDirectory()).getFileHandle('r2-native-test.resiflow');return Array.from(new Uint8Array(await (await h.getFile()).arrayBuffer()));}));expect(data.includes(pdf)).toBe(true);
 await page.locator('#r2-add-batch').click();await page.locator('#r2-save').click();await expect(page.locator('#r2-message')).toContainText('Checkpoint file tersimpan');await expect(page.locator('#r2-status')).toContainText('Revisi terakhir ditulis ke file');
});
test('R2 migrates real v2 browser database without trusting or modifying legacy status',async({page})=>{
 const bytes=await fixture(),root=resolve('dist-legacy-test'),origin=process.env.R0_STATIC_HTTPS==='1'?'https://127.0.0.1:4174':'http://127.0.0.1:4173';
 // Load the actual non-shipped R0 build at the same origin solely to create
 // authentic v2 IndexedDB data. No production route, switch, or writer is added.
 const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.png':'image/png'};
 const historical=async route=>{const url=new URL(route.request().url());if(url.origin!==origin||route.request().method()!=='GET'||url.search){await route.abort();return;}
  const pathname=url.pathname==='/'?'/index.html':url.pathname;
  if(!/^\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(pathname)||pathname.split('/').includes('..')){await route.fulfill({status:404});return;}
  const file=resolve(root,'.'+pathname);if(!file.startsWith(root+sep)){await route.fulfill({status:404});return;}
  try{const body=await readFile(file);await route.fulfill({status:200,body,contentType:mime[extname(file)]??'application/octet-stream',headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}catch{await route.fulfill({status:404});}
 };
 await page.route('**/*',historical);
 try{await page.goto(origin);await expect(page.locator('#import')).toBeEnabled();await page.locator('#file').setInputFiles(payload(bytes));await page.locator('#import').click();await expect(page.locator('#message')).toContainText('1 PDF diimpor');}
 finally{await page.unroute('**/*',historical);}
 // Real production artifact now reads the original same-origin legacy DB.
 const requests=await boot(page);await expect(page.locator('#file')).toHaveCount(0);await expect(page.locator('#import')).toHaveCount(0);
 const before=await page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('resiflow-v2');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});return new Promise((res,rej)=>{const t=db.transaction('state','readonly'),q=t.objectStore('state').get('root');t.oncomplete=()=>{db.close();res(q.result);};t.onabort=()=>rej(t.error);});});
 await page.locator('#r2-migrate-db').click();await expect(page.locator('#r2-message')).toContainText('Salinan dipulihkan');await expect(page.locator('#r2-count')).toContainText('2 halaman');
 const archive=await download(page);expect(archive.includes(bytes)).toBe(true);expect(archive.includes(Buffer.from('"format":"v2"'))).toBe(true);expect(archive.includes(Buffer.from('"kind":"unresolved"'))).toBe(true);
 const after=await page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('resiflow-v2');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});return new Promise((res,rej)=>{const t=db.transaction('state','readonly'),q=t.objectStore('state').get('root');t.oncomplete=()=>{db.close();res(q.result);};t.onabort=()=>rej(t.error);});});expect(after).toEqual(before);
 const originalBytes=await page.evaluate(async ({batch,id})=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('resiflow-v2');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});return new Promise((res,rej)=>{const t=db.transaction('binary','readonly'),q=t.objectStore('binary').get('doc/'+batch+'/'+id);t.oncomplete=()=>{db.close();res(Array.from(new Uint8Array(q.result)));};t.onabort=()=>rej(t.error);});},{batch:before.batches[0].id,id:before.batches[0].documents[0].id});expect(Buffer.from(originalBytes)).toEqual(bytes);
 const d=before.batches[0].documents[0],json={app:'resiflow',v:2,batches:before.batches,documents:[{batch:before.batches[0].id,id:d.id,b64:bytes.toString('base64')}]};
 await page.locator('#r2-legacy-input').setInputFiles(payload(Buffer.from(JSON.stringify(json)),'v2.json'));await expect(page.locator('#r2-message')).toContainText('Salinan dipulihkan');await expect(page.locator('#r2-count')).toContainText('2 halaman');await expect(page.locator('#r2-select option')).toHaveCount(3);
 json.documents[0].b64=Buffer.from('damaged').toString('base64');await page.locator('#r2-legacy-input').setInputFiles(payload(Buffer.from(JSON.stringify(json)),'v2-bad.json'));await expect(page.locator('#r2-message')).toContainText('checksum');await expect(page.locator('#r2-select option')).toHaveCount(3);expect(requests).toEqual([]);
});

test('R2 imported operational history is quarantined and exportable, wrong PDF page count is atomic rejection',async({page})=>{
 const requests=await boot(page),bytes=new Uint8Array(await fixture(1)),hash=await digest(bytes),w=freshWorkspace('Imported history');
 let b=newBatch('history');const d={hash,pageCount:1,regions:[{id:'r',page:0,rect:[0,0,GRID,GRID],kind:'unresolved'}]};
 b=transition(b,{batch:b.id,expectedRev:b.rev,command:{kind:'import',document:d}}).next;
 const r={...d.regions[0],kind:'component'},identity={carrier:'spx',code:'SPXID1234567890'};
 b=transition(b,{batch:b.id,expectedRev:b.rev,command:{kind:'classify',hash,regions:[r],units:[{id:'u',identity,regions:[regionRef(d,r)],evidence:{kind:'manual',reason:'Synthetic claimed inspection'}}]}}).next;
 w.snapshot.batches=[b];w.sources=[{hash,name:'source.pdf'}];
 const archive=await encodeBundle({workspace:w,blobs:[{sha256:hash,bytes}]});
 await page.locator('#r2-open-input').setInputFiles(payload(Buffer.from(archive),'history.resiflow'));await expect(page.locator('#r2-message')).toContainText('hanya untuk pemeriksaan');await expect(page.locator('#r2-add-batch')).toBeDisabled();await expect(page.locator('#r2-add-pdf')).toBeDisabled();await expect(page.locator('#r2-download')).toBeEnabled();
 const exported=await decodeBundle(new Uint8Array(await download(page)));expect(exported.workspace.snapshot.batches).toEqual(w.snapshot.batches);expect(exported.blobs[0].bytes).toEqual(bytes);
 let wrong=newBatch('wrong');const wrongDoc={...d,pageCount:2,regions:[d.regions[0],{...d.regions[0],id:'r2',page:1}]};wrong=transition(wrong,{batch:wrong.id,expectedRev:0,command:{kind:'import',document:wrongDoc}}).next;
 w.snapshot.batches=[wrong];const bad=await encodeBundle({workspace:w,blobs:[{sha256:hash,bytes}]});
 await page.locator('#r2-open-input').setInputFiles(payload(Buffer.from(bad),'wrong.resiflow'));await expect(page.locator('#r2-message')).toContainText('PDF page count mismatch');await expect(page.locator('#r2-select option')).toHaveCount(2);expect(requests).toEqual([]);
});

test('R2 fallback cross-engine transfer of actual Chromium export',async({page})=>{
 test.skip(process.env.R2_IMPORT_FIXTURE!=='1','requires CI Chromium export artifact');
 const requests=await boot(page),archive=await readFile('r2-portability.resiflow'),original=await decodeBundle(new Uint8Array(archive));
 await page.locator('#r2-open-input').setInputFiles(payload(archive,'chromium.resiflow'));await expect(page.locator('#r2-message')).toContainText('Salinan dipulihkan');await expect(page.locator('#r2-count')).toContainText('2 halaman');
 const exported=await decodeBundle(new Uint8Array(await download(page)));expect(exported.workspace.snapshot.batches).toEqual(original.workspace.snapshot.batches);expect(exported.blobs).toEqual(original.blobs);expect(requests).toEqual([]);
});
