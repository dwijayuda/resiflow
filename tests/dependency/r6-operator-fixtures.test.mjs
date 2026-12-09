import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
test('R6 operator fixture kit produces three marked synthetic pages, complete identities and a valid SHA-256 manifest',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'resiflow-r6-kit-'));
 try{
  execFileSync(process.execPath,[fileURLToPath(new URL('../../scripts/make-r6-operator-fixtures.mjs',import.meta.url)),dir],{encoding:'utf8',timeout:30000});
  assert.deepEqual((await readdir(dir)).sort(),['SHA256.txt','latihan-komponen.pdf','pdf-rusak.pdf']);
  const bytes=await readFile(join(dir,'latihan-komponen.pdf')),digest=createHash('sha256').update(bytes).digest('hex');
  assert.equal(await readFile(join(dir,'SHA256.txt'),'utf8'),digest+'  latihan-komponen.pdf\n');
  const task=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useWasm:false,stopAtErrors:true});
  try{
   const doc=await task.promise;assert.equal(doc.numPages,3);
   for(const [i,code,part] of [[1,'SPXID8100000000','A: 1/1'],[2,'SPXID8100000001','B: 1/2'],[3,'SPXID8100000001','B: 2/2']]){
    const page=await doc.getPage(i),text=(await page.getTextContent()).items.map(x=>x.str??'').join(' ');
    assert.ok(text.includes('LATIHAN - JANGAN DIKIRIM'));assert.ok(text.includes('No Resi: '+code));assert.ok(text.includes('Komponen '+part));
    assert.ok(Math.abs(page.getViewport({scale:1}).width*25.4/72-100)<0.01);assert.ok(Math.abs(page.getViewport({scale:1}).height*25.4/72-150)<0.01);page.cleanup();
   }
  }finally{await task.destroy();}
  const bad=getDocument({data:new Uint8Array(await readFile(join(dir,'pdf-rusak.pdf'))),isEvalSupported:false,useWasm:false,stopAtErrors:true});
  try{await assert.rejects(bad.promise);}finally{await bad.destroy();}
 }finally{await rm(dir,{recursive:true,force:true});}
});
