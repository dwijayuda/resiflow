import {test,expect} from '@playwright/test';
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,extname} from 'node:path';
import {PDFDocument} from 'pdf-lib';
import {decodeBundle} from '../../src/workspace/format.ts';
// Disposable loopback-only server presents two real application-shell versions.
// The original checksummed dist remains unchanged; only the title and its hash differ.
const hash=b=>createHash('sha256').update(b).digest('base64');
const root=resolve('dist');
async function versions(){
 const original=await readFile(resolve(root,'index.html')),sw=await readFile(resolve(root,'sw.js'),'utf8');
 const vA=sw.match(/const VERSION="([a-f0-9]{64})"/)?.[1];expect(vA).toBeTruthy();
 const revised=Buffer.from(original.toString().replace('</title>',' [UPDATE-TEST-B]</title>'));expect(revised.equals(original)).toBe(false);
 const vB=createHash('sha256').update(sw).update(revised).digest('hex');
 const second=sw.replace(vA,vB).replace(JSON.stringify(['/index.html','sha256-'+hash(original)]),JSON.stringify(['/index.html','sha256-'+hash(revised)]));expect(second).toContain('sha256-'+hash(revised));
 let mode='A';const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json','.wasm':'application/wasm'};
 const server=createServer(async(req,res)=>{try{const p=new URL(req.url,'http://127.0.0.1').pathname,path=p==='/'?'/index.html':p;if(!/^\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(path)||path.split('/').includes('..'))throw Error('path');
 const data=path==='/sw.js'?(mode==='A'?sw:second):path==='/index.html'?(mode==='A'?original:mode==='broken'?Buffer.concat([revised,Buffer.from('tamper')]):revised):await readFile(resolve(root,'.'+path));
 res.writeHead(200,{'Content-Type':types[extname(path)]??'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data);}catch{res.writeHead(404);res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));return {origin:'http://127.0.0.1:'+server.address().port,mode:m=>{mode=m;},vA,vB,close:()=>new Promise(r=>server.close(r))};
}
async function active(page){await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller),{timeout:30000}).toBe(true);}
async function cacheNames(page){return page.evaluate(async()=>await caches.keys());}
async function update(page){await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();window.__rfUpdate=[];const observe=()=>{const w=r.installing;if(w){window.__rfUpdate.push(w.state);w.addEventListener('statechange',()=>window.__rfUpdate.push(w.state));}};r.addEventListener('updatefound',observe,{once:true});observe();try{await r.update();}catch{window.__rfUpdate.push('update-error');}});}
async function waiting(page){await expect.poll(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting),{timeout:60000}).toBe(true);}
async function openWork(page,id){const details=page.locator('.r2-workspace > details');if(!await details.evaluate(e=>e.open))await details.locator(':scope > summary').click();await expect(page.locator('#r2-create')).toBeEnabled();if(id)await page.locator('#r2-select').selectOption(id);}
test('R6 actual worker lifecycle rejects corrupt update, waits for all tabs, repairs cache and rolls back exact shell without losing workspace',async({page,context,browserName})=>{
 test.skip(browserName!=='chromium','Chromium software lifecycle; real device validation is deferred');test.setTimeout(180000);
 const host=await versions(),a='resiflow-app:'+host.vA,b='resiflow-app:'+host.vB;
 try{
  await page.goto(host.origin);await page.locator('#r6-offline').click();await expect(page.locator('#r6-offline-status')).toContainText('Aset siap',{timeout:90000});await page.reload();await active(page);
  await page.evaluate(()=>caches.open('unrelated-preserve'));await openWork(page);await page.locator('#r2-create').click();await expect(page.locator('#r2-status')).toContainText('Revisi 0');const id=await page.locator('#r2-select').inputValue();await page.locator('#r2-add-batch').click();await expect(page.locator('#r2-status')).toContainText('Revisi 1');
  const doc=await PDFDocument.create();doc.addPage([283.46,425.2]);const source=Buffer.from(await doc.save());await page.locator('#r2-pdf-input').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:source});await expect(page.locator('#r2-status')).toContainText('Revisi 2');
  await page.locator('.r3-review > summary').click();await page.locator('#r3-kind').selectOption('component');await page.locator('#r3-code').fill('SPXID8100000000');await expect(page.locator('#r6-draft-warning')).toBeVisible();
  const peer=await context.newPage();await peer.goto(host.origin);await active(peer);
  host.mode('broken');await update(page);await expect.poll(()=>page.evaluate(()=>window.__rfUpdate.includes('redundant')||window.__rfUpdate.includes('update-error')),{timeout:60000}).toBe(true);
  await expect.poll(()=>cacheNames(page),{timeout:30000}).toEqual(expect.arrayContaining([a,'unrelated-preserve']));expect(await cacheNames(page)).not.toContain(b);expect(await page.title()).not.toContain('UPDATE-TEST-B');await expect(page.locator('#r3-code')).toHaveValue('SPXID8100000000');
  host.mode('B');await update(page);await waiting(page);await expect(page.locator('#r6-offline-status')).toContainText('Pembaruan menunggu');await expect(page.locator('#r3-code')).toHaveValue('SPXID8100000000');expect(await page.title()).not.toContain('UPDATE-TEST-B');
  await peer.close();await waiting(page);await expect(page.locator('#r2-status')).toContainText('Revisi 2');page.once('dialog',d=>d.accept());await page.locator('#r3-discard').click();await expect(page.locator('#r6-draft-warning')).toHaveCount(0);await page.close();
  const next=await context.newPage();await next.goto(host.origin);await expect.poll(()=>cacheNames(next),{timeout:30000}).not.toContain(a);await next.reload();await active(next);await expect(next).toHaveTitle(/UPDATE-TEST-B/);expect(await cacheNames(next)).toContain('unrelated-preserve');
  await openWork(next,id);await expect(next.locator('#r2-status')).toContainText('Revisi 2');
  await next.evaluate(async name=>{await(await caches.open(name)).put('/icons/rf-192.png',new Response('corrupt'));},b);await context.setOffline(true);try{expect(await next.evaluate(async()=>{const r=await fetch('/icons/rf-192.png');return r.status;})).toBe(503);}finally{await context.setOffline(false);}
  expect(await next.evaluate(async()=>{const r=await fetch('/icons/rf-192.png');return [r.status,(await r.arrayBuffer()).byteLength];})).toEqual([200,(await readFile(resolve(root,'icons/rf-192.png'))).length]);
  host.mode('A');await update(next);await waiting(next);await next.close();const rolled=await context.newPage();await rolled.goto(host.origin);await expect.poll(()=>cacheNames(rolled),{timeout:30000}).not.toContain(b);await rolled.reload();await active(rolled);await expect(rolled).not.toHaveTitle(/UPDATE-TEST-B/);await openWork(rolled,id);await expect(rolled.locator('#r2-status')).toContainText('Revisi 2');const dl=rolled.waitForEvent('download');await rolled.locator('#r2-download').click();const restored=await decodeBundle(new Uint8Array(await readFile(await(await dl).path())));expect(restored.blobs).toHaveLength(1);expect(Buffer.from(restored.blobs[0].bytes)).toEqual(source);expect(restored.workspace.snapshot.batches[0].printed).toEqual([]);expect(restored.workspace.snapshot.batches[0].documents[0].regions[0].kind).toBe('unresolved');await rolled.close();
 }finally{await context.setOffline(false);await host.close();}
});
