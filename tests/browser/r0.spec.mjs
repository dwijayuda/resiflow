import {test, expect} from '@playwright/test';
import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import {QRCodeWriter, BarcodeFormat, QRCodeReader, BinaryBitmap, HybridBinarizer, RGBLuminanceSource} from '@zxing/library';
import {deflateSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
const W=100/25.4*72,H=150/25.4*72;
const code=i=>'SPXID'+String(8000000000+i);
// Lossless grayscale PNG, generated locally from a real ZXing matrix.
function chunk(type,data){const name=Buffer.from(type),body=Buffer.concat([name,data]);let crc=0xffffffff;for(const b of body){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}const len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,body,sum]);}
function qrPng(value){const matrix=new QRCodeWriter().encode(value,BarcodeFormat.QR_CODE,1,1,new Map()),scale=6,w=matrix.getWidth()*scale,h=matrix.getHeight()*scale,gray=new Uint8ClampedArray(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)gray[y*w+x]=matrix.get(Math.floor(x/scale),Math.floor(y/scale))?0:255;
 // Confirm fixture integrity before embedding; does not replace browser decoding.
 expect(new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray,w,h))),new Map()).getText()).toBe(value);
 const raw=Buffer.alloc((w+1)*h);for(let y=0;y<h;y++)raw.set(gray.subarray(y*w,(y+1)*w),y*(w+1)+1);const header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=0;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}
async function fixture(n,barcodeOverride){const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);for(let i=0;i<n;i++){const p=doc.addPage([W,H]);p.drawText('No Resi: '+code(i),{x:12,y:H-30,size:10,font});const q=await doc.embedPng(qrPng(barcodeOverride??code(i)));p.drawImage(q,{x:75,y:190,width:116,height:116});}return Buffer.from(await doc.save());}
async function boot(page){
 const errors=[],external=[],origin=process.env.R0_STATIC_HTTPS==='1'?'https://127.0.0.1:4174':'http://127.0.0.1:4173';
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 function forbidden(q){const u=q.url();return /^https?:/.test(u)&&(new URL(u).origin!==origin||!['GET','HEAD'].includes(q.method())||q.postData()!==null||/SPXID8000000|R0_PRIVATE_CANARY/i.test(decodeURIComponent(u)));}
 page.on('request',q=>{if(forbidden(q))external.push(q.url());});
 await page.route('**/*',route=>forbidden(route.request())?route.abort():route.continue());
 await page.addInitScript(()=>Object.defineProperty(window,'BarcodeDetector',{value:undefined,configurable:true}));
 await page.goto('/');await expect(page.locator('#import')).toBeEnabled();return {errors,external};
}
async function upload(page,bytes,name='synthetic.pdf'){await page.locator('#file').setInputFiles({name,mimeType:'application/pdf',buffer:bytes});await page.locator('#import').click();await expect(page.locator('#message')).toContainText('1 PDF diimpor',{timeout:120000});await expect(page.locator('#import')).toBeEnabled();}
async function showBackup(page){await page.locator('summary').filter({hasText:'Penyimpanan & cadangan'}).click();}
test('actual 55-page PDF import, barcode, preview, reload, scan, print and v2 backup restore',async({page},testInfo)=>{
 const {errors,external}=await boot(page);const bytes=await fixture(55);await upload(page,bytes);
 await expect(page.locator('#total')).toHaveText('55');
 if(await page.locator('#review').textContent()!=='0'){await page.locator('[data-tab=review]').click();await page.locator('#filter').selectOption('all');await page.getByRole('button',{name:'Periksa / edit'}).first().click();console.log('SYNTHETIC FIRST LABEL EVIDENCE:',await page.locator('#evidence').textContent());await expect(page.locator('#preview canvas')).toBeVisible({timeout:30000});await testInfo.attach('synthetic-rendered-page',{body:await page.locator('#preview canvas').screenshot(),contentType:'image/png'});await page.locator('#closeEdit').click();}
 await expect(page.locator('#review')).toHaveText('0');
 await page.locator('[data-tab=review]').click();await page.locator('#filter').selectOption('all');await page.getByRole('button',{name:'Periksa / edit'}).first().click();await expect(page.locator('#preview canvas')).toBeVisible({timeout:30000});await page.locator('#closeEdit').click();
 await page.reload();await expect(page.locator('#total')).toHaveText('55');await expect(page.locator('#import')).toBeEnabled();await page.locator('#file').setInputFiles({name:'duplicate.pdf',mimeType:'application/pdf',buffer:bytes});await page.locator('#import').click();await expect(page.locator('#message')).toContainText('1 duplikat dilewati');
 await page.locator('[data-tab=scan]').click();await page.locator('#scan').fill(code(0));await page.locator('#scan').press('Enter');await expect(page.locator('#found')).toHaveText('1');await expect(page.locator('#finish')).toBeEnabled();page.once('dialog',d=>d.accept());await page.locator('#finish').click();await page.locator('#prepare').click();await expect(page.locator('#jobInfo')).toContainText('54 resi',{timeout:120000});await expect(page.locator('#download')).toHaveAttribute('href',/^blob:/);
 const dl=page.waitForEvent('download');await page.locator('#download').click();const print=await PDFDocument.load(await readFile(await (await dl).path()));expect(print.getPageCount()).toBe(54);for(const p of print.getPages()){expect(p.getWidth()).toBeCloseTo(W,2);expect(p.getHeight()).toBeCloseTo(H,2);}
 await page.locator('#manifest input').first().check();page.once('dialog',d=>d.accept());await page.locator('#confirm').click();await expect(page.locator('#printed')).toHaveText('1');
 await showBackup(page);const exp=page.waitForEvent('download');await page.locator('#export').click();const backup=await readFile(await (await exp).path());page.once('dialog',d=>d.accept());await page.locator('#restore').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:backup});await expect(page.locator('#message')).toContainText('Cadangan dipulihkan',{timeout:60000});await expect(page.locator('#total')).toHaveText('55');await expect(page.locator('#found')).toHaveText('1');await expect(page.locator('#printed')).toHaveText('1');
 await page.reload();await expect(page.locator('#printed')).toHaveText('1');expect(errors).toEqual([]);expect(external).toEqual([]);
});
test('actual legacy v1 backup recovery does not copy untrusted printed status',async({page})=>{
 const {errors,external}=await boot(page);const pdf=await fixture(2);await showBackup(page);
 const data={app:'resi-tracker',v:1,files:[{id:'legacy',name:'legacy.pdf',b64:pdf.toString('base64')}],items:[{code:code(0),fileId:'legacy',status:1,pages:[0]}]};
 page.once('dialog',d=>d.accept());await page.locator('#restore').setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});await expect(page.locator('#message')).toContainText('PDF lama dipulihkan',{timeout:60000});await expect(page.locator('#total')).toHaveText('2');await expect(page.locator('#printed')).toHaveText('0');await expect(page.locator('#found')).toHaveText('0');expect(errors).toEqual([]);expect(external).toEqual([]);
});
test('bad PDF does not commit shipment records',async({page})=>{const {external}=await boot(page);await page.locator('#file').setInputFiles({name:'bad.pdf',mimeType:'application/pdf',buffer:Buffer.from('invalid pdf')});await page.locator('#import').click();await expect(page.locator('#message')).toContainText('0 PDF diimpor');await expect(page.locator('#total')).toHaveText('0');await page.reload();await expect(page.locator('#total')).toHaveText('0');expect(external).toEqual([]);});

