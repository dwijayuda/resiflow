import {test,expect} from '@playwright/test';
import {PDFDocument,StandardFonts,degrees,rgb} from 'pdf-lib';
import {qrModule} from '../fixtures/r3-qr-matrices.mjs';
import {deflateSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {decodeBundle} from '../../src/workspace/format.ts';
// Lossless grayscale PNG using independently generated frozen QR matrices.
function chunk(type,data){const name=Buffer.from(type),body=Buffer.concat([name,data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}const len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,sum]);}
function qrPng(value){const scale=6,w=29*scale,h=w,gray=new Uint8ClampedArray(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)gray[y*w+x]=qrModule(value,Math.floor(x/scale),Math.floor(y/scale))?0:255;
 const raw=Buffer.alloc((w+1)*h);for(let y=0;y<h;y++)raw.set(gray.subarray(y*w,(y+1)*w),y*(w+1)+1);const header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=0;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}

const W=100/25.4*72,H=150/25.4*72;
const code=(type,i,n=0)=>'SPXID'+String(8100000000+type*10000+i*10+n);
async function fixture(type,i){
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
 async function label(p,y,identity,barcode=identity,withText=true){
  if(withText)p.drawText('No Resi: '+identity,{x:12,y:y+H-30,size:10,font});
  const q=await doc.embedPng(qrPng(barcode));p.drawImage(q,{x:75,y:y+190,width:116,height:116});
 }
 if(type===3){const p=doc.addPage([W,H*2]);await label(p,H,code(type,i));await label(p,0,code(type,i,1));}
 else if(type===4){for(let n=0;n<2;n++)await label(doc.addPage([W,H]),0,code(type,i));}
 else if(type===1){const p=doc.addPage([W+20,H+20]);await label(p,0,code(type,i));p.setCropBox(0,0,W,H);p.setRotation(degrees(i%2===0?90:270));}
 else {const p=doc.addPage([W,H]);await label(p,0,code(type,i),type===5?code(type,i,1):code(type,i),type!==2);}
 return Buffer.from(await doc.save());
}
async function boot(page){
 const external=[],errors=[],origin=process.env.R0_STATIC_HTTPS==='1'?'https://127.0.0.1:4174':'http://127.0.0.1:4173';
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==origin||!['GET','HEAD'].includes(r.method())||r.postData()||/SPXID810|R3_PRIVATE_CANARY/.test(r.url())))external.push(r.url());});
 await page.addInitScript(()=>Object.defineProperty(window,'BarcodeDetector',{value:undefined,configurable:true}));
 await page.goto('/');await page.locator('.r2-workspace summary').first().click();await expect(page.locator('#r2-create')).toBeEnabled();
 await page.locator('#r2-create').click();await expect(page.locator('#r2-status')).toContainText('Revisi 0');await page.locator('#r2-add-batch').click();await expect(page.locator('#r2-count')).toContainText('1 batch');return {external,errors};
}
async function add(page,bytes,n){
 await expect(page.locator('#r2-add-pdf')).toBeEnabled();await page.locator('#r2-pdf-input').setInputFiles({name:'R3_PRIVATE_CANARY-'+n+'.pdf',mimeType:'application/pdf',buffer:bytes});
 await expect(page.locator('#r2-count')).toContainText(n+' PDF sumber');await expect(page.locator('#r2-message')).toContainText('belum diklasifikasi');
 const summary=page.locator('.r3-review > summary');if(!(await page.locator('.r3-review').getAttribute('open')!==null))await summary.click();
 await page.locator('#r3-document').selectOption({index:n-1});
}
async function inspect(page){await page.locator('#r3-inspect').click();await expect(page.locator('#r3-message')).toContainText('Pemeriksaan selesai',{timeout:30000});await expect(page.locator('#r3-preview')).toBeVisible();return await page.locator('#r3-proposal').textContent();}
async function download(page){const d=page.waitForEvent('download');await page.locator('#r2-download').click();return decodeBundle(new Uint8Array(await readFile(await(await d).path())));}
const labels=['thermal','rotated-crop','image-only','two-regions','multipage','disagreement'];
for(let type=0;type<6;type++)test('R3 synthetic '+labels[type]+' 10 documents (6 development, 4 holdout)',async({page})=>{
 test.setTimeout(240000);const {external,errors}=await boot(page);let found=0,expected=0,wrong=0;
 for(let i=0;i<10;i++){
  await add(page,await fixture(type,i),i+1);
  if(type===3){await page.locator('#r3-rows').fill('2');await page.locator('#r3-grid').click();}
  const count=type===3||type===4?2:1;
  for(let n=0;n<count;n++){
   if(type===3)await page.locator('#r3-region').selectOption({index:n});
   if(type===4)await page.locator('#r3-page').selectOption({value:String(n)});
   const p=await inspect(page),identity=code(type,i,type===3?n:0),want=type!==2&&type!==5;
   if(want)expected++;
   if(p.startsWith('Kandidat cocok: ')){if(p==='Kandidat cocok: '+identity&&want)found++;else wrong++;}
   if(type===2||type===5)expect(p).toBe('Tidak ada kandidat tunggal yang cocok');
   if(type===1)await expect(page.locator('#r3-geometry')).toContainText(i%2===0?'Rotasi 90°':'Rotasi 270°');
   await expect(page.locator('#r3-count')).toContainText('0 komponen');
  }
  // R6 protects unsaved grid edits. This corpus measures suggestions, not
  // saved classifications: explicitly abandon each temporary two-region grid.
  if(type===3){
   await expect(page.locator('#r2-add-pdf')).toBeDisabled();
   await expect(page.locator('#r6-draft-warning')).toBeVisible();
   page.once('dialog',d=>d.accept());
   await page.locator('#r3-discard').click();
   await expect(page.locator('#r3-count')).toContainText('1 wilayah · 1 belum diselesaikan · 0 komponen');
   await expect(page.locator('#r2-add-pdf')).toBeEnabled();
  }
 }
 console.log('R3_SYNTHETIC '+JSON.stringify({class:labels[type],documents:10,development:6,holdout:4,expected,correctSuggestions:found,wrongSuggestions:wrong,automaticApprovals:0}));
 expect(wrong).toBe(0);if(type===0)expect(found).toBe(expected);
 const bundle=await download(page);expect(bundle.workspace.snapshot.batches[0].units).toHaveLength(0);expect(bundle.workspace.snapshot.batches[0].documents).toHaveLength(10);if(type===3)expect(bundle.workspace.snapshot.batches[0].documents.every(d=>d.regions.length===1&&d.regions[0].kind==='unresolved')).toBe(true);expect(external).toEqual([]);expect(errors).toEqual([]);
});
test('R3 reasoned grouping and reclassification persist through actual local CAS and reload',async({page})=>{
 const {external,errors}=await boot(page);await add(page,await fixture(4,0),1);
 for(let n=0;n<2;n++){await page.locator('#r3-page').selectOption({value:String(n)});await expect(page.locator('#r3-page')).toHaveValue(String(n));await inspect(page);await page.locator('#r3-kind').selectOption('component');await page.locator('#r3-carrier').fill('spx');await page.locator('#r3-code').fill(code(4,0));await page.locator('#r3-group').fill('same-shipment');await page.locator('#r3-reason').fill('Synthetic operator inspected both pages');}
 await page.locator('#r3-save').click();await expect(page.locator('#r2-status')).toContainText('Revisi 3');let data=await download(page);expect(data.workspace.snapshot.batches[0].units).toHaveLength(1);expect(data.workspace.snapshot.batches[0].units[0].regions).toHaveLength(2);expect(data.workspace.snapshot.batches[0].units[0].evidence.kind).toBe('manual');
 const id=await page.locator('#r2-select').inputValue();await page.reload();await page.locator('.r2-workspace summary').first().click();await page.locator('#r2-select').selectOption(id);await page.locator('.r3-review > summary').click();await expect(page.locator('#r3-count')).toContainText('2 komponen');
 await page.locator('#r3-rows').fill('2');await page.locator('#r3-grid').click();await expect(page.locator('#r3-count')).toContainText('0 komponen');await page.locator('#r3-save').click();await expect(page.locator('#r2-status')).toContainText('Revisi 4');data=await download(page);expect(data.workspace.snapshot.batches[0].units).toHaveLength(0);expect(data.workspace.snapshot.batches[0].documents[0].regions).toHaveLength(3);expect(external).toEqual([]);expect(errors).toEqual([]);
});

