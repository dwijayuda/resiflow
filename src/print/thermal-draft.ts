import {PDFDocument,degrees} from 'pdf-lib';
import {openPdf,closePdf} from '../pdf.mjs';
import {placement,W,H} from '../core.mjs';
import {sourcePlan,type SourcePage} from './source-plan';
import {assert,digest,MAX_ENTRY,type Bundle} from '../workspace/format';
import {GRID,type Batch} from '../domain/reference';
import {inspectRegions,type Inspection} from '../document/inspect';
export const MAX_DRAFT_COMPONENTS=24;
export type ThermalReview={source:SourcePage;sourcePreview:string;outputPreview:string};
export type ThermalDraft={bytes:Uint8Array;hash:string;reviews:ThermalReview[]};
// R5 draft candidate only. The bounded decoder checks are not a proof of all
// required content. Do not publish bytes or issue a domain generate command yet.
function checkBarcode(e:Inspection,code:string){
 const values=[...new Set(e.decoded.map(x=>x.trim().toUpperCase()))];
 assert(e.errors.length===0&&values.length===1&&values[0]===code,'Barcode sumber/keluaran tidak cocok atau tidak unik');
 assert(e.text.every(x=>x===code),'Teks identitas berbeda');
}
export async function prepareThermalDraft(bundle:Bundle,batch:Batch,jobId:string):Promise<ThermalDraft>{
 const plan=sourcePlan(batch,jobId);
 assert(plan.length<=MAX_DRAFT_COMPONENTS,'Maksimal 24 komponen per draf');
 const byHash=new Map<string,SourcePage[]>();
 for(const entry of plan){const entries=byHash.get(entry.hash)??[];entries.push(entry);byHash.set(entry.hash,entries);}
 const output=await PDFDocument.create(),sourceEvidence=new Map<string,Inspection>(),sourceDocs=new Map<string,PDFDocument>();
 // Establish source evidence and geometry with actual installed PDF.js.
 for(const [hash,entries] of byHash){
  const stored=bundle.blobs.find(x=>x.sha256===hash);assert(stored&&stored.bytes.length<=MAX_ENTRY&&await digest(stored.bytes)===hash,'PDF sumber hilang/rusak');
  const original=await PDFDocument.load(stored.bytes),doc=await openPdf(stored.bytes);
  try{
   const meta=batch.documents.find(d=>d.hash===hash);
   assert(meta&&original.getPageCount()===meta.pageCount&&doc.numPages===meta.pageCount,'Jumlah halaman sumber berubah');
   for(const index of new Set(entries.map(e=>e.sourcePage))){
    const pg=await doc.getPage(index+1),src=original.getPage(index);
    try{
     const media=src.getMediaBox(),crop=src.getCropBox();
     const actual=[Math.max(media.x,crop.x),Math.max(media.y,crop.y),Math.min(media.x+media.width,crop.x+crop.width),Math.min(media.y+media.height,crop.y+crop.height)];
     assert(pg.userUnit===1&&actual.every((v,i)=>Number.isFinite(v)&&Math.abs(v-pg.view[i])<0.00001)&&actual[0]===crop.x&&actual[1]===crop.y&&Math.abs(actual[2]-(crop.x+crop.width))<0.00001&&Math.abs(actual[3]-(crop.y+crop.height))<0.00001,'CropBox/UserUnit tidak didukung');
     assert(((src.getRotation().angle%360)+360)%360===pg.rotate,'Rotasi sumber tidak cocok');
     assert((await pg.getAnnotations({intent:'display'})).length===0&&(await pg.getAnnotations({intent:'print'})).length===0,'Anotasi/formulir belum didukung');
    }finally{pg.cleanup();}
   }
  }finally{await closePdf(doc);}
  sourceDocs.set(hash,original);
  const evidence=await inspectRegions(stored.bytes,entries.map(e=>({id:e.region,page:e.sourcePage,rect:e.rect})),{preview:true});
  for(const entry of entries){const e=evidence.get(entry.region);assert(e,'Pemeriksaan sumber tidak lengkap');checkBarcode(e,entry.identity.code);sourceEvidence.set(entry.region,e);}
 }
 for(const entry of plan){
  const src=sourceDocs.get(entry.hash)!.getPage(entry.sourcePage),r=entry.rect;
  const pos=placement(src.getCropBox(),src.getRotation().angle,[r[0]/GRID,r[1]/GRID,1-r[2]/GRID,1-r[3]/GRID]);
  const embed=await output.embedPage(src,pos.box,[1,0,0,1,-pos.box.left,-pos.box.bottom]);
  const page=output.addPage([W,H]);page.drawPage(embed,{x:pos.x,y:pos.y,width:pos.width,height:pos.height,rotate:degrees(pos.angle)});
 }
 const bytes=await output.save();assert(bytes.length>0&&bytes.length<=MAX_ENTRY,'PDF keluaran di luar batas');
 const reopened=await PDFDocument.load(bytes);assert(reopened.getPageCount()===plan.length&&reopened.getPages().every(p=>Math.abs(p.getWidth()-W)<0.01&&Math.abs(p.getHeight()-H)<0.01),'Ukuran/jumlah keluaran tidak cocok');
 const verified=await inspectRegions(bytes,plan.map(e=>({id:e.region,page:e.outputPage-1,rect:[0,0,GRID,GRID]})),{preview:true});
 const reviews=plan.map(source=>{
  const a=sourceEvidence.get(source.region),z=verified.get(source.region);
  assert(a&&z&&Math.abs(z.widthMm-100)<0.01&&Math.abs(z.heightMm-150)<0.01,'Pemeriksaan keluaran tidak lengkap');
  checkBarcode(z,source.identity.code);
  assert(JSON.stringify([...a.text].sort())===JSON.stringify([...z.text].sort()),'Kandidat teks keluaran berubah');
  return {source,sourcePreview:a.preview,outputPreview:z.preview};
 });
 return {bytes,hash:await digest(bytes),reviews};
}
