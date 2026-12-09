import {validateDocument,type Document,type Identity,type Rect} from '../domain/reference.ts';
import {PROFILE_ID,matchesProfile} from './profiles.ts';
type Role='required'|'nonlabel'|'negative'|'unsupported'|'corrupt';
export type ShipmentRegion={id:string;page:number;rect:Rect;role:Role;shipment:string|null};
export type TruthShipment={id:string;identity:Identity;eligible:boolean;regions:string[]};
export type ShipmentDoc={hash:string;split:'development'|'holdout';cohort:string;regions:ShipmentRegion[];shipments:TruthShipment[]};
export type ShipmentTruth={version:2;source:'synthetic'|'real-anonymized';permissionConfirmed:true;frozenBeforeEvaluation:true;profile:typeof PROFILE_ID;documents:ShipmentDoc[]};
function check(v:unknown,m:string):asserts v{if(!v)throw Error(m);}
function exact(v:unknown,keys:string[]):asserts v is Record<string,unknown>{check(v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),'Skema shipment tidak valid');}
const token=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const unique=(v:string[])=>new Set(v).size===v.length;
const key=(i:Identity)=>JSON.stringify([i.carrier,i.code]);
const equal=(a:string[],b:string[])=>a.length===b.length&&unique(a)&&unique(b)&&a.every(x=>b.includes(x));
export function parseShipmentTruth(raw:string,sources:Document[]):ShipmentTruth{
 check(new TextEncoder().encode(raw).length<=1024*1024,'Batas manifest 1 MiB');
 const x:unknown=JSON.parse(raw);exact(x,['version','source','permissionConfirmed','frozenBeforeEvaluation','profile','documents']);
 check(x.version===2&&x.profile===PROFILE_ID&&(x.source==='synthetic'||x.source==='real-anonymized')&&x.permissionConfirmed===true&&x.frozenBeforeEvaluation===true,'Profil/provenans belum dinyatakan');
 check(Array.isArray(x.documents)&&x.documents.length>=2&&x.documents.length<=100,'2–100 dokumen diperlukan');
 const hashes=new Set<string>(),cohorts=new Map<string,string>(),identitySplits=new Map<string,string>(),splits=new Set<string>();let count=0;
 for(const d of x.documents){
  exact(d,['hash','split','cohort','regions','shipments']);
  check(typeof d.hash==='string'&&!hashes.has(d.hash),'Dokumen duplikat');const src=sources.find(s=>s.hash===d.hash);check(src,'PDF tidak tersedia');hashes.add(d.hash);
  check(d.split==='development'||d.split==='holdout','Split tidak valid');check(token(d.cohort),'Cohort privat wajib');
  check(!cohorts.has(d.cohort)||cohorts.get(d.cohort)===d.split,'Cohort muncul pada kedua split');cohorts.set(d.cohort,d.split);splits.add(d.split);
  check(Array.isArray(d.regions)&&d.regions.length>0&&(count+=d.regions.length)<=2000,'Batas wilayah');
  for(const q of d.regions){exact(q,['id','page','rect','role','shipment']);check(token(q.id)&&typeof q.role==='string'&&['required','nonlabel','negative','unsupported','corrupt'].includes(q.role),'Wilayah/role tidak valid');check(q.role==='required'?token(q.shipment):q.shipment===null,'Pemilik komponen tidak valid');}
  validateDocument({hash:src.hash,pageCount:src.pageCount,regions:d.regions.map(q=>({id:q.id,page:q.page,rect:q.rect,kind:'unresolved'}))});
  check(Array.isArray(d.shipments)&&d.shipments.length<=d.regions.length,'Batas shipment');
  const units=new Set<string>(),identities=new Set<string>();
  for(const u of d.shipments){
   exact(u,['id','identity','eligible','regions']);check(token(u.id)&&!units.has(u.id),'Shipment duplikat');units.add(u.id);
   exact(u.identity,['carrier','code']);const identity=u.identity as unknown as Identity;
   check(typeof identity.carrier==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(identity.carrier)&&typeof identity.code==='string'&&/^[A-Z0-9]{8,32}$/.test(identity.code)&&/\d/.test(identity.code),'Identitas tidak valid');
   check(!identities.has(key(identity)),'Identitas shipment duplikat');identities.add(key(identity));
   const identityKey=key(identity);check(!identitySplits.has(identityKey)||identitySplits.get(identityKey)===d.split,'Identitas shipment muncul pada kedua split');identitySplits.set(identityKey,d.split);
   check(typeof u.eligible==='boolean'&&(!u.eligible||matchesProfile(identity)),'Shipment eligible di luar hipotesis');
   check(Array.isArray(u.regions)&&u.regions.length>0&&u.regions.every(token)&&equal(u.regions,d.regions.filter(q=>q.shipment===u.id&&q.role==='required').map(q=>q.id)),'Komponen shipment tidak lengkap');
  }
  check(d.regions.every(q=>q.role!=='required'||units.has(q.shipment)),'Komponen tanpa shipment');
 }
 check(splits.size===2,'Development dan holdout wajib');
 return x as unknown as ShipmentTruth;
}
export type ShipmentCounts={documents:number;regions:number;requiredRegions:number;nonlabelRegions:number;negativeRegions:number;unsupportedRegions:number;corruptRegions:number;eligibleShipments:number;ineligibleShipments:number;eligibleRequiredRegions:number;correctRequiredRegions:number;abstainedRequiredRegions:number;wrongRequiredIdentityRegions:number;ineligibleRequiredSuggestions:number;exactCompleteSuggestions:number;incompleteShipments:number;wrongGroups:number;unexpectedGroups:number;unsupportedSuggestions:number;negativeSuggestions:number;automaticApprovals:number};
export const zeroShipments=():ShipmentCounts=>({documents:0,regions:0,requiredRegions:0,nonlabelRegions:0,negativeRegions:0,unsupportedRegions:0,corruptRegions:0,eligibleShipments:0,ineligibleShipments:0,eligibleRequiredRegions:0,correctRequiredRegions:0,abstainedRequiredRegions:0,wrongRequiredIdentityRegions:0,ineligibleRequiredSuggestions:0,exactCompleteSuggestions:0,incompleteShipments:0,wrongGroups:0,unexpectedGroups:0,unsupportedSuggestions:0,negativeSuggestions:0,automaticApprovals:0});
export function countShipments(d:ShipmentDoc,observed:ReadonlyMap<string,string|null>):ShipmentCounts{
 check(observed.size===d.regions.length&&d.regions.every(q=>observed.has(q.id)),'Hasil wilayah tidak lengkap');
 const c=zeroShipments();c.documents=1;c.regions=d.regions.length;
 // Predictor groups by observed candidate identity only. Ground truth is not used to create groups.
 const predicted=new Map<string,string[]>(),truthOwners=new Map(d.shipments.map(u=>[u.id,u]));
 for(const q of d.regions){
  const p=observed.get(q.id)!;
  switch(q.role){case 'required':c.requiredRegions++;break;case 'nonlabel':c.nonlabelRegions++;break;case 'negative':c.negativeRegions++;break;case 'unsupported':c.unsupportedRegions++;break;case 'corrupt':c.corruptRegions++;break;}
  if(q.role==='required'){
   const owner=truthOwners.get(q.shipment!);check(owner,'Komponen tanpa shipment');
   if(owner.eligible){c.eligibleRequiredRegions++;if(p===null)c.abstainedRequiredRegions++;else if(owner.identity.carrier==='spx'&&p===owner.identity.code)c.correctRequiredRegions++;else c.wrongRequiredIdentityRegions++;}
   else if(p!==null)c.ineligibleRequiredSuggestions++;
  }
  if(p!==null){
   check(matchesProfile({carrier:'spx',code:p}),'Kandidat di luar hipotesis');const k=key({carrier:'spx',code:p});
   predicted.set(k,[...(predicted.get(k)??[]),q.id]);
   if(q.role==='unsupported'||q.role==='corrupt')c.unsupportedSuggestions++;
   if(q.role==='negative'||q.role==='nonlabel')c.negativeSuggestions++;
  }
 }
 const expected=new Map(d.shipments.filter(u=>u.eligible).map(u=>[key(u.identity),u.regions]));
 c.eligibleShipments=expected.size;c.ineligibleShipments=d.shipments.length-expected.size;
 for(const [k,regions] of expected){const p=predicted.get(k);if(p&&equal(p,regions))c.exactCompleteSuggestions++;else c.incompleteShipments++;}
 for(const [k,regions] of predicted){const e=expected.get(k);if(!e)c.unexpectedGroups++;else if(!equal(e,regions))c.wrongGroups++;}
 return c;
}
export function sumShipments(a:ShipmentCounts,b:ShipmentCounts){const c=zeroShipments();for(const k of Object.keys(c) as (keyof ShipmentCounts)[])c[k]=a[k]+b[k];return c;}
export function shipmentSummary(source:ShipmentTruth['source'],development:ShipmentCounts,holdout:ShipmentCounts){
 return {protocol:'r3-shipment-hypothesis-v2',profile:PROFILE_ID,sourceDeclaredByOperator:source,provenanceIndependentlyVerified:false,cohortIndependentlyVerified:false,automaticProfileEnabled:false,automaticCoverage:null,development,holdout};
}
