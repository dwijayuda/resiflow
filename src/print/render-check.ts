import {openPdf,decodeCanvas} from '../pdf.mjs';
import {W,H} from '../core.mjs';
import {GRID,type Rect} from '../domain/reference';
import {assert} from '../workspace/format';
type Page=Awaited<ReturnType<Awaited<ReturnType<typeof openPdf>>['getPage']>>;
export const CHECK_DPIS=[203,300] as const;
export function releaseCanvas(c:HTMLCanvasElement){c.width=0;c.height=0;}
// Render the reviewed displayed-page rectangle directly into a white thermal sheet.
// The source transform is independent of the pdf-lib embedding placement.
export async function renderSheet(pg:Page,rect:Rect,dpi:number){
 const base=pg.getViewport({scale:1}),rw=base.width*(rect[2]-rect[0])/GRID,rh=base.height*(rect[3]-rect[1])/GRID;
 assert(Number.isFinite(rw)&&Number.isFinite(rh)&&rw>0&&rh>0,'Dimensi wilayah tidak valid');
 const px=dpi/72,fit=Math.min(W/rw,H/rh),vp=pg.getViewport({scale:fit*px});
 assert(Number.isFinite(vp.width)&&Number.isFinite(vp.height)&&vp.width<=20000&&vp.height<=20000,'Wilayah terlalu kecil untuk render aman');
 const w=rw*fit*px,h=rh*fit*px,x=(W*px-w)/2,y=(H*px-h)/2;
 const c=document.createElement('canvas');c.width=Math.ceil(W*px);c.height=Math.ceil(H*px);
 const ctx=c.getContext('2d',{willReadFrequently:true});assert(ctx,'Canvas tidak tersedia');
 const full=document.createElement('canvas');full.width=Math.ceil(vp.width);full.height=Math.ceil(vp.height);
 try{
  assert(full.width*full.height<=16000000,'Halaman sumber terlalu besar untuk pemeriksaan termal');
  const fc=full.getContext('2d',{willReadFrequently:true});assert(fc,'Canvas sumber tidak tersedia');
  await pg.render({canvas:full,canvasContext:fc,viewport:vp,background:'rgb(255,255,255)'}).promise;
  ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
  ctx.drawImage(full,vp.width*rect[0]/GRID,vp.height*rect[1]/GRID,w,h,x,y,w,h);
  return c;
 }catch(e){releaseCanvas(c);throw e;}finally{releaseCanvas(full);}
}
export async function requireBarcode(c:HTMLCanvasElement,code:string){
 const decoded=new Set<string>((await decodeCanvas(c)).map((v:string)=>v.trim().toUpperCase()));
 // ZXing can miss oversampled QR finder patterns. Retry a bounded set of
 // downsampled versions of the actual rendered sheet, never source metadata.
 if(decoded.size===0){for(const max of [1200,750,600]){if(Math.max(c.width,c.height)<=max)continue;const small=document.createElement('canvas'),scale=max/Math.max(c.width,c.height);small.width=Math.round(c.width*scale);small.height=Math.round(c.height*scale);try{const ctx=small.getContext('2d',{willReadFrequently:true});assert(ctx,'Canvas tidak tersedia');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(c,0,0,small.width,small.height);for(const v of await decodeCanvas(small))decoded.add(v.trim().toUpperCase());}finally{releaseCanvas(small);}if(decoded.size)break;}}
 const values=[...decoded];
 assert(values.length===1&&values[0]===code,'Barcode tidak terbaca/cocok pada resolusi termal');
}
export function grayPixels(c:HTMLCanvasElement){
 const ctx=c.getContext('2d',{willReadFrequently:true});assert(ctx,'Canvas tidak tersedia');
 const rgba=ctx.getImageData(0,0,c.width,c.height).data,a=new Uint8Array(c.width*c.height);
 for(let i=0,j=0;j<a.length;i+=4,j++)a[j]=Math.round((rgba[i]+2*rgba[i+1]+rgba[i+2])/4);
 return a;
}
// Conservative rendered-content predictor; tolerates subpixel anti-aliasing and PNG scaling.
// A tile-level bound catches localized differences that a whole-page mean can hide.
export function compareSheet(expected:Uint8Array,actual:Uint8Array,w:number,h:number){
 assert(expected.length===w*h&&actual.length===w*h,'Ukuran render berbeda');
 let sum=0,strong=0;const tiles=Array.from({length:100},()=>({delta:0,count:0}));
 for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
  const diff=Math.abs(expected[i]-actual[i]);sum+=diff;if(diff>64)strong++;
  const t=tiles[Math.min(9,Math.floor(y*10/h))*10+Math.min(9,Math.floor(x*10/w))];t.delta+=diff;t.count++;
 }
 assert(sum/actual.length<=3&&strong/actual.length<=0.025&&tiles.every(t=>t.delta/t.count<=20),'Perbedaan visual keluaran melebihi batas; periksa sumber');
}
