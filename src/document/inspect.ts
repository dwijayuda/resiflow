import {openPdf,closePdf,renderPage,decodeCanvas} from '../pdf.mjs';
import {GRID,type Rect} from '../domain/reference';
import {textCandidates,suggestion,type CandidateEvidence} from './classification';
export type Inspection=CandidateEvidence&{page:number;rotation:number;widthMm:number;heightMm:number;preview:string;proposed:string|null;complete:false};
function crop(c:HTMLCanvasElement,r:Rect){
 const x=Math.floor(c.width*r[0]/GRID),y=Math.floor(c.height*r[1]/GRID),right=Math.ceil(c.width*r[2]/GRID),bottom=Math.ceil(c.height*r[3]/GRID);
 const out=document.createElement('canvas');out.width=Math.max(1,right-x);out.height=Math.max(1,bottom-y);
 const ctx=out.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas tidak tersedia');
 ctx.fillStyle='white';ctx.fillRect(0,0,out.width,out.height);ctx.drawImage(c,x,y,out.width,out.height,0,0,out.width,out.height);return out;
}
function inside(x:number,y:number,r:Rect){return x>=r[0]&&x<r[2]&&y>=r[1]&&y<r[3];}
export async function inspectRegion(bytes:Uint8Array,page:number,rect:Rect):Promise<Inspection>{
 const doc=await openPdf(bytes);let canvas:HTMLCanvasElement|undefined,region:HTMLCanvasElement|undefined;
 try{
  if(!Number.isInteger(page)||page<0||page>=doc.numPages)throw Error('Halaman tidak valid');
  const p=await doc.getPage(page+1);
  try{
   const vp=p.getViewport({scale:1}),tc=await p.getTextContent();
   // Use PDF.js viewport for rotation and crop translation. Anchor placement is a
   // suggestion only: items spanning a boundary may need manual inspection.
   const text=new Set<string>(),decoded=new Set<string>(),errors:string[]=[];
   for(const item of tc.items){if(!('str'in item))continue;
    const [x,y]=vp.convertToViewportPoint(item.transform[4],item.transform[5]);
    if(inside(x*GRID/vp.width,y*GRID/vp.height,rect))for(const c of textCandidates(item.str))text.add(c);
   }
   canvas=await renderPage(p,1800);region=crop(canvas,rect);
   const tiles:Rect[]=[[0,0,GRID,GRID],[0,0,GRID,6000],[0,4000,GRID,GRID],[0,0,6000,GRID],[4000,0,GRID,GRID],[0,0,6000,6000],[4000,0,GRID,6000],[0,4000,6000,GRID],[4000,4000,GRID,GRID]];
   // Bounded overlapping search; decoder can miss additional symbols. No complete=true.
   for(const t of tiles){
    const sub=crop(region,t);
    try{for(const value of await decodeCanvas(sub))if(typeof value==='string'&&value.length<=500)decoded.add(value);}
    catch{errors.push('Sebagian pembacaan barcode gagal');}
    finally{sub.width=0;sub.height=0;}
   }
   const e={text:[...text],decoded:[...decoded],errors};
   return {...e,page,rotation:p.rotate,widthMm:vp.width*25.4/72,heightMm:vp.height*25.4/72,preview:region.toDataURL('image/png'),proposed:suggestion(e),complete:false};
  }finally{p.cleanup();}
 }finally{if(canvas){canvas.width=0;canvas.height=0;}if(region){region.width=0;region.height=0;}await closePdf(doc);}
}
