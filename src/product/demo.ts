import {freshWorkspace,type Bundle} from '../workspace/format';
import {appendPdf} from '../workspace/migration';
import {newBatch} from '../domain/reference';
import {pdfLib,zxing} from '../pdf.mjs';
export const DEMO_DATABASE='resiflow-r6-demo-v1';
export const DEMO_CODES=['SPXID8100000000','SPXID8100000001'] as const;
// Only fictitious labels. The normal parser, manual classification and all print guards still apply.
export async function makeDemoBundle():Promise<Bundle>{
 const [lib,z]=await Promise.all([pdfLib(),zxing()]),d=await lib.PDFDocument.create(),font=await d.embedFont(lib.StandardFonts.Helvetica),W=100/25.4*72,H=150/25.4*72;
 for(const code of DEMO_CODES){
  const p=d.addPage([W,H]);p.drawText('DEMO - BUKAN LABEL PENGIRIMAN',{x:15,y:H-25,size:11,font});p.drawText('No Resi: '+code,{x:15,y:H-50,size:11,font});p.drawText('Data latihan sintetis. Jangan dikirim.',{x:15,y:32,size:10,font});
  const m=new z.QRCodeWriter().encode(code,z.BarcodeFormat.QR_CODE,1,1,new Map()),w=m.getWidth(),h=m.getHeight(),scale=116/Math.max(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(m.get(x,y))p.drawRectangle({x:70+x*scale,y:190+(h-1-y)*scale,width:scale,height:scale,color:lib.rgb(0,0,0)});
 }
 const b:Bundle={workspace:freshWorkspace('DEMO - latihan resi'),blobs:[]},batch=newBatch(crypto.randomUUID());b.workspace.snapshot.batches.push(batch);
 await appendPdf(b,batch.id,'DEMO-sintetis.pdf',new Uint8Array(await d.save()));return b;
}
