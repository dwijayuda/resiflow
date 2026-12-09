import {missing,type Batch} from '../domain/reference.ts';
export type BatchSummary={batch:number;revision:number;pages:number;regions:number;unresolved:number;units:number;found:number;printed:number;uncertain:number;eligible:number;session:'open'|'closed';trust:'local'|'inspection-only'};
export function summarize(b:Batch,index:number,quarantined:boolean):BatchSummary{
 const regions=b.documents.flatMap(d=>d.regions);
 return {batch:index+1,revision:b.rev,pages:b.documents.reduce((n,d)=>n+d.pageCount,0),regions:regions.length,unresolved:regions.filter(r=>r.kind==='unresolved').length,units:b.units.length,found:b.found.length,printed:b.printed.length,uncertain:b.uncertain.length,eligible:quarantined?0:missing(b).length,session:b.session,trust:quarantined?'inspection-only':'local'};
}
const columns=['batch','revision','pages','regions','unresolved','units','found','printed','uncertain','eligible','session','trust'] as const;
export function aggregateCsv(batches:readonly Batch[],quarantined:boolean){
 const rows=batches.map((b,i)=>summarize(b,i,quarantined));
 // No free text, identifiers, filenames or reasons: only fixed headers, safe integers and enumerations.
 return [columns.join(','),...rows.map(row=>columns.map(k=>{const value=row[k];if(typeof value==='number'){if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid count');return String(value);}if(!['open','closed','local','inspection-only'].includes(value))throw Error('Invalid category');return value;}).join(','))].join('\r\n')+'\r\n';
}
export function searchBatches(batches:readonly Batch[],raw:string){
 const q=raw.trim().toUpperCase();if(!q||q.length>100)return [];
 return batches.flatMap((b,i)=>{const count=b.units.filter(u=>u.identity.code===q).length;return q===String(i+1)||count>0?[{id:b.id,number:i+1,exactMatches:count}]:[];});
}
