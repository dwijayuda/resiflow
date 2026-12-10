import type {LocalRepository,Snapshot,LocalBlob,CommitReceipt} from '../domain/ports';
import {assert,isId,validateBundle,hasOperationalHistory,type Bundle,type Workspace,freshWorkspace} from './format';
export type RecordMeta={profile:string;id:string;workspace:Workspace;quarantined:boolean;sourceId:string|null;checkpoint:{revision:number;hash:string}|null};
type StoredBlob=LocalBlob&{profile:string;id:string};
type Fault=(phase:'after-writes',tx:IDBTransaction)=>void; // injectable for deterministic abort tests; no production hook
const DB='resiflow-workspaces-v1';
function database(name:string):Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{const q=indexedDB.open(name,1);let abandoned=false;
 q.onupgradeneeded=()=>{q.result.createObjectStore('records',{keyPath:['profile','id']});q.result.createObjectStore('pdfs',{keyPath:['profile','id','sha256']});};
 q.onerror=()=>reject(q.error);q.onblocked=()=>{abandoned=true;reject(Error('Tutup tab workspace lain.'));};q.onsuccess=()=>{if(abandoned){q.result.close();return;}q.result.onversionchange=()=>q.result.close();resolve(q.result);};});
}
function transaction<T>(db:IDBDatabase,stores:string[],mode:IDBTransactionMode,work:(tx:IDBTransaction,finish:(v:T)=>void,fail:(e:unknown)=>void)=>void):Promise<T>{
 return new Promise((resolve,reject)=>{const tx=db.transaction(stores,mode);let value:T,ready=false,error:unknown;
 const fail=(e:unknown)=>{error=e;try{tx.abort();}catch{}};
 tx.oncomplete=()=>ready?resolve(value):reject(Error('transaction did not return receipt'));
 tx.onabort=()=>reject(error??tx.error??Error('transaction aborted'));tx.onerror=()=>{};
 try{work(tx,v=>{value=v;ready=true;},fail);}catch(e){fail(e);}
 });
}
function request<T>(q:IDBRequest<T>,done:(v:T)=>void,fail:(e:unknown)=>void){q.onsuccess=()=>{try{done(q.result);}catch(e){fail(e);}};}
const prefix=(profile:string,id:string)=>IDBKeyRange.bound([profile,id,''],[profile,id,'\uffff']);
const recordsFor=(profile:string)=>IDBKeyRange.bound([profile,''],[profile,'\uffff']);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export class WorkspaceStore implements LocalRepository {
 private constructor(private db:IDBDatabase,readonly profile:string,private fault?:Fault){}
 static async open(profile='local',options:{databaseName?:string;fault?:Fault}={}){
  assert(isId(profile),'invalid local profile');return new WorkspaceStore(await database(options.databaseName??DB),profile,options.fault);
 }
 static async recoveryProfiles():Promise<string[]>{const db=await database(DB);try{return await transaction<string[]>(db,['records'],'readonly',(tx,done,fail)=>request(tx.objectStore('records').getAllKeys(),keys=>done([...new Set(keys.filter(Array.isArray).map(k=>k[0]).filter(isId))].sort()),fail));}finally{db.close();}}
 close(){this.db.close();}
 async list():Promise<RecordMeta[]>{
  return transaction(this.db,['records'],'readonly',(tx,done,fail)=>request(tx.objectStore('records').getAll(recordsFor(this.profile)),rows=>done(rows as RecordMeta[]),fail));
 }
 async inspect(id:string):Promise<{meta:RecordMeta;bundle:Bundle}>{
  assert(isId(id),'workspace id');
  return transaction(this.db,['records','pdfs'],'readonly',(tx,done,fail)=>{
   request(tx.objectStore('records').get([this.profile,id]),value=>{assert(value,'workspace not found');const meta=value as RecordMeta;
    request(tx.objectStore('pdfs').getAll(prefix(this.profile,id)),rows=>done({meta,bundle:{workspace:meta.workspace,blobs:(rows as StoredBlob[]).map(({sha256,bytes})=>({sha256,bytes}))}}),fail);
   },fail);
  });
 }
 async read(id:string):Promise<Snapshot>{const {meta,bundle}=await this.inspect(id);assert(!meta.quarantined,'imported operational claims require review');await validateBundle(bundle);return bundle.workspace.snapshot;}
 private async insert(input:Bundle,sourceId:string|null,quarantined:boolean,authorize?:()=>void):Promise<RecordMeta>{
  const bundle=structuredClone(input);await validateBundle(bundle);
  const id=bundle.workspace.snapshot.workspaceId,meta:RecordMeta={profile:this.profile,id,workspace:bundle.workspace,quarantined,sourceId,checkpoint:null};
  return transaction(this.db,['records','pdfs'],'readwrite',(tx,done)=>{
   authorize?.();tx.objectStore('records').add(meta);for(const blob of bundle.blobs)tx.objectStore('pdfs').add({...blob,profile:this.profile,id});this.fault?.('after-writes',tx);done(meta);
  });
 }
 async create(name:string,authorize?:()=>void){return this.insert({workspace:freshWorkspace(name),blobs:[]},null,false,authorize);}
 // Restore never overwrites any existing workspace. Original ID is retained as provenance.
 async restoreCopy(input:Bundle){
  const b=structuredClone(input);await validateBundle(b);
  const sourceId=b.workspace.snapshot.workspaceId;b.workspace.snapshot.workspaceId=crypto.randomUUID();b.workspace.snapshot.revision=0;
  return this.insert(b,sourceId,hasOperationalHistory(b.workspace));
 }
 async write(id:string,expectedRevision:number,input:Bundle,authorize?:()=>void):Promise<CommitReceipt>{
  const next=structuredClone(input);await validateBundle(next);
  assert(next.workspace.snapshot.workspaceId===id&&next.workspace.snapshot.revision===expectedRevision+1,'invalid next revision');
  // Check lineage against the immutable prior transaction snapshot. CAS repeated in write transaction.
  const prior=await this.inspect(id);assert(!prior.meta.quarantined,'imported history is inspection-only');
  const prev=prior.bundle.workspace;assert(prev.snapshot.revision===expectedRevision,'workspace conflict');
  assert(same(prev.legacy,next.workspace.legacy),'legacy evidence immutable');
  for(const batch of prev.snapshot.batches){const n=next.workspace.snapshot.batches.find(b=>b.id===batch.id);assert(n&&n.rev>=batch.rev&&same(n.events.slice(0,batch.rev),batch.events),'history rewrite or deletion');}
  const oldHashes=new Set(prior.bundle.blobs.map(b=>b.sha256));assert([...oldHashes].every(h=>next.blobs.some(b=>b.sha256===h)),'source deletion requires separate audited policy');
  // Old stored bytes must match expected content too; don't bless corrupted existing data.
  await validateBundle(prior.bundle);
  return transaction(this.db,['records','pdfs'],'readwrite',(tx,done,fail)=>{
   const records=tx.objectStore('records'),pdfs=tx.objectStore('pdfs');
   request(records.get([this.profile,id]),value=>{const current=value as RecordMeta|undefined;assert(current&&!current.quarantined&&current.workspace.snapshot.revision===expectedRevision,'workspace conflict; reload');
    authorize?.();for(const blob of next.blobs)if(!oldHashes.has(blob.sha256))pdfs.add({...blob,profile:this.profile,id});
    records.put({...current,workspace:next.workspace});this.fault?.('after-writes',tx);
    done({workspaceId:id,revision:next.workspace.snapshot.revision,durability:'browser-transaction'});
   },fail);
  });
 }
 async commit(id:string,expectedRevision:number,next:Snapshot,puts:readonly LocalBlob[]):Promise<CommitReceipt>{
  const {bundle}=await this.inspect(id);const blobs=new Map(bundle.blobs.map(b=>[b.sha256,b]));for(const b of puts){assert(!blobs.has(b.sha256),'duplicate new blob');blobs.set(b.sha256,b);}
  const sources=new Map(bundle.workspace.sources.map(s=>[s.hash,s]));for(const batch of next.batches)for(const d of batch.documents)if(!sources.has(d.hash))sources.set(d.hash,{hash:d.hash,name:d.hash+'.pdf'});
  return this.write(id,expectedRevision,{workspace:{...bundle.workspace,snapshot:next,sources:[...sources.values()]},blobs:[...blobs.values()]});
 }
 async checkpoint(id:string,revision:number,hash:string):Promise<void>{
  assert(/^[a-f0-9]{64}$/.test(hash),'checkpoint hash');
  return transaction(this.db,['records'],'readwrite',(tx,done,fail)=>{const store=tx.objectStore('records');request(store.get([this.profile,id]),value=>{const meta=value as RecordMeta|undefined;assert(meta&&meta.workspace.snapshot.revision===revision,'workspace changed since file save');store.put({...meta,checkpoint:{revision,hash}});done(undefined);},fail);});
 }
}
