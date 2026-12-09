import {assert,digest,freshWorkspace,MAX_ARCHIVE,MAX_ENTRY,validateBundle,isHash,type Bundle} from './format';
import {newBatch,transition,GRID,type Batch,type Document} from '../domain/reference';
import {pdfjs} from '../pdf.mjs';
import workerAsset from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
// Warm processing assets in memory for this open page. No persistent app cache or service worker in R2.
let warm:Promise<{api:Awaited<ReturnType<typeof pdfjs>>;script:Blob}>|undefined;
export function prepareWorkspaceParser(){
 return warm??=Promise.all([pdfjs(),fetch(workerAsset).then(async response=>{assert(response.ok,'PDF worker unavailable');return new Blob([await response.arrayBuffer()],{type:'text/javascript'});})]).then(([api,script])=>({api,script})).catch(e=>{warm=undefined;throw e;});
}
export async function pageCount(bytes:Uint8Array){
 const {api,script}=await prepareWorkspaceParser(),url=URL.createObjectURL(script);
 let port:Worker|undefined,worker:InstanceType<typeof api.PDFWorker>|undefined,task:ReturnType<typeof api.getDocument>|undefined;
 try{
  port=new Worker(url,{type:'module'});worker=new api.PDFWorker({port});
  task=api.getDocument({data:new Uint8Array(bytes),worker,isEvalSupported:false,enableScripting:false,enableXfa:false,useWasm:false,disableFontFace:true,useSystemFonts:true,maxImageSize:16000000,stopAtErrors:true});
  const doc=await task.promise;assert(doc.numPages>=1&&doc.numPages<=500,'PDF page limit');return doc.numPages;
 }finally{
  try{if(task)await task.destroy();}finally{worker?.destroy();port?.terminate();URL.revokeObjectURL(url);}
 }
}
export async function checkPdf(bytes:Uint8Array,pages:number){assert(await pageCount(bytes)===pages,'PDF page count mismatch');}
export async function appendPdf(bundle:Bundle,batchId:string,name:string,bytes:Uint8Array,expectedHash?:string,expectedPages?:number){
 assert(bytes.length>0&&bytes.length<=MAX_ENTRY,'PDF size');
 const hash=await digest(bytes);
 if(expectedHash!==undefined)assert(expectedHash===hash,'Legacy PDF checksum mismatch');
 const pages=await pageCount(bytes);
 if(expectedPages!==undefined)assert(expectedPages===pages,'Legacy PDF page count mismatch');
 const batch=bundle.workspace.snapshot.batches.find(b=>b.id===batchId);assert(batch,'batch missing');
 const document:Document={hash,pageCount:pages,regions:Array.from({length:pages},(_,page)=>({id:'page-'+page,page,rect:[0,0,GRID,GRID],kind:'unresolved'}))};
 const result=transition(batch,{batch:batchId,expectedRev:batch.rev,command:{kind:'import',document}});
 if(result.kind==='duplicate')return false;
 bundle.workspace.snapshot.batches=bundle.workspace.snapshot.batches.map(b=>b.id===batchId?result.next:b);
 if(!bundle.blobs.some(b=>b.sha256===hash)){bundle.blobs.push({sha256:hash,bytes:new Uint8Array(bytes)});bundle.workspace.sources.push({hash,name:name.slice(0,250)||hash+'.pdf'});}
 return true;
}
function base64(s:unknown){assert(typeof s==='string'&&s.length<=Math.ceil(MAX_ENTRY*4/3)+4&&/^[A-Za-z0-9+/]*={0,2}$/.test(s),'legacy base64 invalid');return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
function record(x:unknown):Record<string,unknown>{assert(x&&typeof x==='object'&&!Array.isArray(x),'legacy object');return x as Record<string,unknown>;}
function array(x:unknown,max:number):unknown[]{assert(Array.isArray(x)&&x.length<=max,'legacy array bound');return x;}
function text(x:unknown,max:number){assert(typeof x==='string'&&x.length>0&&x.length<=max,'legacy string');return x;}
type LegacySource={name:string;bytes:Uint8Array;hash?:string;pages?:number};
type LegacyGroup={sources:LegacySource[]};
async function fromGroups(groups:LegacyGroup[],format:'v1'|'v2',claims:string):Promise<Bundle>{
 assert(groups.length>0&&groups.length<=100&&claims.length<=4*1024*1024,'legacy metadata bound');
 const b:Bundle={workspace:freshWorkspace('Pulihan '+format),blobs:[]};b.workspace.legacy={format,claims};
 let size=0;for(const group of groups){const batch=newBatch(crypto.randomUUID());b.workspace.snapshot.batches.push(batch);
  for(const s of group.sources){size+=s.bytes.length;assert(size<=MAX_ARCHIVE-8*1024*1024,'legacy total size');await appendPdf(b,batch.id,s.name,s.bytes,s.hash,s.pages);}
 }
 await validateBundle(b);return b;
}
export async function migrateJSON(raw:string):Promise<Bundle>{
 assert(raw.length<=MAX_ARCHIVE,'legacy input size');const root=record(JSON.parse(raw));
 if(root.app==='resi-tracker'&&root.v===1){
  const files=array(root.files,1023).map(record),claims=JSON.stringify({items:root.items??[],files:files.map(({id,name})=>({id,name}))});
  return fromGroups([{sources:files.map(f=>({name:text(f.name,250),bytes:base64(f.b64)}))}],'v1',claims);
 }
 assert(root.app==='resiflow'&&root.v===2,'unsupported legacy format');
 const docs=new Map<string,Record<string,unknown>>();
 for(const d of array(root.documents,1023).map(record)){const k=JSON.stringify([text(d.batch,500),text(d.id,500)]);assert(!docs.has(k),'duplicate legacy document');docs.set(k,d);}
 const batches=array(root.batches,100).map(record);
 const groups=batches.map(b=>({sources:array(b.documents,1023).map(record).map(d=>{
  const k=JSON.stringify([text(b.id,500),text(d.id,500)]),source=docs.get(k);assert(source&&isHash(d.hash)&&Number.isInteger(d.pageCount),'legacy source reference');docs.delete(k);
  return {name:text(d.name,250),bytes:base64(source.b64),hash:d.hash,pages:d.pageCount as number};
 })}));
 assert(docs.size===0&&new Set(batches.map(b=>b.id)).size===batches.length,'extra or duplicate legacy source');
 return fromGroups(groups,'v2',JSON.stringify({batches}));
}
// Read existing v2 data in one readonly transaction; never modify it.
export async function migrateCurrentV2():Promise<Bundle>{
 assert(typeof indexedDB.databases==='function','Browser tidak dapat memeriksa database lama; gunakan cadangan JSON.');
 const databases=await indexedDB.databases();assert(databases.some(d=>d.name==='resiflow-v2'),'Tidak ada database lama.');
 const db=await new Promise<IDBDatabase>((res,rej)=>{const q=indexedDB.open('resiflow-v2');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);q.onupgradeneeded=()=>q.transaction?.abort();});
 try{
  const data=await new Promise<{batches:Record<string,unknown>[];groups:LegacyGroup[]}>((res,rej)=>{
   const t=db.transaction(['state','binary'],'readonly'),q=t.objectStore('state').get('root');let result:{batches:Record<string,unknown>[];groups:LegacyGroup[]},error:unknown;
   t.oncomplete=()=>res(result);t.onabort=()=>rej(error??t.error??Error('legacy read aborted'));
   q.onsuccess=()=>{try{const root=record(q.result),batches=array(root.batches,100).map(record);result={batches,groups:batches.map(()=>({sources:[]}))};
    for(const [i,b] of batches.entries())for(const d of array(b.documents,1023).map(record)){
     const id=text(b.id,500),docId=text(d.id,500),name=text(d.name,250),hash=d.hash,pages=d.pageCount;assert(isHash(hash)&&Number.isInteger(pages),'legacy document metadata');
     const get=t.objectStore('binary').get('doc/'+id+'/'+docId);get.onsuccess=()=>{try{const raw=get.result;assert(raw instanceof ArrayBuffer&&raw.byteLength<=MAX_ENTRY,'legacy missing source');result.groups[i].sources.push({name,bytes:new Uint8Array(raw),hash,pages:pages as number});}catch(e){error=e;t.abort();}};
    }
   }catch(e){error=e;t.abort();}};
  });
  return await fromGroups(data.groups,'v2',JSON.stringify({batches:data.batches}));
 }finally{db.close();}
}

