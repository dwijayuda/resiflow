import type {Snapshot,LocalBlob} from '../domain/ports';
import type {Batch,Command} from '../domain/reference.ts';
import {verifyHistory} from '../domain/reference.ts';
import {pack,unpack,MAX_ARCHIVE,MAX_ENTRY,MAX_META,MAX_ENTRIES} from './zip.ts';
export {MAX_ARCHIVE,MAX_ENTRY};
export type Workspace={snapshot:Snapshot;name:string;sources:{hash:string;name:string}[];legacy:{format:'v1'|'v2';claims:string}|null};
export type Bundle={workspace:Workspace;blobs:LocalBlob[]};
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
export function assert(x:unknown,m:string):asserts x {if(!x)throw Error(m);}
export const isHash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const isId=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
const str=(x:unknown,n=500)=>typeof x==='string'&&x.length<=n;
const nonempty=(x:unknown,n=500)=>str(x,n)&&(x as string).trim().length>0;
const arr=(x:unknown,n:number):x is unknown[]=>Array.isArray(x)&&x.length<=n;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
function shape(x:unknown,required:string[],optional:string[]=[]):asserts x is Record<string,unknown>{
 assert(obj(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k)),'workspace schema fields');
}
function boundedJSON(x:unknown){
 let nodes=0;
 function walk(v:unknown,depth:number){
  assert(depth<=32&&++nodes<=500000,'metadata complexity');
  if(v===null||typeof v==='boolean'||typeof v==='string')return;
  if(typeof v==='number'){assert(Number.isFinite(v),'nonfinite metadata');return;}
  if(Array.isArray(v)){for(const item of v)walk(item,depth+1);return;}
  assert(obj(v),'invalid JSON value');
  for(const [k,item] of Object.entries(v)){assert(!['__proto__','constructor','prototype'].includes(k),'unsafe property');walk(item,depth+1);}
 }
 walk(x,0);
 assert(enc.encode(JSON.stringify(x)).length<=MAX_META,'metadata size');
}
function identity(x:unknown){shape(x,['carrier','code']);assert(str(x.carrier,32)&&str(x.code,32),'identity fields');}
function region(x:unknown){shape(x,['id','page','rect','kind'],['reason']);assert(nonempty(x.id)&&arr(x.rect,4)&&x.rect.length===4&&str(x.kind,20),'region fields');if(x.reason!==undefined)assert(str(x.reason),'reason');}
function doc(x:unknown){shape(x,['hash','pageCount','regions']);assert(isHash(x.hash)&&Number.isInteger(x.pageCount)&&arr(x.regions,32000),'source fields');x.regions.forEach(region);}
function unit(x:unknown){shape(x,['id','identity','regions','evidence']);assert(nonempty(x.id)&&arr(x.regions,32000)&&x.regions.every(v=>str(v,700)),'unit fields');identity(x.identity);const e=x.evidence;assert(obj(e),'evidence');if(e.kind==='manual'){shape(e,['kind','reason']);assert(nonempty(e.reason),'manual reason');}else{shape(e,['kind','text','decoded','complete']);assert(e.kind==='automatic'&&typeof e.complete==='boolean'&&arr(e.text,128)&&arr(e.decoded,128),'automatic evidence');e.text.forEach(identity);e.decoded.forEach(identity);}}
function output(x:unknown){shape(x,['region','identity','page','contentPreserved']);assert(str(x.region,700)&&Number.isInteger(x.page)&&x.contentPreserved===true,'output fields');identity(x.identity);}
function list(x:unknown,n=32000){assert(arr(x,n)&&x.every(v=>nonempty(v,700)),'string list');}
function command(x:unknown){
 assert(obj(x)&&typeof x.kind==='string','command');
 const keys:Record<string,string[]>={import:['document'],classify:['hash','regions','units'],observe:['unit','identity'],attest:['unit','regions','reason'],recheck:['unit','regions','result','reason'],close:[],reopen:['reason'],plan:['id','units'],generate:['id','hash','outputs'],confirm:['id','units','reason'],interrupt:['id','reason'],cancel:['id','reason'],offer:['id'],'undo-confirm':['id','unit','reason']};
 assert(Object.hasOwn(keys,x.kind),'command kind');shape(x,['kind',...keys[x.kind]]);
 if('document'in x)doc(x.document);if('identity'in x)identity(x.identity);
 if(x.kind==='classify'){assert(arr(x.regions,96000)&&arr(x.units,96000),'classification bound');x.regions.forEach(region);x.units.forEach(unit);}
 else if('regions'in x)list(x.regions);
 if('outputs'in x){assert(arr(x.outputs,96000),'outputs bound');x.outputs.forEach(output);}
 if('units'in x&&x.kind!=='classify')list(x.units);
 for(const k of ['unit','id','reason','result'])if(k in x)assert(nonempty(x[k]),'command field');
 if('hash'in x)assert(isHash(x.hash),'command hash');
}
function batch(x:unknown){
 shape(x,['id','rev','documents','units','found','printed','uncertain','session','jobs','events']);
 assert(isId(x.id)&&arr(x.documents,1500)&&arr(x.units,96000)&&arr(x.jobs,4096)&&arr(x.events,4096),'batch bounds');
 x.documents.forEach(doc);x.units.forEach(unit);list(x.found,96000);list(x.printed,96000);list(x.uncertain,96000);
 for(const j of x.jobs){shape(j,['id','entries','phase','confirmed'],['artifact']);assert(nonempty(j.id)&&arr(j.entries,96000),'job fields');list(j.confirmed,96000);for(const e of j.entries){shape(e,['unit','identity','regions']);assert(nonempty(e.unit),'entry unit');identity(e.identity);list(e.regions);}
 if(j.artifact!==undefined){shape(j.artifact,['hash','outputs']);assert(isHash(j.artifact.hash)&&arr(j.artifact.outputs,96000),'artifact fields');j.artifact.outputs.forEach(output);}}
 for(const e of x.events){shape(e,['revision','command']);assert(Number.isSafeInteger(e.revision),'event revision');command(e.command);}
 verifyHistory(x as unknown as Batch);
}
export function validateWorkspace(w:unknown):asserts w is Workspace{
 boundedJSON(w);shape(w,['snapshot','name','sources','legacy']);assert(nonempty(w.name,150)&&arr(w.sources,MAX_ENTRIES-1),'workspace metadata');
 shape(w.snapshot,['workspaceId','revision','batches']);assert(isId(w.snapshot.workspaceId)&&Number.isSafeInteger(w.snapshot.revision)&&(w.snapshot.revision as number)>=0&&arr(w.snapshot.batches,100),'snapshot bounds');
 w.snapshot.batches.forEach(batch);
 const batches=w.snapshot.batches as Batch[];assert(new Set(batches.map(b=>b.id)).size===batches.length,'duplicate batch');
 const hashes=new Set(batches.flatMap(b=>b.documents.map(d=>d.hash)));
 const names=new Set<string>();for(const s of w.sources){shape(s,['hash','name']);assert(isHash(s.hash)&&nonempty(s.name,250)&&hashes.has(s.hash)&&!names.has(s.hash),'source name/reference');names.add(s.hash);}
 assert(names.size===hashes.size,'missing source name');
 if(w.legacy!==null){shape(w.legacy,['format','claims']);assert(['v1','v2'].includes(String(w.legacy.format))&&str(w.legacy.claims,MAX_META/2),'legacy provenance');}
}
export function references(w:Workspace):Map<string,number>{
 const m=new Map<string,number>();
 function add(hash:string,pages:number){assert(!m.has(hash)||m.get(hash)===pages,'contradictory page counts');m.set(hash,pages);}
 for(const b of w.snapshot.batches){for(const d of b.documents)add(d.hash,d.pageCount);for(const j of b.jobs)if(j.artifact)add(j.artifact.hash,j.artifact.outputs.length);}
 return m;
}
export async function digest(bytes:Uint8Array):Promise<string>{return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes)))].map(n=>n.toString(16).padStart(2,'0')).join('');}
async function manifestBytes(input:Bundle){const metadata=enc.encode(JSON.stringify(input.workspace));return enc.encode(JSON.stringify({format:'resiflow',version:1,workspace:input.workspace,workspaceHash:await digest(metadata),blobs:input.blobs.map(b=>({hash:b.sha256,size:b.bytes.length})).sort((a,b)=>a.hash.localeCompare(b.hash))}));}
export async function validateBundle(input:Bundle,pdfCheck?:(bytes:Uint8Array,pages:number)=>Promise<void>){
 validateWorkspace(input.workspace);const refs=references(input.workspace);
 assert(arr(input.blobs,MAX_ENTRIES-1)&&refs.size===input.blobs.length,'blob count');
 let size=0;const seen=new Set<string>();
 for(const b of input.blobs){assert(isHash(b.sha256)&&b.bytes instanceof Uint8Array&&b.bytes.length>0&&b.bytes.length<=MAX_ENTRY&&refs.has(b.sha256)&&!seen.has(b.sha256),'blob reference/bound');seen.add(b.sha256);size+=b.bytes.length;assert(size<=MAX_ARCHIVE-MAX_META,'workspace binary limit');assert(await digest(b.bytes)===b.sha256,'SHA-256 mismatch');if(pdfCheck)await pdfCheck(b.bytes,refs.get(b.sha256)!);}
 const meta=await manifestBytes(input);assert(meta.length<=MAX_META,'manifest exceeds file limit');
 // Exact STORE overhead: local 30 + central 46 + twice ASCII filename length, plus footer.
 const overhead=22+76+2*'manifest.json'.length+input.blobs.length*(76+2*'pdf/'.length+2*64+2*'.pdf'.length);
 assert(meta.length+size+overhead<=MAX_ARCHIVE,'workspace cannot fit portable file');
}
export async function encodeBundle(input:Bundle):Promise<Uint8Array>{
 await validateBundle(input);
 const manifest=await manifestBytes(input);
 return pack([{name:'manifest.json',bytes:manifest},...input.blobs.slice().sort((a,b)=>a.sha256.localeCompare(b.sha256)).map(b=>({name:'pdf/'+b.sha256+'.pdf',bytes:b.bytes}))]);
}
export async function decodeBundle(bytes:Uint8Array,pdfCheck?:(bytes:Uint8Array,pages:number)=>Promise<void>):Promise<Bundle>{
 const entries=unpack(bytes),raw=entries.get('manifest.json');assert(raw,'missing manifest');const serialized=dec.decode(raw),m:unknown=JSON.parse(serialized);assert(JSON.stringify(m)===serialized,'manifest is not canonical JSON');
 shape(m,['format','version','workspace','workspaceHash','blobs']);assert(m.format==='resiflow'&&m.version===1&&isHash(m.workspaceHash)&&arr(m.blobs,MAX_ENTRIES-1),'unsupported workspace version');
 validateWorkspace(m.workspace);assert(await digest(enc.encode(JSON.stringify(m.workspace)))===m.workspaceHash,'metadata checksum mismatch');
 const blobs:LocalBlob[]=[];entries.delete('manifest.json');
 for(const v of m.blobs){shape(v,['hash','size']);assert(isHash(v.hash)&&Number.isInteger(v.size),'blob manifest');const name='pdf/'+v.hash+'.pdf',data=entries.get(name);assert(data&&data.length===v.size,'missing or incorrect blob size');blobs.push({sha256:v.hash,bytes:new Uint8Array(data)});entries.delete(name);}
 assert(entries.size===0,'extra ZIP entry');const result={workspace:m.workspace,blobs};await validateBundle(result,pdfCheck);return result;
}
export function hasOperationalHistory(w:Workspace){return w.snapshot.batches.some(b=>b.events.some(e=>e.command.kind!=='import'));}
export function freshWorkspace(name:string):Workspace{return {name,snapshot:{workspaceId:crypto.randomUUID(),revision:0,batches:[]},sources:[],legacy:null};}
