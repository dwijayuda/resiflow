import {LIMIT,W,H,evidence,placement,manifest} from './core.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
// All runtime assets are bundled or copied from the installed, pinned packages.
let pPromise;
async function pdfjs(){return pPromise??=(async()=>{const p=await import('pdfjs-dist/legacy/build/pdf.mjs');p.GlobalWorkerOptions.workerSrc=workerUrl;return p;})().catch(e=>{pPromise=null;throw e;});}
function pdfLib(){return import('pdf-lib');}
function zxing(){return import('@zxing/library');}
const fontBase=new URL(import.meta.env.BASE_URL+'pdf-assets/',location.origin).href;
async function closePdf(doc){await doc.loadingTask.destroy();}
async function openPdf(bytes){const p=await pdfjs();const task=p.getDocument({data:new Uint8Array(bytes.slice(0)),isEvalSupported:false,enableScripting:false,enableXfa:false,useWasm:false,disableFontFace:true,useSystemFonts:true,maxImageSize:16000000,stopAtErrors:true,standardFontDataUrl:fontBase+'standard_fonts/',cMapUrl:fontBase+'cmaps/',cMapPacked:true});try{const doc=await task.promise;if(doc.numPages<1||doc.numPages>LIMIT.pages){throw Error('PDF melebihi batas '+LIMIT.pages+' halaman.');}return doc;}catch(e){await task.destroy().catch(()=>{});throw e;}}
let detectorPromise;
async function detector(){return detectorPromise??=(async()=>{try{if(!globalThis.BarcodeDetector)return null;const f=await BarcodeDetector.getSupportedFormats();const formats=['code_128','code_39','code_93','itf','qr_code','data_matrix','ean_13','ean_8','codabar'].filter(x=>f.includes(x));return formats.length?new BarcodeDetector({formats}):null;}catch{return null;}})();}
async function decodeCanvas(c){
 let v=[];const d=await detector();if(d)try{v=(await d.detect(c)).map(x=>x.rawValue);}catch{}if(v.length)return v;
 const z=await zxing();if(!z.MultiFormatReader||!z.RGBLuminanceSource)throw Error('Decoder barcode tidak kompatibel.');
 const hints=new Map([[z.DecodeHintType.TRY_HARDER,true]]);
 function decodePixels(canvas){
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Kanvas barcode tidak tersedia.');
  const {data}=ctx.getImageData(0,0,canvas.width,canvas.height),gray=new Uint8ClampedArray(canvas.width*canvas.height);
  for(let i=0,j=0;i<data.length;i+=4,j++){const a=data[i+3]/255;gray[j]=Math.round(((data[i]+2*data[i+1]+data[i+2])/4)*a+255*(1-a));}
  const reader=new z.MultiFormatReader();
  try{const bm=new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(gray,canvas.width,canvas.height)));return [reader.decode(bm,hints).getText()];}
  catch(e){if([z.NotFoundException,z.ChecksumException,z.FormatException].some(T=>typeof T==='function'&&e instanceof T))return [];throw e;}finally{reader.reset();}
 }
 v=decodePixels(c);if(v.length)return v;
 // Retry smaller full-page image to reduce rasterization seams and oversampling.
 const factor=Math.min(1,900/Math.max(c.width,c.height));if(factor===1)return [];
 const reduced=document.createElement('canvas');reduced.width=Math.max(1,Math.round(c.width*factor));reduced.height=Math.max(1,Math.round(c.height*factor));
 try{const ctx=reduced.getContext('2d',{willReadFrequently:true});ctx.fillStyle='white';ctx.fillRect(0,0,reduced.width,reduced.height);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(c,0,0,reduced.width,reduced.height);return decodePixels(reduced);}
 finally{reduced.width=0;reduced.height=0;}
}
async function renderPage(pg,max=1800){const p=pg.getViewport({scale:1});const scale=Math.min(max/Math.max(p.width,p.height),4);if(!Number.isFinite(scale)||scale<=0)throw Error('Dimensi PDF tidak valid');const vp=pg.getViewport({scale});const c=document.createElement('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);await pg.render({canvas:c,canvasContext:c.getContext('2d',{willReadFrequently:true}),viewport:vp,background:'rgb(255,255,255)'}).promise;return c;}
function textLines(items){const rows=[];for(const i of items){if(typeof i.str!=='string'||!i.transform)continue;const [,,,,x,y]=i.transform;let row=rows.find(r=>Math.abs(r.y-y)<2.5);if(!row){row={y,parts:[]};rows.push(row);}row.parts.push({x,s:i.str});}return rows.sort((a,b)=>b.y-a.y).map(r=>r.parts.sort((a,b)=>a.x-b.x).map(x=>x.s).join(' '));}
async function inspect(bytes,progress=()=>{}){const doc=await openPdf(bytes);const result=[];try{for(let i=1;i<=doc.numPages;i++){progress(i,doc.numPages);const pg=await doc.getPage(i);let c;try{const tc=await pg.getTextContent(),vp=pg.getViewport({scale:1});const lines=textLines(tc.items);c=await renderPage(pg);let barcodes=[],decodeError='';try{barcodes=await decodeCanvas(c);}catch(e){decodeError=e.message||'Decoder gagal';}const ev=evidence(lines,barcodes);const mm=[vp.width*25.4/72,vp.height*25.4/72];const layoutOK=Math.abs(mm[0]-100)<=3&&Math.abs(mm[1]-150)<=3;result.push({...ev,layoutOK,mm,decodeError});}finally{if(c){c.width=0;c.height=0;}pg.cleanup();}}return result;}finally{await closePdf(doc);}}
async function preview(bytes,index){const doc=await openPdf(bytes);try{const pg=await doc.getPage(index+1);return await renderPage(pg,1200);}finally{await closePdf(doc);}}
async function generate(labels,getBytes,progress=()=>{}){if(!labels.length)throw Error('Tidak ada label dipilih.');const lib=await pdfLib(),out=await lib.PDFDocument.create(),cache=new Map(),entries=manifest(labels);let n=0;for(const l of labels){if(!cache.has(l.docId)){const bytes=await getBytes(l.docId);if(!bytes)throw Error('PDF sumber tidak ditemukan: '+l.code);cache.set(l.docId,await lib.PDFDocument.load(bytes));}const src=cache.get(l.docId);for(const pi of l.pages){if(!Number.isInteger(pi)||pi<0||pi>=src.getPageCount())throw Error('Halaman sumber tidak valid: '+l.code);const source=src.getPage(pi),p=placement(source.getCropBox(),source.getRotation().angle,l.crops[pi]);const ep=await out.embedPage(source,p.box);const page=out.addPage([W,H]);page.drawPage(ep,{x:p.x,y:p.y,width:p.width,height:p.height,rotate:lib.degrees(p.angle)});progress(++n);}}
 const bytes=await out.save();const check=await lib.PDFDocument.load(bytes);if(check.getPageCount()!==n||entries.reduce((s,e)=>s+e.pages.length,0)!==n||check.getPages().some(p=>Math.abs(p.getWidth()-W)>.01||Math.abs(p.getHeight()-H)>.01))throw Error('Validasi keluaran PDF gagal.');return {bytes,entries};}
export {pdfjs,pdfLib,zxing,openPdf,closePdf,decodeCanvas,renderPage,inspect,preview,generate};