/** Build an explicitly new review copy of source documents; never transfer operational assertions. */
export async function reReviewSources(input:Bundle):Promise<Bundle>{
 await validateBundle(input);
 const original=input.workspace,copy:Bundle={workspace:freshWorkspace(('Periksa ulang '+original.name).slice(0,150)),blobs:[]};
 // restoreCopy assigns a fresh ID and records this parent as source provenance.
 copy.workspace.snapshot.workspaceId=original.snapshot.workspaceId;
 copy.workspace.legacy=structuredClone(original.legacy);
 const sources=new Map(original.sources.map(s=>[s.hash,s.name])),blobs=new Map(input.blobs.map(b=>[b.sha256,b.bytes]));
 for(const prior of original.snapshot.batches){
  const next=newBatch(crypto.randomUUID());copy.workspace.snapshot.batches.push(next);
  for(const d of prior.documents){
   const bytes=blobs.get(d.hash),name=sources.get(d.hash);assert(bytes&&name,'Original source missing');
   await appendPdf(copy,next.id,name,bytes,d.hash,d.pageCount);
  }
 }
 await validateBundle(copy);return copy;
}

// R6: read the original v1 database directly, without ever opening the legacy writer.
// If enumeration is unavailable or data is malformed, leave the original untouched.
export async function migrateCurrentV1():Promise<Bundle>{
 assert(typeof indexedDB.databases==='function','Browser tidak dapat memeriksa database lama; gunakan cadangan JSON.');
 const list=await indexedDB.databases();assert(list.some(d=>d.name==='resi-app'),'Tidak ada database v1 lama.');
 const db=await new Promise<IDBDatabase>((res,rej)=>{const q=indexedDB.open('resi-app');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);q.onupgradeneeded=()=>q.transaction?.abort();});
 try{
  const data=await new Promise<{sources:LegacySource[];claims:string}>((res,rej)=>{
   const t=db.transaction(['files','resi'],'readonly'),files=t.objectStore('files'),items=t.objectStore('resi');let sources:LegacySource[]=[],names:{id:string;name:string}[]=[],claims:unknown[]=[],error:unknown,size=0;
   const fail=(e:unknown)=>{error=e;try{t.abort();}catch{}};
   t.oncomplete=()=>{try{assert(sources.length>0,'Tidak ada PDF v1');res({sources,claims:JSON.stringify({items:claims,files:names})});}catch(e){rej(e);}};t.onabort=()=>rej(error??t.error??Error('legacy read aborted'));
   // Cursor reads keep memory bounded before accepting file bytes.
   const fr=files.openCursor();fr.onsuccess=()=>{try{const c=fr.result;if(!c)return;const v=record(c.value),id=text(v.id,500),name=text(v.name,250),bytes=v.bytes;assert(bytes instanceof ArrayBuffer&&bytes.byteLength>0&&bytes.byteLength<=MAX_ENTRY,'legacy PDF bytes');size+=bytes.byteLength;assert(sources.length<1023&&size<=MAX_ARCHIVE-8*1024*1024,'legacy total size');sources.push({name,bytes:new Uint8Array(bytes)});names.push({id,name});c.continue();}catch(e){fail(e);}};
   let claimSize=0;const ir=items.openCursor();ir.onsuccess=()=>{try{const c=ir.result;if(!c)return;const serialized=JSON.stringify(c.value);claimSize+=serialized.length;assert(claims.length<100000&&claimSize<=3*1024*1024,'legacy claims bound');claims.push(JSON.parse(serialized));c.continue();}catch(e){fail(e);}};
  });
  return await fromGroups([{sources:data.sources}],'v1',data.claims);
 }finally{db.close();}
}