// Independently generated synthetic Code128 run widths using ReportLab Code128 encoder.
// Fixed known answers, no decoder-derived patterns or real tracking values.
const linearPatterns=[
'2112142131133131213311212313111123131131411211422141212122222122222122221122142331112',
'2112142131133131213311212313111123131131411211422141212122222122222221221112422331112',
'2112142131133131213311212313111123131131411211422141212122222122222222214121212331112',
'2112142131133131213311212313111123131131411211422141212122222122221212234111312331112',
'2112142131133131213311212313111123131131411211422141212122222122221213222213122331112',
'2112142131133131213311212313111123131131411211422141212122222122221312222132122331112',
'2112142131133131213311212313111123131131411211422141212122222122221222132321212331112',
'2112142131133131213311212313111123131131411211422141212122222122221223121123312331112',
'2112142131133131213311212313111123131131411211422141212122222122221322123111232331112',
'2112142131133131213311212313111123131131411211422141212122222122222212131211242331112'];
async function linearFixture(i){
 const d=await PDFDocument.create(),font=await d.embedFont(StandardFonts.Helvetica),p=d.addPage([W,H]),id='SPXID'+String(8190000000+i);
 p.drawText('No Resi: '+id,{x:12,y:H-30,size:10,font});
 const widths=[...linearPatterns[i]].map(Number),scale=230/(widths.reduce((a,b)=>a+b,0)+20);let x=26+10*scale;
 for(const [j,w] of widths.entries()){if(j%2===0)p.drawRectangle({x,y:190,width:w*scale,height:60,color:rgb(0,0,0)});x+=w*scale;}
 return Buffer.from(await d.save());
}
test('R3 independently encoded Code128 synthetic corpus, 10 documents',async({page})=>{
 test.setTimeout(240000);const {external,errors}=await boot(page);let correct=0;
 for(let i=0;i<10;i++){
  await add(page,await linearFixture(i),i+1);
  const proposal=await inspect(page),id='SPXID'+String(8190000000+i);
  await expect(page.locator('#r3-decoded')).toContainText(id);
  expect(proposal).toBe('Kandidat cocok: '+id);correct++;
 }
 console.log('R3_SYNTHETIC '+JSON.stringify({class:'code128',documents:10,correctSuggestions:correct,wrongSuggestions:0,automaticApprovals:0}));
 const data=await download(page);expect(data.workspace.snapshot.batches[0].units).toHaveLength(0);expect(external).toEqual([]);expect(errors).toEqual([]);
});
test('R3 multiple symbols in one unsplit region do not yield single candidate',async({page})=>{
 const {external,errors}=await boot(page);await add(page,await fixture(3,0),1);
 const p=await inspect(page);await expect(page.locator('#r3-decoded')).toContainText(code(3,0,0));await expect(page.locator('#r3-decoded')).toContainText(code(3,0,1));
 expect(p).toBe('Tidak ada kandidat tunggal yang cocok');await expect(page.locator('#r3-count')).toContainText('0 komponen');expect(external).toEqual([]);expect(errors).toEqual([]);
});

