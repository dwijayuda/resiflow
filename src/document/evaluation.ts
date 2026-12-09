import {validateDocument, type Document, type Region} from '../domain/reference.ts';
import {spxCandidate} from './classification.ts';
// Operator-supplied local reference data. A declaration of provenance is not verified provenance.
export type TruthRegion={id:string;page:number;rect:Region['rect'];expected:string|null};
export type TruthDoc={hash:string;split:'development'|'holdout';regions:TruthRegion[]};
export type TruthSet={version:1;source:'synthetic'|'real-anonymized';permissionConfirmed:true;frozenBeforeEvaluation:true;documents:TruthDoc[]};
export type Counts={documents:number;regions:number;eligible:number;correctSuggestions:number;wrongSuggestions:number;abstainedEligible:number;unexpectedSuggestions:number;automaticApprovals:0};
export const emptyCounts=():Counts=>({documents:0,regions:0,eligible:0,correctSuggestions:0,wrongSuggestions:0,abstainedEligible:0,unexpectedSuggestions:0,automaticApprovals:0});
function check(v:unknown,m:string):asserts v{if(!v)throw Error(m);}
function exact(x:unknown,keys:string[]):asserts x is Record<string,unknown>{check(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)),'Skema evaluasi tidak valid');}
export function parseTruth(raw:string,sources:Document[]):TruthSet{
 check(raw.length<=1024*1024,'Batas manifest evaluasi 1 MiB');
 const x:unknown=JSON.parse(raw);exact(x,['version','source','permissionConfirmed','frozenBeforeEvaluation','documents']);
 check(x.version===1&&(x.source==='synthetic'||x.source==='real-anonymized')&&x.permissionConfirmed===true&&x.frozenBeforeEvaluation===true,'Provenans dan pembekuan ground truth harus dinyatakan');
 check(Array.isArray(x.documents)&&x.documents.length>=2&&x.documents.length<=100,'Manifest harus memuat 2–100 dokumen');
 const ids=new Set<string>(),splits=new Set<string>();let count=0;
 for(const d of x.documents){
  exact(d,['hash','split','regions']);check(typeof d.hash==='string'&&!ids.has(d.hash),'Dokumen evaluasi duplikat');
  const src=sources.find(s=>s.hash===d.hash);check(src,'Dokumen sumber evaluasi tidak tersedia');ids.add(d.hash);
  check(d.split==='development'||d.split==='holdout','Pembagian evaluasi tidak valid');splits.add(d.split);
  check(Array.isArray(d.regions)&&d.regions.length>0&&(count+=d.regions.length)<=2000,'Batas 2000 wilayah evaluasi');
  for(const q of d.regions){
   exact(q,['id','page','rect','expected']);
   check(q.expected===null||(typeof q.expected==='string'&&spxCandidate(q.expected)===q.expected),'Identitas ground truth tidak valid');
  }
  validateDocument({hash:src.hash,pageCount:src.pageCount,regions:d.regions.map(q=>({id:q.id,page:q.page,rect:q.rect,kind:'unresolved'}))});
 }
 check(splits.size===2,'Development dan holdout harus terpisah');
 return x as unknown as TruthSet;
}
export function countDocument(doc:TruthDoc,observed:ReadonlyMap<string,string|null>):Counts{
 check(observed.size===doc.regions.length,'Hasil evaluasi tidak lengkap');
 const c=emptyCounts();c.documents=1;
 for(const q of doc.regions){
  check(observed.has(q.id),'Wilayah evaluasi hilang');const p=observed.get(q.id)!;c.regions++;
  if(q.expected!==null){c.eligible++;if(p===q.expected)c.correctSuggestions++;else if(p===null)c.abstainedEligible++;else c.wrongSuggestions++;}
  else if(p!==null)c.unexpectedSuggestions++;
 }
 return c;
}
export function accumulate(a:Counts,b:Counts):Counts{return {documents:a.documents+b.documents,regions:a.regions+b.regions,eligible:a.eligible+b.eligible,correctSuggestions:a.correctSuggestions+b.correctSuggestions,wrongSuggestions:a.wrongSuggestions+b.wrongSuggestions,abstainedEligible:a.abstainedEligible+b.abstainedEligible,unexpectedSuggestions:a.unexpectedSuggestions+b.unexpectedSuggestions,automaticApprovals:0};}
export function summary(source:TruthSet['source'],development:Counts,holdout:Counts){
 return {protocol:'r3-suggestion-evaluation-v1',sourceDeclaredByOperator:source,provenanceIndependentlyVerified:false,automaticProfileEnabled:false,automaticCoverage:null,development,holdout};
}
