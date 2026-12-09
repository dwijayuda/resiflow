// Bounded per-session inspection. These are engineering limits, not claims of hard real-time containment.
import {pdfjs,decodeCanvas} from '../pdf.mjs';
import {GRID,type Rect,type Region} from '../domain/reference';
import {textCandidates,type CandidateEvidence} from './classification';
import {assessProfile} from './profiles';
export const REVIEW_LIMITS={regions:24,pages:24,pixels:3240000,textItems:20000,textChars:2000000,candidates:128,sourceBytes:50*1024*1024,timeoutMs:90000} as const;
export type Inspection=CandidateEvidence&{page:number;rotation:number;widthMm:number;heightMm:number;preview:string;proposed:string|null;complete:false};
export type ReviewTarget=Pick<Region,'id'|'page'|'rect'>;
const fontBase=new URL(import.meta.env.BASE_URL+'pdf-assets/',location.origin).href;
function check(v:unknown,m:string):asserts v{if(!v)throw Error(m);}
function crop(c:HTMLCanvasElement,r:Rect){
 const x=Math.floor(c.width*r[0]/GRID),y=Math.floor(c.height*r[1]/GRID),right=Math.ceil(c.width*r[2]/GRID),bottom=Math.ceil(c.height*r[3]/GRID);
 const out=document.createElement('canvas');out.width=Math.max(1,right-x);out.height=Math.max(1,bottom-y);
 const ctx=out.getContext('2d',{willReadFrequently:true});check(ctx,'Canvas tidak tersedia');
 ctx.fillStyle='white';ctx.fillRect(0,0,out.width,out.height);ctx.drawImage(c,x,y,out.width,out.height,0,0,out.width,out.height);return out;
}
function release(c:HTMLCanvasElement|undefined){if(c){c.width=0;c.height=0;}}
function inside(x:number,y:number,r:Rect){return x>=r[0]&&x<r[2]&&y>=r[1]&&y<r[3];}
const tiles:Rect[]=[[0,0,GRID,GRID],[0,0,GRID,6000],[0,4000,GRID,GRID],[0,0,6000,GRID],[4000,0,GRID,GRID],[0,0,6000,6000],[4000,0,GRID,6000],[0,4000,6000,GRID],[4000,4000,GRID,GRID]];
export function validateTargets(targets:ReviewTarget[]){
 check(targets.length>0&&targets.length<=REVIEW_LIMITS.regions,'Maksimal 24 wilayah per pemeriksaan');
 const ids=new Set<string>();
 for(const t of targets){
  check(typeof t.id==='string'&&t.id.length>0&&t.id.length<=500&&!ids.has(t.id),'ID wilayah tidak valid/duplikat');ids.add(t.id);
  check(Number.isInteger(t.page)&&t.page>=0&&t.page<500,'Halaman tidak valid');
  const r=t.rect;check(r.length===4&&r.every(n=>Number.isInteger(n)&&n>=0&&n<=GRID)&&r[0]<r[2]&&r[1]<r[3],'Koordinat wilayah tidak valid');
 }
}
let activeInspection=false;
export async function inspectRegions(bytes:Uint8Array,targets:ReviewTarget[],options:{preview?:boolean;signal?:AbortSignal;onProgress?:(done:number,total:number)=>void}={}):Promise<Map<string,Inspection>>{
 validateTargets(targets);check(bytes.length>0&&bytes.length<=REVIEW_LIMITS.sourceBytes,'Ukuran PDF di luar batas');check(!activeInspection,'Pemeriksaan lain sedang berjalan');activeInspection=true;
 const signal=options.signal,controller=new AbortController(),deadline=performance.now()+REVIEW_LIMITS.timeoutMs;
 const relay=()=>controller.abort(signal?.reason??Error('Pemeriksaan dibatalkan'));
 signal?.addEventListener('abort',relay,{once:true});if(signal?.aborted)relay();
 const timer=setTimeout(()=>controller.abort(Error('Batas waktu pemeriksaan tercapai')),REVIEW_LIMITS.timeoutMs);
 const guard=()=>{if(performance.now()>=deadline&&!controller.signal.aborted)controller.abort(Error('Batas waktu pemeriksaan tercapai'));if(controller.signal.aborted)throw controller.signal.reason;};
 let task:ReturnType<Awaited<ReturnType<typeof pdfjs>>['getDocument']>|undefined;
 let stopTask:Promise<unknown>|undefined;
 const stop=()=>{if(task&&!stopTask)stopTask=task.destroy().catch(()=>{});};
 controller.signal.addEventListener('abort',stop,{once:true});
 // Only successful complete chunks return; cancellation never persists partial classifications.
 try{
  guard();const api=await pdfjs();guard();
  task=api.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,enableScripting:false,enableXfa:false,useWasm:false,disableFontFace:true,useSystemFonts:true,maxImageSize:16000000,stopAtErrors:true,standardFontDataUrl:fontBase+'standard_fonts/',cMapUrl:fontBase+'cmaps/',cMapPacked:true});
  const doc=await task.promise;guard();check(doc.numPages>=1&&doc.numPages<=500,'Jumlah halaman di luar batas');
  const groups=new Map<number,ReviewTarget[]>(),results=new Map<string,Inspection>();
  for(const t of targets){check(t.page<doc.numPages,'Halaman tidak tersedia');const ts=groups.get(t.page)??[];ts.push(t);groups.set(t.page,ts);}
  for(const [index,ts] of groups){
   guard();const p=await doc.getPage(index+1);let canvas:HTMLCanvasElement|undefined;
   try{
    const vp=p.getViewport({scale:1});check(Number.isFinite(vp.width)&&Number.isFinite(vp.height)&&vp.width>0&&vp.height>0,'Dimensi PDF tidak valid');
    const perRegion=new Map(ts.map(t=>[t.id,new Set<string>()])),reader=p.streamTextContent().getReader();let n=0,chars=0;
    try{
     while(true){guard();const chunk=await reader.read();if(chunk.done)break;
      for(const item of chunk.value.items){guard();if(!('str'in item))continue;
       n++;chars+=item.str.length;check(n<=REVIEW_LIMITS.textItems&&chars<=REVIEW_LIMITS.textChars,'Batas ekstraksi teks tercapai');
       const candidates=textCandidates(item.str);if(!candidates.length)continue;
       const [x,y]=vp.convertToViewportPoint(item.transform[4],item.transform[5]);
       for(const t of ts)if(inside(x*GRID/vp.width,y*GRID/vp.height,t.rect)){const found=perRegion.get(t.id)!;for(const c of candidates){found.add(c);check(found.size<=REVIEW_LIMITS.candidates,'Terlalu banyak kandidat teks');}}
      }
     }
    }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    guard();const scale=Math.min(1800/Math.max(vp.width,vp.height),4),renderVP=p.getViewport({scale});canvas=document.createElement('canvas');canvas.width=Math.ceil(renderVP.width);canvas.height=Math.ceil(renderVP.height);
    check(canvas.width>0&&canvas.height>0&&canvas.width*canvas.height<=REVIEW_LIMITS.pixels,'Batas piksel halaman tercapai');
    const render=p.render({canvas,canvasContext:canvas.getContext('2d',{willReadFrequently:true})!,viewport:renderVP,background:'rgb(255,255,255)'});
    const cancelRender=()=>render.cancel();controller.signal.addEventListener('abort',cancelRender,{once:true});
    try{await render.promise;}finally{controller.signal.removeEventListener('abort',cancelRender);}
    for(const t of ts){
     guard();const region=crop(canvas,t.rect),decoded=new Set<string>(),errors:string[]=[];
     try{
      for(const tile of tiles){
       guard();const sub=crop(region,tile);
       try{
        const values=await decodeCanvas(sub);
        for(const value of values){if(typeof value!=='string'||value.length>500){errors.push('Barcode di luar batas');continue;}decoded.add(value);check(decoded.size<=REVIEW_LIMITS.candidates,'Terlalu banyak barcode');}
       }catch(e){if(controller.signal.aborted)throw e;errors.push('Sebagian pembacaan barcode gagal');}
       finally{release(sub);}
      }
      guard();const e={text:[...perRegion.get(t.id)!],decoded:[...decoded].slice(0,REVIEW_LIMITS.candidates),errors};
      results.set(t.id,{...e,page:index,rotation:p.rotate,widthMm:vp.width*25.4/72,heightMm:vp.height*25.4/72,preview:options.preview?region.toDataURL('image/png'):'',proposed:assessProfile(e).identity?.code??null,complete:false});
      options.onProgress?.(results.size,targets.length);
     }finally{release(region);}
    }
   }finally{release(canvas);p.cleanup();}
  }
  guard();return results;
 }finally{
  clearTimeout(timer);signal?.removeEventListener('abort',relay);controller.signal.removeEventListener('abort',stop);stop();try{await stopTask;}finally{activeInspection=false;}
 }
}
export async function inspectRegion(bytes:Uint8Array,page:number,rect:Rect,signal?:AbortSignal):Promise<Inspection>{
 return (await inspectRegions(bytes,[{id:'single',page,rect}],{preview:true,signal})).get('single')!;
}
