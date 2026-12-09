// R1 executable reference specification. Not wired into the R0 production controller.
export const GRID=10000;
export type Rect=readonly [number,number,number,number]; // half-open normalized page coordinates
export type Region={id:string,page:number,rect:Rect,kind:'unresolved'|'nonlabel'|'excluded'|'component',reason?:string};
export type Document={hash:string,pageCount:number,regions:Region[]};
export type Identity={carrier:string,code:string};
export type Unit={id:string,identity:Identity,regions:string[],evidence:{kind:'automatic',text:Identity[],decoded:Identity[],complete:boolean}|{kind:'manual',reason:string}};
export type Entry={unit:string,identity:Identity,regions:string[]};
export type Output={region:string,identity:Identity,page:number,contentPreserved:true};
export type Job={id:string,entries:Entry[],phase:'planned'|'generated'|'confirmed'|'partial'|'cancelled'|'interrupted',artifact?:{hash:string,outputs:Output[]},confirmed:string[]};
export type Batch={id:string,rev:number,documents:Document[],units:Unit[],found:string[],printed:string[],uncertain:string[],session:'open'|'closed',jobs:Job[],events:{revision:number,command:Command}[]};
export type Command=
 |{kind:'import',document:Document}
 |{kind:'classify',hash:string,regions:Region[],units:Unit[]}
 |{kind:'observe',unit:string,identity:Identity}
 |{kind:'attest',unit:string,regions:string[],reason:string}
 |{kind:'recheck',unit:string,regions:string[],result:'all-present'|'all-absent',reason:string}
 |{kind:'close'}
 |{kind:'reopen',reason:string}
 |{kind:'plan',id:string,units:string[]}
 |{kind:'generate',id:string,hash:string,outputs:Output[]}
 |{kind:'confirm',id:string,units:string[],reason:string}
 |{kind:'interrupt',id:string,reason:string}
 |{kind:'cancel',id:string,reason:string}
 |{kind:'offer',id:string}
 |{kind:'undo-confirm',id:string,unit:string,reason:string};