test('R3 quarantined archive creates source-only editable review copy without modifying imported history',async({page})=>{
 const {external,errors}=await boot(page);await add(page,await fixture(0,0),1);await inspect(page);await page.locator('#r3-kind').selectOption('component');await page.locator('#r3-code').fill(code(0,0));await page.locator('#r3-reason').fill('Synthetic manual review');await page.locator('#r3-save').click();await expect(page.locator('#r2-status')).toContainText('Revisi 3');
 const pending=page.waitForEvent('download');await page.locator('#r2-download').click();const archive=await readFile(await(await pending).path());
 await page.locator('#r2-open-input').setInputFiles({name:'review.resiflow',mimeType:'application/zip',buffer:archive});await expect(page.locator('#r2-status')).toContainText('Riwayat impor belum dipercaya');const quarantined=await page.locator('#r2-select').inputValue();await page.locator('#r3-rereview').click();await expect(page.locator('#r2-message')).toContainText('Salinan dipulihkan');await expect(page.locator('#r2-add-batch')).toBeEnabled();
 const fresh=await download(page);expect(fresh.workspace.snapshot.batches[0].units).toHaveLength(0);expect(fresh.workspace.snapshot.batches[0].documents[0].regions.every(r=>r.kind==='unresolved')).toBe(true);expect(fresh.blobs).toEqual((await decodeBundle(new Uint8Array(archive))).blobs);
 await page.locator('#r2-select').selectOption(quarantined);await expect(page.locator('#r2-status')).toContainText('Riwayat impor belum dipercaya');expect((await download(page)).workspace.snapshot.batches[0].units).toHaveLength(1);expect(external).toEqual([]);expect(errors).toEqual([]);
});

