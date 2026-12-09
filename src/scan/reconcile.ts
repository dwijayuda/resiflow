import {transition,type Batch,type Command} from '../domain/reference.ts';
export const QUEUE_LIMIT=1000,CHUNK=32;
export type ScanResult={code:string;status:'observed'|'duplicate'|'unknown'|'ambiguous'|'components'|'recheck'|'closed'|'printed'};
export function normalizeScan(raw:string):string|null{
 const t=raw.trim();return /^[A-Za-z0-9]{8,32}$/.test(t)&&/\d/.test(t)?t.toUpperCase():null;
}
export function reconcile(batch:Batch,codes:readonly string[]):{next:Batch;results:ScanResult[]}{
 if(codes.length<1||codes.length>CHUNK||codes.some(c=>normalizeScan(c)!==c))throw Error('Invalid scan chunk');
 let next=batch;const results:ScanResult[]=[];
 const index=new Map<string,typeof batch.units>();for(const u of batch.units){const a=index.get(u.identity.code)??[];a.push(u);index.set(u.identity.code,a);}
 for(const code of codes){
  const matches=index.get(code)??[];let status:ScanResult['status'];
  if(next.session!=='open')status='closed';
  else if(matches.length===0)status='unknown';
  else if(matches.length!==1)status='ambiguous';
  else {const u=matches[0];
   if(next.uncertain.includes(u.id))status='recheck';
   else if(next.printed.includes(u.id))status='printed';
   else if(next.found.includes(u.id))status='duplicate';
   else if(u.regions.length!==1)status='components';
   else {next=transition(next,{batch:next.id,expectedRev:next.rev,command:{kind:'observe',unit:u.id,identity:u.identity}}).next;status='observed';}
  }
  results.push({code,status});
 }
 return {next,results};
}
export function physicalCommand(batch:Batch,unit:string,checked:readonly string[],reason:string,result?:'all-present'|'all-absent'):Command{
 const u=batch.units.find(x=>x.id===unit);if(!u||!reason.trim()||reason.length>500||new Set(checked).size!==u.regions.length||checked.length!==u.regions.length||u.regions.some(x=>!checked.includes(x)))throw Error('Periksa setiap komponen dan isi alasan.');
 return result?{kind:'recheck',unit,regions:[...checked],reason:reason.trim(),result}:{kind:'attest',unit,regions:[...checked],reason:reason.trim()};
}
export function parsePending(raw:string|null):string[]{
 if(raw===null)return [];if(raw.length>40000)throw Error('Jurnal antrean terlalu besar');
 const a:unknown=JSON.parse(raw);if(!Array.isArray(a)||a.length>QUEUE_LIMIT||!a.every(x=>typeof x==='string'&&normalizeScan(x)===x))throw Error('Jurnal antrean rusak');return a;
}

export type PendingJournal={version:1;revision:number;codes:string[]};
export function parseJournal(raw:string|null):PendingJournal|null{
 if(raw===null)return null;
 if(raw.length>41000)throw Error('Jurnal antrean terlalu besar');
 const x:unknown=JSON.parse(raw);
 if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Jurnal antrean tidak didukung');
 const o=x as Record<string,unknown>;
 if(Object.keys(o).sort().join(',')!=='codes,revision,version'||o.version!==1||typeof o.revision!=='number'||!Number.isSafeInteger(o.revision)||o.revision<0||!Array.isArray(o.codes)||!o.codes.length)throw Error('Jurnal antrean rusak');
 return {version:1,revision:o.revision,codes:parsePending(JSON.stringify(o.codes))};
}
