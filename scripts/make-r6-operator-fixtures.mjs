// Local synthetic fixture generator; output never enters dist or public.
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {QRCodeWriter,BarcodeFormat} from '@zxing/library';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=process.argv[2]?pathToFileURL(resolve(process.argv[2])+'/'):new URL('../r6-operator-fixtures/',import.meta.url);
await mkdir(dir,{recursive:true});
const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),W=100/25.4*72,H=150/25.4*72;
const date=new Date('2026-01-01T00:00:00Z');pdf.setCreationDate(date);pdf.setModificationDate(date);pdf.setTitle('ResiFlow synthetic training only');
for(const [code,part] of [['SPXID8100000000','A: 1/1'],['SPXID8100000001','B: 1/2'],['SPXID8100000001','B: 2/2']]){
 const p=pdf.addPage([W,H]);p.drawText('LATIHAN - JANGAN DIKIRIM',{x:15,y:H-25,size:12,font});p.drawText('No Resi: '+code,{x:15,y:H-50,size:11,font});p.drawText('Komponen '+part,{x:15,y:H-70,size:10,font});p.drawText('Tidak ada alamat atau data pelanggan.',{x:15,y:28,size:9,font});
 const m=new QRCodeWriter().encode(code,BarcodeFormat.QR_CODE,1,1,new Map()),w=m.getWidth(),h=m.getHeight(),scale=116/Math.max(w,h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(m.get(x,y))p.drawRectangle({x:70+x*scale,y:190+(h-1-y)*scale,width:scale,height:scale,color:rgb(0,0,0)});
}
const bytes=await pdf.save();await writeFile(new URL('latihan-komponen.pdf',dir),bytes);await writeFile(new URL('pdf-rusak.pdf',dir),'SYNTHETIC INVALID PDF');const digest=createHash('sha256').update(bytes).digest('hex');await writeFile(new URL('SHA256.txt',dir),digest+'  latihan-komponen.pdf\n');console.log('R6 synthetic fixture SHA256 '+digest);
