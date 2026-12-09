import {validate,regionRef,type Batch,type Identity,type Rect} from '../domain/reference.ts';
export type SourcePage={unit:string;identity:Identity;region:string;hash:string;sourcePage:number;rect:Rect;outputPage:number};
// Read-only adapter: never infer missing components or claim generated/printed evidence.
export function sourcePlan(batch:Batch,jobId:string):SourcePage[]{
 validate(batch);
 const job=batch.jobs.find(j=>j.id===jobId);
 if(!job||job.phase!=='planned'||batch.session!=='closed')throw Error('Print job is not planned');
 const sources=new Map(batch.documents.flatMap(d=>d.regions.filter(r=>r.kind==='component').map(r=>[regionRef(d,r),{hash:d.hash,sourcePage:r.page,rect:r.rect}] as const)));
 const result:SourcePage[]=[];
 for(const entry of job.entries)for(const region of entry.regions){
  const source=sources.get(region);
  if(!source)throw Error('Missing component source');
  result.push({unit:entry.unit,identity:structuredClone(entry.identity),region,hash:source.hash,sourcePage:source.sourcePage,rect:structuredClone(source.rect),outputPage:result.length+1});
 }
 if(!result.length||new Set(result.map(p=>p.region)).size!==result.length)throw Error('Invalid output plan');
 return result;
}