test('recover actual v1 IndexedDB documents without changing the old database',async({page})=>{
 const {errors,external}=await boot(page);const pdf=await fixture(1);
 await page.evaluate(async(b64)=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('resi-app',1);q.onupgradeneeded=()=>{q.result.createObjectStore('files',{keyPath:'id'});q.result.createObjectStore('resi',{keyPath:'code'});};q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});const t=db.transaction(['files','resi'],'readwrite');t.objectStore('files').put({id:'legacy',name:'legacy-db.pdf',bytes:Uint8Array.from(atob(b64),x=>x.charCodeAt(0)).buffer});t.objectStore('resi').put({code:'SPXID8000000000',fileId:'legacy',status:1});await new Promise((res,rej)=>{t.oncomplete=res;t.onabort=()=>rej(t.error)});db.close();},pdf.toString('base64'));
 await showBackup(page);page.once('dialog',d=>d.accept());await page.locator('#legacy').click();await expect(page.locator('#message')).toContainText('PDF lama dipulihkan',{timeout:60000});await expect(page.locator('#total')).toHaveText('1');await expect(page.locator('#printed')).toHaveText('0');
 const old=await page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('resi-app',1);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});return await new Promise((res,rej)=>{const t=db.transaction('resi','readonly'),q=t.objectStore('resi').get('SPXID8000000000');t.oncomplete=()=>{db.close();res(q.result.status);};t.onabort=()=>rej(t.error);});});expect(old).toBe(1);expect(errors).toEqual([]);expect(external).toEqual([]);
});