test('R3 batch review progress, cancellation and resource cap do not persist suggestions',async({page})=>{
 const {external,errors}=await boot(page);await add(page,await fixture(3,0),1);
 await page.locator('#r3-rows').fill('2');await page.locator('#r3-grid').click();await page.locator('#r3-batch-inspect').click();
 await expect(page.locator('#r3-message')).toContainText('Pencarian batch selesai',{timeout:90000});await expect(page.locator('#r3-progress')).toHaveText('2 / 2');await expect(page.locator('#r3-batch-results li')).toHaveCount(2);await expect(page.locator('#r3-batch-results')).toContainText(code(3,0,0));await expect(page.locator('#r3-batch-results')).toContainText(code(3,0,1));await expect(page.locator('#r3-count')).toContainText('0 komponen');
 await page.locator('#r3-rows').fill('8');await page.locator('#r3-cols').fill('8');await page.locator('#r3-grid').click();await page.locator('#r3-batch-inspect').click();await expect(page.locator('#r3-progress')).toContainText('/ 24');await page.locator('#r3-cancel').click();await expect(page.locator('#r3-message')).toContainText('Gagal',{timeout:90000});await expect(page.locator('#r3-batch-results')).toHaveCount(0);
 const data=await download(page);expect(data.workspace.snapshot.batches[0].units).toHaveLength(0);expect(data.workspace.snapshot.batches[0].documents[0].regions).toHaveLength(1);expect(external).toEqual([]);expect(errors).toEqual([]);
});
test('R3 local corpus evaluation exports aggregate-only metrics with separate splits',async({page})=>{
 const {external,errors}=await boot(page);await add(page,await fixture(0,0),1);await add(page,await fixture(0,1),2);
 const before=await download(page),docs=before.workspace.snapshot.batches[0].documents;
 const truth={version:1,source:'synthetic',permissionConfirmed:true,frozenBeforeEvaluation:true,documents:docs.map((d,i)=>({hash:d.hash,split:i===0?'development':'holdout',regions:d.regions.map(r=>({id:r.id,page:r.page,rect:r.rect,expected:code(0,i)}))}))};
 await page.locator('.r3-corpus summary').click();await page.locator('#r3-truth-file').setInputFiles({name:'R3_PRIVATE_CANARY.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(truth))});
 await expect(page.locator('#r3-truth-run')).toBeEnabled();await page.locator('#r3-truth-run').click();await expect(page.locator('#r3-truth-message')).toContainText('Evaluasi kandidat selesai',{timeout:90000});
 const dl=page.waitForEvent('download');await page.locator('#r3-truth-export').click();const raw=await readFile(await(await dl).path(),'utf8'),report=JSON.parse(raw);
 expect(report.development.correctSuggestions).toBe(1);expect(report.holdout.correctSuggestions).toBe(1);expect(report.automaticCoverage).toBeNull();expect(report.provenanceIndependentlyVerified).toBe(false);for(const d of docs)expect(raw).not.toContain(d.hash);expect(raw).not.toContain('SPXID');expect(raw).not.toContain('R3_PRIVATE_CANARY');
 expect((await download(page)).workspace).toEqual(before.workspace);expect(external).toEqual([]);expect(errors).toEqual([]);
});

test('R3 unequal T-junction splits persist exact source partition and reject invalid cuts',async({page})=>{
 const {external,errors}=await boot(page);await add(page,await fixture(0,0),1);
 await page.locator('#r3-cut').fill('3000');await page.locator('#r3-split').click();await expect(page.locator('#r3-count')).toContainText('2 wilayah');
 await page.locator('#r3-region').selectOption({index:1});await page.locator('#r3-axis').selectOption('x');await page.locator('#r3-cut').fill('6500');await page.locator('#r3-split').click();await expect(page.locator('#r3-count')).toContainText('3 wilayah');
 await page.locator('#r3-cut').fill('10000');await page.locator('#r3-split').click();await expect(page.locator('#r3-message')).toContainText('Gagal');await expect(page.locator('#r3-count')).toContainText('3 wilayah');
 await page.locator('#r3-save').click();await expect(page.locator('#r2-status')).toContainText('Revisi 3');
 const out=await download(page);expect(out.workspace.snapshot.batches[0].documents[0].regions.map(r=>r.rect)).toEqual([[0,0,10000,3000],[0,3000,6500,10000],[6500,3000,10000,10000]]);expect(out.workspace.snapshot.batches[0].units).toHaveLength(0);expect(external).toEqual([]);expect(errors).toEqual([]);
});
test('R3 shipment-level evaluator checks complete multipage sets and exports only aggregate counts',async({page})=>{
 const {external,errors}=await boot(page);await add(page,await fixture(4,0),1);await add(page,await fixture(4,1),2);
 const before=await download(page),docs=before.workspace.snapshot.batches[0].documents;
 const truth={version:2,source:'synthetic',permissionConfirmed:true,frozenBeforeEvaluation:true,profile:'spx-id-hypothesis-v1',documents:docs.map((d,i)=>({hash:d.hash,split:i===0?'development':'holdout',cohort:'cohort-'+i,regions:d.regions.map(r=>({id:r.id,page:r.page,rect:r.rect,role:'required',shipment:'u'})),shipments:[{id:'u',identity:{carrier:'spx',code:code(4,i)},eligible:true,regions:d.regions.map(r=>r.id)}]}))};
 await page.locator('.r3-corpus summary').click();await page.locator('#r3-truth-file').setInputFiles({name:'R3_PRIVATE_CANARY.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(truth))});await expect(page.locator('#r3-truth-run')).toBeEnabled();await page.locator('#r3-truth-run').click();await expect(page.locator('#r3-truth-message')).toContainText('Evaluasi kandidat selesai',{timeout:90000});
 const dl=page.waitForEvent('download');await page.locator('#r3-truth-export').click();const raw=await readFile(await(await dl).path(),'utf8'),report=JSON.parse(raw);
 expect(report.development.exactCompleteSuggestions).toBe(1);expect(report.holdout.exactCompleteSuggestions).toBe(1);expect(report.holdout.requiredRegions).toBe(2);expect(report.automaticCoverage).toBeNull();expect(report.automaticProfileEnabled).toBe(false);expect(raw).not.toContain('SPXID');expect(raw).not.toContain('cohort-0');for(const d of docs)expect(raw).not.toContain(d.hash);expect((await download(page)).workspace).toEqual(before.workspace);expect(external).toEqual([]);expect(errors).toEqual([]);
});
