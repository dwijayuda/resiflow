import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {getDocument,version} from 'pdfjs-dist/legacy/build/pdf.mjs';
test('real pinned PDF.js reproduces obsolete document destroy and supports loading-task cleanup',async()=>{
 assert.equal(version,'6.5.438');
 const src=await PDFDocument.create();src.addPage([283.46,425.20]);
 const task=getDocument({data:await src.save(),isEvalSupported:false,useWasm:false,stopAtErrors:true});
 try{
  const doc=await task.promise;assert.equal(doc.numPages,1);
  assert.throws(()=>doc.destroy(),TypeError);assert.equal(doc.loadingTask,task);
  const page=await doc.getPage(1);assert.ok(page.getViewport({scale:1}).width>0);page.cleanup();
 }finally{await task.destroy();}
});