test('missing source aborts print and leaves confirmation impossible',async({page})=>{
 const {external}=await boot(page);await upload(page,await fixture(1));await expect(page.locator('#review')).toHaveText('0');
 await page.locator('[data-tab=scan]').click();page.once('dialog',d=>d.accept());await page.locator('#finish').click();await expect(page.locator('#prepare')).toBeEnabled();
 await page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open('resiflow-v2',1);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});const t=db.transaction('binary','readwrite');t.objectStore('binary').clear();await new Promise((res,rej)=>{t.oncomplete=res;t.onabort=()=>rej(t.error);});db.close();});
 await page.locator('#prepare').click();await expect(page.locator('#message')).toContainText('PDF sumber hilang atau rusak');await expect(page.locator('#job')).toBeHidden();await expect(page.locator('#printed')).toHaveText('0');expect(external).toEqual([]);
});
test('corrupted v2 backup restore leaves original batch untouched',async({page})=>{
 const {external}=await boot(page);await upload(page,await fixture(1));await showBackup(page);const dl=page.waitForEvent('download');await page.locator('#export').click();const data=JSON.parse(await readFile(await (await dl).path(),'utf8'));data.documents[0].b64=Buffer.from('damaged').toString('base64');
 page.once('dialog',d=>d.accept());await page.locator('#restore').setInputFiles({name:'bad-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});await expect(page.locator('#message')).toContainText('Checksum PDF tidak cocok');await expect(page.locator('#batch option')).toHaveCount(1);await expect(page.locator('#total')).toHaveText('1');await page.reload();await expect(page.locator('#batch option')).toHaveCount(1);await expect(page.locator('#total')).toHaveText('1');expect(external).toEqual([]);
});

test('real text and barcode disagreement blocks reconciliation',async({page})=>{
 const {errors,external}=await boot(page);await upload(page,await fixture(1,code(9)),'R0_PRIVATE_CANARY.pdf');
 await expect(page.locator('#total')).toHaveText('1');await expect(page.locator('#review')).toHaveText('1');
 await page.locator('[data-tab=review]').click();await page.locator('#filter').selectOption('all');await page.getByRole('button',{name:'Periksa / edit'}).first().click();
 await expect(page.locator('#evidence')).toContainText(code(0));await expect(page.locator('#evidence')).toContainText(code(9));await page.locator('#closeEdit').click();
 await page.locator('[data-tab=scan]').click();await expect(page.locator('#finish')).toBeDisabled();await page.locator('[data-tab=print]').click();await expect(page.locator('#prepare')).toBeDisabled();expect(errors).toEqual([]);expect(external).toEqual([]);
});
test('pending print manifest survives reload and cancellation cannot confirm labels',async({page})=>{
 const {errors,external}=await boot(page);await upload(page,await fixture(2));await expect(page.locator('#review')).toHaveText('0');
 await page.locator('[data-tab=scan]').click();page.once('dialog',d=>d.accept());await page.locator('#finish').click();await page.locator('#prepare').click();await expect(page.locator('#download')).toHaveAttribute('href',/^blob:/);
 await page.reload();await expect(page.locator('#jobInfo')).toContainText('2 resi');await expect(page.locator('#download')).toHaveAttribute('href',/^blob:/);await expect(page.locator('#printed')).toHaveText('0');
 page.once('dialog',d=>d.accept());await page.locator('#cancel').click();await expect(page.locator('#job')).toBeHidden();await expect(page.locator('#printed')).toHaveText('0');await page.reload();await expect(page.locator('#printed')).toHaveText('0');expect(errors).toEqual([]);expect(external).toEqual([]);
});
test('isolated HTTPS host serves only packaged assets with JavaScript MIME',async({page,request})=>{
 test.skip(process.env.R0_STATIC_HTTPS!=='1','HTTPS artifact deployment only');
 const {errors,external}=await boot(page);expect(await page.evaluate(()=>isSecureContext)).toBe(true);
 await upload(page,await fixture(1));await expect(page.locator('#review')).toHaveText('0');
 const resources=await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>e.name));
 const worker=resources.find(x=>/\/assets\/pdf\.worker-[^/]+\.mjs$/.test(x));
 // Worker fetches may not appear in main document performance entries; resolve from build manifest listing obtained in Node.
 const {readdir}=await import('node:fs/promises');const asset=(await readdir('dist-legacy-test/assets')).find(x=>/^pdf\.worker-.*\.mjs$/.test(x));expect(asset).toBeTruthy();
 const response=await request.get('/assets/'+asset);expect(response.ok()).toBe(true);expect(response.headers()['content-type']).toMatch(/javascript/);
 for(const path of ['/src/app.mjs','/legacy/v1/index.html','/package-lock.json','/tests/browser/r0.spec.mjs'])expect((await request.get(path)).status()).toBe(404);
 expect(errors).toEqual([]);expect(external).toEqual([]);
});
