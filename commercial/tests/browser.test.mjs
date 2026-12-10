import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {qrModule} from '../../tests/fixtures/r3-qr-matrices.mjs';
import {decodeBundle} from '../../src/workspace/format.ts';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {startLocal} from './local-runtime.mjs';
import {APP,PROVIDER} from './synthetic-provider.mjs';
const CANARY='R7_PRIVATE_SHIPMENT_CANARY',A='SPXID8100000000',W=100/25.4*72,H=150/25.4*72;
let runtime,browser;
const contexts=[],network=[];
before(async()=>{runtime=await startLocal('wrangler.browser-test.jsonc');browser=await chromium.launch({headless:true});});
after(async()=>{try{if(runtime){console.log('R7_PROVIDER_STATS '+JSON.stringify(await runtime.provider.stats()));console.log(runtime.output().split('\n').filter(x=>x.includes('R7_PROVIDER_PHASE')).join('\n'));}}finally{for(const c of contexts)await c.close().catch(()=>{});await browser?.close();await runtime?.close();}});
async function context(){const c=await browser.newContext({acceptDownloads:true});contexts.push(c);c.on('request',r=>network.push({url:r.url(),body:r.postData()??''}));return c;}
async function login(page,who){
 await page.goto(APP+'/');await expect(page.locator('#r7-login')).toBeEnabled({timeout:30000});await page.locator('#r7-login').click();
 await page.waitForURL(PROVIDER+'/authorize?*',{timeout:30000});await page.locator('#'+who).click();await page.waitForURL(url=>url.origin===APP&&url.pathname==='/'&&!url.search,{timeout:30000});await expect(page.locator('#r7-refresh')).toBeEnabled({timeout:30000});
}
async function workspace(page){const d=page.locator('.r2-workspace > details');if(!await d.evaluate(e=>e.open))await d.locator(':scope > summary').click();await expect(page.locator('#r2-parser')).toContainText('Pemroses PDF lokal siap',{timeout:30000});}
async function scope(page,id){await expect(page.locator('#r7-profile')).toBeEnabled({timeout:30000});await page.locator('#r7-profile').selectOption('acct-'+id);await expect(page.locator('#r2-current-profile')).toHaveText('acct-'+id);await workspace(page);}
async function pdf(){const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),p=doc.addPage([W,H]);p.drawText('No Resi: '+A,{x:15,y:H-30,size:10,font});p.drawText(CANARY,{x:15,y:20,size:8,font});for(let y=0;y<29;y++)for(let x=0;x<29;x++)if(qrModule(A,x,y))p.drawRectangle({x:70+x*4,y:190+(28-y)*4,width:4,height:4,color:rgb(0,0,0)});return Buffer.from(await doc.save());}
async function create(page){await expect(page.locator('#r2-create')).toBeEnabled();await page.locator('#r2-name').fill(CANARY);await page.locator('#r2-create').click();await expect(page.locator('#r2-status')).toContainText('Revisi 0');await page.locator('#r2-add-batch').click();await expect(page.locator('#r2-status')).toContainText('Revisi 1');return page.locator('#r2-select').inputValue();}
async function exportWorkspace(page){const dl=page.waitForEvent('download');await page.locator('#r2-download').click();return decodeBundle(new Uint8Array(await readFile(await(await dl).path())));}
async function changeMembership(page,target,action,reference){
 await page.locator('#r7-admin-load').click();await expect(page.locator('#r7-admin-status')).toContainText('Daftar akun dibaca');await page.locator('#r7-admin-target').selectOption(target);await page.locator('#r7-admin-action').selectOption(action);
 if(action==='extend')await page.locator('#r7-admin-ref').fill(reference);
 await page.locator('#r7-admin-preview').click();await expect(page.locator('#r7-admin-preview-result')).toBeVisible();
 page.once('dialog',d=>d.accept());await page.locator('#r7-admin-commit').click();await expect(page.locator('#r7-admin-status')).toContainText('Tersimpan · bukti',{timeout:30000});
}
test('R7 commercial build: actual sign-in, admin extension, local PDF/thermal, offline grace, cross-tab denial and recovery', {timeout:180000},async()=>{
 const ids=runtime.seed.ids,memberContext=await context(),adminContext=await context(),m=await memberContext.newPage(),admin=await adminContext.newPage();
 await m.goto(APP+'/');await workspace(m);await expect(m.locator('#r2-create')).toBeDisabled();await expect(m.locator('#r2-switch')).toBeDisabled();
 // The separate synthetic training database works without a commercial grant, but cannot accept files.
 await m.locator('#r6-demo-toggle').click();await expect(m.locator('#r6-demo-create')).toBeEnabled();await m.locator('#r6-demo-create').click();await expect(m.locator('#r2-count')).toContainText('2 halaman');await expect(m.locator('#r2-add-pdf')).toBeDisabled();await m.locator('#r6-demo-toggle').click();await expect(m.locator('#r2-create')).toBeDisabled();
 await login(m,'member');await scope(m,ids.member);await expect(m.locator('#r2-create')).toBeDisabled();
 await login(admin,'admin');await expect(admin.locator('#r7-admin-load')).toBeVisible({timeout:30000});await changeMembership(admin,ids.member,'extend','BANK:R7-BROWSER-001');
 await m.locator('#r7-refresh').click();await expect(m.locator('#r2-create')).toBeEnabled({timeout:30000});
 // Actual Cloudflare Static Assets routing and the generated service worker.
 await expect(m.locator('#r6-offline')).toBeEnabled();await m.locator('#r6-offline').click();await expect(m.locator('#r6-offline-status')).toContainText('Aset siap',{timeout:90000});await m.reload();await expect(m.locator('#r6-offline-status')).toContainText('Cache aplikasi aktif',{timeout:30000});
 await memberContext.setOffline(true);
 try{
  await m.reload();await expect(m.locator('#r6-offline-status')).toContainText('Offline');await workspace(m);const id=await create(m),bytes=await pdf();
  await m.locator('#r2-pdf-input').setInputFiles({name:CANARY+'.pdf',mimeType:'application/pdf',buffer:bytes});await expect(m.locator('#r2-status')).toContainText('Revisi 2');
  await m.locator('.r3-review > summary').click();await m.locator('#r3-kind').selectOption('component');await m.locator('#r3-code').fill(A);await m.locator('#r3-group').fill('checked');await m.locator('#r3-reason').fill('Synthetic review');
  await m.locator('#r3-inspect').click();await expect(m.locator('#r3-proposal')).toContainText(A,{timeout:60000});await m.locator('#r3-save').click();await expect(m.locator('#r2-status')).toContainText('Revisi 3');
  await m.locator('.r4-scan > summary').click();await m.locator('#r4-close').click();await expect(m.locator('#r4-count')).toContainText('Ditutup');
  await m.locator('.r5-print > summary').click();await m.locator('.r5-print input[type=checkbox]').first().check();await m.locator('#r5-plan').click();await expect(m.locator('#r5-job')).toContainText('1 komponen');await m.locator('#r5-preview').click();await expect(m.locator('#r5-message')).toContainText('Draf 100',{timeout:90000});await m.locator('#r5-reviewed').check();await m.locator('#r5-release').click();await expect(m.locator('#r5-job')).toContainText('Artefak tercatat');
  const saved=await exportWorkspace(m);assert.equal(saved.workspace.snapshot.workspaceId,id);assert.deepEqual(saved.workspace.snapshot.batches[0].printed,[]);assert.equal(saved.blobs.length,2);assert.ok(saved.blobs.some(b=>Buffer.from(b.bytes).equals(bytes)));
 }finally{await memberContext.setOffline(false);}
 const peer=await memberContext.newPage();await peer.goto(APP+'/');await workspace(peer);await expect(peer.locator('#r2-create')).toBeEnabled({timeout:30000});
 await changeMembership(admin,ids.member,'suspend');
 // An authoritative negative GET must not be overwritten by a failed touch POST.
 let denialTouches=0;const abortTouch=async route=>{denialTouches++;await route.abort();};await peer.route('**/api/session/refresh',abortTouch);
 await peer.locator('#r7-refresh').click();await expect(peer.locator('#r2-create')).toBeDisabled({timeout:30000});await expect(m.locator('#r2-add-batch')).toBeDisabled({timeout:30000});assert.equal(denialTouches,0);await peer.unroute('**/api/session/refresh',abortTouch);
 // Generated existing job may be settled; no new generation or duplicate offer.
 const dl=m.waitForEvent('download');await expect(m.locator('#r5-download')).toBeEnabled();await m.locator('#r5-download').click();await dl;await expect(m.locator('#r5-download')).toBeDisabled();
 await m.locator('#r5-cancel-reason').fill('Simulasi hasil tidak pasti');await m.locator('#r5-interrupt').click();await expect(m.locator('#r4-count')).toContainText('perlu periksa ulang');
 const settled=await exportWorkspace(m);assert.deepEqual(settled.workspace.snapshot.batches[0].printed,[]);assert.equal(settled.workspace.snapshot.batches[0].uncertain.length,1);
 assert.equal(settled.workspace.snapshot.batches[0].jobs[0].phase,'interrupted');
 // Offline logout clears local authority and survives reload; no stale cookie reactivation.
 await memberContext.setOffline(true);await m.locator('#r7-logout').click();await expect(m.locator('#r7-account-status')).toContainText('pencabutan sesi menunggu',{timeout:30000});await expect(peer.locator('#r7-account-status')).toContainText('pencabutan sesi menunggu',{timeout:30000});
 await m.reload();await workspace(m);await expect(m.locator('#r2-create')).toBeDisabled();await memberContext.setOffline(false);
 await expect(m.locator('#r7-retry-logout')).toBeEnabled({timeout:30000});await m.locator('#r7-retry-logout').click();await expect(m.locator('#r7-account-status')).toHaveText('Belum masuk',{timeout:30000});
 assert.equal(await m.evaluate(async()=> (await fetch('/api/session',{cache:'no-store'})).status),401);
 await scope(m,ids.member);await expect(m.locator('#r2-create')).toBeDisabled();await m.locator('#r2-select').selectOption(settled.workspace.snapshot.workspaceId);const recovered=await exportWorkspace(m);assert.deepEqual(recovered.workspace.snapshot,settled.workspace.snapshot);
 const keys=await m.evaluate(async()=>{const out=[];for(const n of await caches.keys())for(const q of await(await caches.open(n)).keys())out.push(new URL(q.url).pathname);return out;});
 assert.ok(keys.length>10);assert.ok(keys.every(p=>/^\/(assets|pdf-assets|icons)\//.test(p)||['/index.html','/manifest.webmanifest'].includes(p)));
 const savedLedger=await m.evaluate(()=>localStorage.getItem('resiflow-r7-commercial-v1'));assert.ok(savedLedger&&!savedLedger.includes(CANARY)&&!savedLedger.includes(A)&&!savedLedger.includes('csrf'));
 assert.ok(!(await m.evaluate(()=>document.cookie)).includes('__Host-rf-session'));
 assert.ok(network.every(r=>!JSON.stringify(r).includes(CANARY)&&!JSON.stringify(r).includes(A)));
 const providerStats=await runtime.provider.stats();assert.equal(providerStats.privacyFailures,0);assert.equal(providerStats.unexpectedCredentials,0);
 console.log('R7_BROWSER actual commercial dist, OIDC, D1 admin receipt, offline actual thermal, cross-tab suspension, existing-job settlement, pending logout and local archive recovery; shipment canary absent from '+network.length+' requests');
});
test('R7 authentic old R6 local workspace is recoverable but cannot bypass paid work', {timeout:90000},async()=>{
 const c=await context(),p=await c.newPage(),root=resolve('../dist'),mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.png':'image/png','.webmanifest':'application/manifest+json'};
 const historical=async route=>{const u=new URL(route.request().url()),name=u.pathname==='/'?'/index.html':u.pathname,file=resolve(root,'.'+name);
  if(u.origin!==APP||u.search||!file.startsWith(root+sep)){await route.abort();return;}try{await route.fulfill({status:200,body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream',headers:{'Cache-Control':'no-store'}});}catch{await route.fulfill({status:404});}};
 await p.route('**/*',historical);await p.goto(APP+'/');await workspace(p);const id=await create(p),bytes=await pdf();await p.locator('#r2-pdf-input').setInputFiles({name:CANARY+'-old.pdf',mimeType:'application/pdf',buffer:bytes});await expect(p.locator('#r2-status')).toContainText('Revisi 2');const old=await exportWorkspace(p);
 await p.unroute('**/*',historical);await p.goto(APP+'/');await workspace(p);await expect(p.locator('#r7-account-status')).toHaveText('Belum masuk');await p.locator('#r2-select').selectOption(id);
 await expect(p.locator('#r2-create')).toBeDisabled();await expect(p.locator('#r2-add-batch')).toBeDisabled();await expect(p.locator('#r2-add-pdf')).toBeDisabled();const recovery=await exportWorkspace(p);assert.deepEqual(recovery.workspace.snapshot,old.workspace.snapshot);assert.ok(Buffer.from(recovery.blobs[0].bytes).equals(bytes));
 assert.ok(network.every(r=>!JSON.stringify(r).includes(CANARY)&&!JSON.stringify(r).includes(A)));
});

test('R7 a paid import prepared before cross-tab denial cannot commit after it', {timeout:90000},async()=>{
 const ids=runtime.seed.ids,memberContext=await context(),adminContext=await context(),m=await memberContext.newPage(),admin=await adminContext.newPage();
 await login(admin,'admin');await expect(admin.locator('#r7-admin-load')).toBeVisible({timeout:30000});await changeMembership(admin,ids.member,'reinstate');
 await login(m,'member');await scope(m,ids.member);await expect(m.locator('#r2-create')).toBeEnabled({timeout:30000});await create(m);
 const peer=await memberContext.newPage();await peer.goto(APP+'/');await workspace(peer);await expect(peer.locator('#r2-create')).toBeEnabled({timeout:30000});
 await m.evaluate(()=>{const original=File.prototype.arrayBuffer;File.prototype.arrayBuffer=async function(){if(this.name==='R7-delay.pdf'){window.__r7ReadStarted=true;await new Promise(r=>{window.__r7ReleaseRead=r;});}return original.call(this);};});
 await m.locator('#r2-pdf-input').setInputFiles({name:'R7-delay.pdf',mimeType:'application/pdf',buffer:await pdf()});await expect.poll(()=>m.evaluate(()=>window.__r7ReadStarted===true)).toBe(true);
 await changeMembership(admin,ids.member,'suspend');await peer.locator('#r7-refresh').click();await expect(peer.locator('#r2-create')).toBeDisabled({timeout:30000});
 await m.evaluate(()=>window.__r7ReleaseRead());await expect(m.locator('#r2-message')).toContainText('Gagal:',{timeout:30000});await expect(m.locator('#r2-status')).toContainText('Revisi 1');
 const recovered=await exportWorkspace(m);assert.deepEqual(recovered.blobs,[]);assert.deepEqual(recovered.workspace.snapshot.batches[0].documents,[]);
 console.log('R7_BROWSER_COMMIT_RACE denial durably recorded in peer during async file read, no workspace revision or source commit');
});

// Failed real browser navigation must not expose provider text/code/state or grant access.
test('R7 callback denial and provider outage navigate cleanly, permit retry, no credentials cross provider host', {timeout:90000},async()=>{
 const c=await context(),p=await c.newPage();await p.goto(APP+'/');await workspace(p);
 for(const who of ['denied','unavailable','badnonce']){
  await expect(p.locator('#r7-login')).toBeEnabled({timeout:30000});await p.locator('#r7-login').click();await p.waitForURL(PROVIDER+'/authorize?*');await p.locator('#'+who).click();
  await expect(p.locator('#r7-message')).toContainText('Masuk tidak berhasil',{timeout:30000});assert.equal(p.url(),APP+'/');await expect(p.locator('#r7-account-status')).toHaveText('Belum masuk');await expect(p.locator('#r2-create')).toBeDisabled();
  assert.equal(await p.evaluate(async()=> (await fetch('/api/session',{cache:'no-store'})).status),401);assert.ok(!(await p.locator('body').innerText()).includes('SYNTHETIC_SECRET_DESCRIPTION'));
 }
 await login(p,'other');assert.equal(new URL(p.url()).origin,APP);const stats=await runtime.provider.stats();assert.equal(stats.privacyFailures,0);assert.equal(stats.unexpectedCredentials,0);
});