export type Envelope={batch:string,expectedRev:number,command:Command};
export type Result={kind:'applied'|'duplicate',next:Batch};
function requireThat(x:unknown,message:string):asserts x {if(!x)throw Error(message);}
const nonempty=(s:unknown):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=500;
const hash=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const unique=(xs:string[])=>new Set(xs).size===xs.length;
const equal=(a:string[],b:string[])=>a.length===b.length&&unique(a)&&unique(b)&&a.every(x=>b.includes(x));
const key=(x:Identity)=>JSON.stringify([x.carrier,x.code]);
const validIdentity=(x:Identity)=>x&&/^[a-z][a-z0-9-]{0,31}$/.test(x.carrier)&&/^[A-Z0-9]{8,32}$/.test(x.code)&&/\d/.test(x.code);
const rid=(d:Document,r:Region)=>JSON.stringify([d.hash,r.id]);
const active=(b:Batch)=>b.jobs.find(j=>j.phase==='planned'||j.phase==='generated');
const area=(r:Rect)=>(r[2]-r[0])*(r[3]-r[1]);
const overlaps=(a:Rect,b:Rect)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
export function newBatch(id:string):Batch {requireThat(nonempty(id),'batch id');return {id,rev:0,documents:[],units:[],found:[],printed:[],uncertain:[],session:'open',jobs:[],events:[]};}
export function validateDocument(d:Document){
 requireThat(hash(d.hash)&&Number.isInteger(d.pageCount)&&d.pageCount>=1&&d.pageCount<=500,'document identity/count');
 requireThat(Array.isArray(d.regions)&&d.regions.length<=d.pageCount*64&&unique(d.regions.map(r=>r.id)),'region count/id');
 for(const r of d.regions){
  requireThat(nonempty(r.id)&&Number.isInteger(r.page)&&r.page>=0&&r.page<d.pageCount,'region reference');
  requireThat(Array.isArray(r.rect)&&r.rect.length===4&&r.rect.every(n=>Number.isInteger(n)&&n>=0&&n<=GRID)&&r.rect[0]<r.rect[2]&&r.rect[1]<r.rect[3],'rectangle');
  requireThat(['unresolved','nonlabel','excluded','component'].includes(r.kind),'region kind');
  if(r.kind==='nonlabel'||r.kind==='excluded')requireThat(nonempty(r.reason),'exclusion reason');
 }
 for(let p=0;p<d.pageCount;p++){
  const rs=d.regions.filter(r=>r.page===p);requireThat(rs.length<=64&&rs.reduce((n,r)=>n+area(r.rect),0)===GRID*GRID,'page coverage');
  for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++)requireThat(!overlaps(rs[i].rect,rs[j].rect),'region overlap');
 }
}
function evidenceOK(u:Unit){
 if(!validIdentity(u.identity))return false;
 const e=u.evidence;
 if(e.kind==='manual')return nonempty(e.reason);
 if(e.kind!=='automatic'||e.complete!==true||!Array.isArray(e.text)||!Array.isArray(e.decoded))return false;
 if([...e.text,...e.decoded].some(x=>!validIdentity(x)))return false;
 const t=new Set(e.text.map(key)),d=new Set(e.decoded.map(key));
 return t.size===1&&d.size===1&&t.has(key(u.identity))&&d.has(key(u.identity));
}
function resolved(b:Batch){return b.uncertain.length===0&&b.documents.every(d=>d.regions.every(r=>r.kind!=='unresolved'))&&unique(b.units.map(u=>key(u.identity)));}
export function missing(b:Batch):string[]{
 if(b.session!=='closed'||!resolved(b))return [];
 return b.units.filter(u=>!b.found.includes(u.id)&&!b.printed.includes(u.id)).map(u=>u.id);
}
function checkOutputs(entries:Entry[],outputs:Output[]){
 const expected=entries.flatMap(e=>e.regions.map(region=>({region,identity:e.identity})));
 requireThat(outputs.length===expected.length,'incomplete generated artifact');
 for(let i=0;i<expected.length;i++){
  const o=outputs[i],e=expected[i];
  requireThat(o.region===e.region&&o.page===i+1&&validIdentity(o.identity)&&key(o.identity)===key(e.identity)&&o.contentPreserved===true,'output proof mismatch');
 }
}
export function validate(b:Batch){
 requireThat(nonempty(b.id)&&Number.isSafeInteger(b.rev)&&b.rev>=0&&['open','closed'].includes(b.session),'batch');
 requireThat(b.events.length===b.rev&&b.events.every((e,i)=>e.revision===i+1),'event revision sequence');
 requireThat(unique(b.documents.map(d=>d.hash))&&b.documents.reduce((n,d)=>n+d.pageCount,0)<=1500,'document dedup/batch bound');
 const components:string[]=[];
 for(const d of b.documents){validateDocument(d);for(const r of d.regions)if(r.kind==='component')components.push(rid(d,r));}
 requireThat(unique(b.units.map(u=>u.id))&&b.units.every(u=>nonempty(u.id)&&u.regions.length>0&&evidenceOK(u)),'unit identity/evidence');
 requireThat(equal(components,b.units.flatMap(u=>u.regions)),'component ownership');
 requireThat(unique(b.found)&&unique(b.printed)&&[...b.found,...b.printed].every(id=>b.units.some(u=>u.id===id)),'observation reference');
 requireThat(unique(b.uncertain)&&b.uncertain.every(id=>b.units.some(u=>u.id===id)&&!b.printed.includes(id)&&!b.found.includes(id)),'uncertain reference');
 if(b.session==='closed')requireThat(resolved(b),'unresolved session');
 requireThat(unique(b.jobs.map(j=>j.id))&&b.jobs.filter(j=>['planned','generated'].includes(j.phase)).length<=1,'job identity/active');
 for(const j of b.jobs){
  requireThat(nonempty(j.id)&&['planned','generated','confirmed','partial','cancelled','interrupted'].includes(j.phase)&&j.entries.length>0&&unique(j.entries.map(e=>e.unit))&&unique(j.entries.flatMap(e=>e.regions))&&j.entries.every(e=>nonempty(e.unit)&&validIdentity(e.identity)&&e.regions.length>0),'manifest structure');
  requireThat(unique(j.confirmed)&&j.confirmed.every(id=>j.entries.some(e=>e.unit===id)),'confirmation outside manifest');
  if(j.artifact){requireThat(hash(j.artifact.hash),'artifact hash');checkOutputs(j.entries,j.artifact.outputs);}
  if(['generated','confirmed','partial'].includes(j.phase))requireThat(j.artifact,'missing artifact');
  requireThat(j.phase==='confirmed'?j.confirmed.length===j.entries.length:j.phase==='partial'?j.confirmed.length>0&&j.confirmed.length<j.entries.length:j.confirmed.length===0,'confirmation phase');
  if(j.phase==='planned')requireThat(!j.artifact,'premature artifact');
  for(const e of j.entries){const u=b.units.find(u=>u.id===e.unit);requireThat(u&&key(u.identity)===key(e.identity)&&equal(u.regions,e.regions),'historical manifest mismatch');}
  if(j.phase==='planned'||j.phase==='generated'){
   requireThat(b.session==='closed','job session');
   for(const e of j.entries)requireThat(missing(b).includes(e.unit),'stale manifest');
  }
 }
 // Preserve original confirmations. Current printed status derives from the chronological ledger.
 const records=new Map(b.jobs.map(j=>[j.id,j])),effective=new Map<string,string>(),confirmedJobs=new Set<string>(),offers=new Set<string>();
 for(const {command:c} of b.events){
  if(c.kind==='confirm'){
   const j=records.get(c.id);requireThat(j&&!confirmedJobs.has(c.id)&&equal(j.confirmed,c.units)&&c.units.every(id=>!effective.has(id)),'printed provenance');
   confirmedJobs.add(c.id);for(const id of c.units)effective.set(id,c.id);
  }else if(c.kind==='undo-confirm'){
   requireThat(effective.get(c.unit)===c.id&&nonempty(c.reason),'undo provenance');effective.delete(c.unit);
  }else if(c.kind==='offer'){
   requireThat(records.get(c.id)?.artifact&&!offers.has(c.id),'download offer provenance');offers.add(c.id);
  }
 }
 requireThat(b.jobs.every(j=>!j.confirmed.length||confirmedJobs.has(j.id))&&equal(b.printed,[...effective.keys()]),'printed provenance');
}
export function transition(input:Batch,envelope:Envelope):Result{
 validate(input);requireThat(envelope.batch===input.id&&envelope.expectedRev===input.rev,'stale or cross-batch');
 const b=structuredClone(input),c=envelope.command;
 const unit=(id:string)=>{const u=b.units.find(u=>u.id===id);requireThat(u,'unknown unit');return u;};
 const job=(id:string)=>{const j=active(b);requireThat(j&&j.id===id,'wrong active job');return j;};
 const editable=()=>requireThat(b.session==='open'&&!active(b),'session not editable');
 const reason=(s:string)=>requireThat(nonempty(s),'reason required');
 const observe=(id:string)=>{requireThat(!b.uncertain.includes(id),'physical recheck required');if(b.found.includes(id))return false;b.found.push(id);return true;};
 let changed=true;
 switch(c.kind){
 case 'import':{
  validateDocument(c.document);
  if(b.documents.some(d=>d.hash===c.document.hash))return {kind:'duplicate',next:structuredClone(input)};
  editable();requireThat(c.document.regions.every(r=>r.kind==='unresolved'),'import must start unresolved');
  b.documents.push(structuredClone(c.document));break;
 }
 case 'classify':{
  editable();const d=b.documents.find(d=>d.hash===c.hash);requireThat(d,'document missing');
  const oldRegions=new Set(d.regions.map(r=>rid(d,r)));
  const removed=b.units.filter(u=>u.regions.some(r=>oldRegions.has(r)));
  // R1 disallows reclassification of observed or historically printed units and cross-document groups.
  requireThat(removed.every(u=>u.regions.every(r=>oldRegions.has(r))&&!b.found.includes(u.id)&&!b.jobs.some(j=>j.entries.some(e=>e.unit===u.id))),'classified unit has evidence/history');
  d.regions=structuredClone(c.regions);
  const newRegions=new Set(d.regions.map(r=>rid(d,r)));
  requireThat(c.units.every(u=>u.regions.every(r=>newRegions.has(r))),'cross-document classification');
  b.units=b.units.filter(u=>!removed.includes(u)).concat(structuredClone(c.units));break;
 }
 case 'observe':{
  editable();const u=unit(c.unit);requireThat(validIdentity(c.identity)&&key(u.identity)===key(c.identity)&&b.units.filter(x=>key(x.identity)===key(u.identity)).length===1,'ambiguous or incorrect scan');
  requireThat(u.regions.length===1,'multi-component observation needs attestation');changed=observe(u.id);break;
 }
 case 'attest':{
  editable();reason(c.reason);const u=unit(c.unit);requireThat(equal(u.regions,c.regions)&&b.units.filter(x=>key(x.identity)===key(u.identity)).length===1,'incomplete or ambiguous attestation');changed=observe(u.id);break;
 }
 case 'recheck':{
  editable();reason(c.reason);const u=unit(c.unit);requireThat(b.uncertain.includes(u.id)&&equal(u.regions,c.regions)&&['all-present','all-absent'].includes(c.result)&&b.units.filter(x=>key(x.identity)===key(u.identity)).length===1,'invalid recheck');
  b.uncertain=b.uncertain.filter(id=>id!==u.id);if(c.result==='all-present')b.found.push(u.id);break;
 }
 case 'close':editable();requireThat(resolved(b)&&b.units.length>0,'unresolved or empty session');b.session='closed';break;
 case 'reopen':requireThat(b.session==='closed'&&!active(b),'active job or open session');reason(c.reason);b.session='open';break;
 case 'plan':{
  requireThat(!active(b)&&nonempty(c.id)&&!b.jobs.some(j=>j.id===c.id)&&c.units.length>0&&unique(c.units)&&c.units.every(id=>missing(b).includes(id)),'ineligible print selection');
  b.jobs.push({id:c.id,entries:c.units.map(id=>{const u=unit(id);return {unit:id,identity:structuredClone(u.identity),regions:[...u.regions]};}),phase:'planned',confirmed:[]});break;
 }
 case 'generate':{
  const j=job(c.id);requireThat(j.phase==='planned'&&hash(c.hash),'generation phase/hash');checkOutputs(j.entries,c.outputs);j.artifact={hash:c.hash,outputs:structuredClone(c.outputs)};j.phase='generated';break;
 }
 case 'offer':{
  const j=job(c.id);requireThat(j.phase==='generated'&&j.artifact&&!b.events.some(e=>e.command.kind==='offer'&&e.command.id===c.id),'download already offered or unavailable');break;
 }
 case 'undo-confirm':{
  reason(c.reason);unit(c.unit);requireThat(!active(b)&&b.printed.includes(c.unit),'active job or no current confirmation');
  const latest=[...b.jobs].reverse().find(j=>j.confirmed.includes(c.unit));
  requireThat(latest?.id===c.id,'not the current confirmation');
  // A correction is not physical absence: retain historical evidence and require recheck.
  b.printed=b.printed.filter(id=>id!==c.unit);b.found=b.found.filter(id=>id!==c.unit);
  b.uncertain.push(c.unit);b.session='open';break;
 }
 case 'confirm':{
  const j=job(c.id);reason(c.reason);requireThat(j.phase==='generated'&&c.units.length>0&&unique(c.units)&&c.units.every(id=>j.entries.some(e=>e.unit===id)),'invalid confirmation');
  j.confirmed=[...c.units];j.phase=c.units.length===j.entries.length?'confirmed':'partial';b.printed.push(...c.units);if(j.phase==='partial'){b.uncertain.push(...j.entries.filter(e=>!c.units.includes(e.unit)).map(e=>e.unit));b.session='open';}break;
 }
 case 'cancel':case 'interrupt':{const j=job(c.id);reason(c.reason);if(j.phase==='generated'){b.uncertain.push(...j.entries.map(e=>e.unit));b.session='open';}j.phase=c.kind==='cancel'?'cancelled':'interrupted';break;}
 default:throw Error('unknown command');
 }
 if(!changed)return {kind:'duplicate',next:structuredClone(input)};
 b.rev++;b.events.push({revision:b.rev,command:structuredClone(c)});validate(b);return {kind:'applied',next:b};
}
export const regionRef=rid;

// Replay is a bounded reference consistency oracle, not an archive parser or authentication mechanism.
function canonical(x:unknown):string {
 if(x===null||typeof x!=='object')return JSON.stringify(x);
 if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
 const record=x as Record<string,unknown>;
 return '{'+Object.keys(record).sort().map(k=>JSON.stringify(k)+':'+canonical(record[k])).join(',')+'}';
}
export function verifyHistory(snapshot:Batch){
 validate(snapshot);let current=newBatch(snapshot.id);
 for(const event of snapshot.events){
  const result=transition(current,{batch:current.id,expectedRev:current.rev,command:event.command});
  requireThat(result.kind==='applied'&&result.next.rev===event.revision,'invalid history event');current=result.next;
 }
 requireThat(canonical(current)===canonical(snapshot),'snapshot differs from replay');
 return true;
}
