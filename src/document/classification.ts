import {GRID,regionRef,validateDocument,type Document,type Region,type Unit,type Rect,type Command,type Identity} from '../domain/reference.ts';

// Layout hypotheses only. Until real anonymized corpus validation, no automatic approval.
export const AUTOMATIC_PROFILE_ENABLED=false;
export function spxCandidate(raw:string):string|null{
 // Deliberately narrow SPXID hypothesis, not a verified carrier-wide grammar.
 const rawToken=raw.trim();
 if(!/^[A-Za-z0-9]+$/.test(rawToken))return null;
 const s=rawToken.toUpperCase();return /^SPXID[0-9]{10,18}$/.test(s)?s:null;
}
export function textCandidates(raw:string):string[]{
 // Exact token boundaries; no concatenation of arbitrary text items or fuzzy aliases.
 const result=new Set<string>();
 for(const m of raw.matchAll(/(?<![\p{L}\p{N}_])SPXID[0-9]{10,18}(?![\p{L}\p{N}_])/giu)){
  const c=spxCandidate(m[0]);if(c)result.add(c);
 }
 return [...result];
}
export type CandidateEvidence={text:string[];decoded:string[];errors:string[]};
export function suggestion(e:CandidateEvidence):string|null{
 const a=[...new Set(e.text)],b=[...new Set(e.decoded.map(s=>spxCandidate(s)??'!unrecognized:'+s))];
 return e.errors.length===0&&a.length===1&&b.length===1&&a[0]===b[0]&&spxCandidate(a[0])?a[0]:null;
}
export type DraftRegion={region:Region;carrier:string;code:string;group:string;reason:string};
function requireThat(v:unknown,m:string):asserts v{if(!v)throw Error(m);}
export function pageGrid(page:number,rows:number,cols:number):Region[]{
 requireThat(Number.isInteger(page)&&page>=0&&Number.isInteger(rows)&&rows>=1&&rows<=8&&Number.isInteger(cols)&&cols>=1&&cols<=8,'Invalid page grid');
 const rs:Region[]=[];
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  const rect:Rect=[Math.floor(x*GRID/cols),Math.floor(y*GRID/rows),Math.floor((x+1)*GRID/cols),Math.floor((y+1)*GRID/rows)];
  rs.push({id:'p'+page+'-g'+rows+'x'+cols+'-'+y+'-'+x,page,rect,kind:'unresolved'});
 }
 return rs;
}
export function draftOf(doc:Document,units:Unit[]):DraftRegion[]{
 return doc.regions.map(region=>{
  const u=units.find(u=>u.regions.includes(regionRef(doc,region)));
  return {region:structuredClone(region),carrier:u?.identity.carrier??'spx',code:u?.identity.code??'',group:u?.id.startsWith('r3-'+doc.hash+'-')?u.id.slice(68):u?.id??region.id,reason:u?.evidence.kind==='manual'?u.evidence.reason:region.reason??''};
 });
}
export function replacePageGrid(draft:DraftRegion[],page:number,rows:number,cols:number):DraftRegion[]{
 // Replacing one page can split a prior group. Reset every surviving component of affected groups.
 const groups=new Set(draft.filter(d=>d.region.page===page&&d.region.kind==='component').map(d=>d.group));
 const retained=draft.filter(d=>d.region.page!==page).map(d=>groups.has(d.group)&&d.region.kind==='component'?{...d,region:{...d.region,kind:'unresolved' as const},code:'',reason:'',group:d.region.id}:d);
 return retained.concat(pageGrid(page,rows,cols).map(region=>({region,carrier:'spx',code:'',group:region.id,reason:''}))).sort((a,b)=>a.region.page-b.region.page);
}
export function manualClassification(doc:Document,draft:DraftRegion[]):Extract<Command,{kind:'classify'}>{
 const regions:Region[]=[],groups=new Map<string,Unit>();
 for(const d of draft){
  const r:Region={id:d.region.id,page:d.region.page,rect:d.region.rect,kind:d.region.kind};
  if(r.kind==='excluded'||r.kind==='nonlabel'){
   requireThat(d.reason.trim().length>0&&d.reason.length<=500,'Alasan pengecualian wajib');r.reason=d.reason.trim();
  }
  if(r.kind==='component'){
   requireThat(/^[A-Za-z][A-Za-z0-9-]{0,31}$/.test(d.carrier.trim())&&/^[A-Za-z0-9]{8,32}$/.test(d.code.trim()),'Identitas ASCII wajib');
   const identity:Identity={carrier:d.carrier.trim().toLowerCase(),code:d.code.trim().toUpperCase()};
   requireThat(/^[a-z][a-z0-9-]{0,31}$/.test(identity.carrier)&&/^[A-Z0-9]{8,32}$/.test(identity.code)&&/\d/.test(identity.code),'Identitas resi tidak valid');
   requireThat(d.reason.trim().length>0&&d.reason.length<=500,'Alasan pemeriksaan wajib');
   requireThat(/^[a-zA-Z0-9_-]{1,100}$/.test(d.group),'ID kelompok tidak valid');
   const old=groups.get(d.group);
   if(old){
    requireThat(old.identity.carrier===identity.carrier&&old.identity.code===identity.code,'Identitas dalam kelompok berbeda');
    requireThat(old.evidence.kind==='manual'&&old.evidence.reason===d.reason.trim(),'Alasan dalam kelompok harus sama');
    old.regions.push(regionRef(doc,r));
   }else groups.set(d.group,{id:'r3-'+doc.hash+'-'+d.group,identity,regions:[regionRef(doc,r)],evidence:{kind:'manual',reason:d.reason.trim()}});
  }
  regions.push(r);
 }
 validateDocument({...doc,regions});
 return {kind:'classify',hash:doc.hash,regions,units:[...groups.values()]};
}

// Split a selected rectangular region at an absolute displayed-page coordinate.
// T-junctions are allowed, so labels do not have to occupy an equal grid.
export function splitRegion(doc:Document,draft:DraftRegion[],id:string,axis:'x'|'y',cut:number):DraftRegion[]{
 const selected=draft.find(d=>d.region.id===id);requireThat(selected,'Wilayah tidak ditemukan');
 requireThat(axis==='x'||axis==='y','Sumbu tidak valid');
 const r=selected.region,at=axis==='x'?0:1;
 requireThat(Number.isInteger(cut)&&cut>r.rect[at]&&cut<r.rect[at+2],'Potongan harus di dalam wilayah');
 requireThat(draft.filter(d=>d.region.page===r.page).length<64,'Maksimal 64 wilayah per halaman');
 const left=[...r.rect] as [number,number,number,number],right=[...r.rect] as [number,number,number,number];left[at+2]=cut;right[at]=cut;
 const used=new Set(draft.map(d=>d.region.id));let seq=0;
 function fresh(rect:Rect):DraftRegion{let next:string;do{next='p'+r.page+'-s'+seq++;}while(used.has(next));used.add(next);return {region:{id:next,page:r.page,rect,kind:'unresolved'},carrier:'spx',code:'',group:next,reason:''};}
 const result=draft.flatMap(d=>d.region.id===id?[fresh(left),fresh(right)]:selected.region.kind==='component'&&d.region.kind==='component'&&d.group===selected.group?[{...d,region:{id:d.region.id,page:d.region.page,rect:d.region.rect,kind:'unresolved' as const},code:'',reason:'',group:d.region.id}]:[d]);
 validateDocument({...doc,regions:result.map(d=>d.region)});
 return result;
}
