const LIMIT={file:50*1024*1024,pages:500,backup:200*1024*1024,batchPages:1500};
const W=100/25.4*72,H=150/25.4*72;
const uid=()=>globalThis.crypto.randomUUID();
const normalize=x=>String(x??'').trim().toUpperCase();
const validCode=x=>typeof x==='string'&&/^[A-Z0-9]{8,32}$/.test(x)&&/\d/.test(x);
// No arbitrary token aliases, substring matches, or removal of internal punctuation.
function evidence(lines,barcodes){
 const candidates=new Set(), visible=new Set();
 for(const line of lines){
  const t=normalize(line);
  for(const m of t.matchAll(/\bSPX[A-Z]{0,3}\s*\d{8,18}\b/g)){
   const n=m[0].replace(/\s+/g,''); if(validCode(n))visible.add(n);
  }
  for(const m of t.matchAll(/(?:\b(?:NO\.?\s*RESI|NOMOR\s*RESI|TRACKING\s*(?:NO\.?|NUMBER)|AWB)\s*[:#-]?\s*)([A-Z0-9]{8,32})(?![A-Z0-9])/g))if(validCode(m[1]))candidates.add(m[1]);
 }
 const printed=[...new Set([...candidates,...visible])], decoded=[...new Set(barcodes.map(normalize).filter(validCode))];
 // Multiple apparent tracking numbers or conflicting text remain unresolved.
 const agreed=printed.length===1&&decoded.length===1&&decoded[0]===printed[0];
 return {printed,decoded,code:printed.length===1?printed[0]:null,verified:agreed};
}
function newBatch(name){return {id:uid(),name,created:Date.now(),documents:[],labels:[],jobs:[],events:[],finished:false,archived:false};}
function makeLabels(doc,pages){
 // Each page is accounted for. Repeated codes are reviewed explicitly; do not assume continuation.
 return pages.map((p,i)=>({id:uid(),docId:doc.id,pages:[i],code:p.code,verified:p.verified&&p.layoutOK,
  evidence:[p],layoutOK:p.layoutOK,layoutApproved:p.layoutOK,found:false,printed:false,excluded:false,crops:{},note:'',updated:Date.now()}));
}
function conflicts(b){const m=new Map();for(const l of b.labels)if(!l.excluded&&l.code){const a=m.get(l.code)||[];a.push(l.id);m.set(l.code,a);}return new Set([...m.values()].filter(a=>a.length>1).flat());}
function ready(b,l,c=conflicts(b)){return !l.excluded&&l.verified&&l.layoutApproved&&validCode(l.code)&&!c.has(l.id);}
function match(b,raw){const n=normalize(raw);if(!validCode(n))return {kind:'invalid'};const all=b.labels.filter(l=>!l.excluded&&l.code===n);if(all.length>1)return {kind:'ambiguous'};if(!all.length)return {kind:'notfound'};return ready(b,all[0])?{kind:'match',id:all[0].id}:{kind:'review'};}
function counts(b){const c=conflicts(b);let total=0,review=0,found=0,missing=0,printed=0,excluded=0;for(const l of b.labels){if(l.excluded){excluded++;continue;}total++;if(!ready(b,l,c))review++;else if(l.found)found++;else if(l.printed)printed++;else missing++;}return {total,review,found,missing,printed,excluded};}
function eligible(b){const c=conflicts(b);return b.labels.filter(l=>ready(b,l,c)&&!l.found&&!l.printed);}
function event(b,message){b.events.unshift({at:Date.now(),message});b.events=b.events.slice(0,500);}
function pending(b){return b.jobs.find(j=>j.state==='pending');}
function invalidate(b){if(pending(b))throw Error('Selesaikan atau batalkan pekerjaan cetak aktif terlebih dahulu.');b.finished=false;}
function scan(b,raw,{allPagesConfirmed=false}={}){if(pending(b))throw Error('Selesaikan pekerjaan cetak terlebih dahulu.');const m=match(b,raw);if(m.kind!=='match')return m;const l=b.labels.find(x=>x.id===m.id);if(l.found)return {kind:'already',code:l.code};if(l.pages.length>1&&!allPagesConfirmed)return {kind:'incomplete',code:l.code};l.found=true;l.updated=Date.now();event(b,'Label fisik ditemukan: '+l.code);return {kind:'found',code:l.code};}
function merge(b,baseId,ids){invalidate(b);const base=b.labels.find(l=>l.id===baseId);const other=b.labels.filter(l=>ids.includes(l.id)&&l.id!==baseId);if(!base||base.excluded||!other.length||other.some(l=>l.excluded||l.docId!==base.docId||l.found||l.printed)||base.found||base.printed)throw Error('Gabungkan hanya halaman aktif, dari PDF yang sama, yang belum ditemukan/dicetak.');for(const l of other){base.pages.push(...l.pages);base.evidence.push(...l.evidence);Object.assign(base.crops,l.crops);}base.pages.sort((a,b)=>a-b);base.verified=false;base.layoutApproved=false;b.labels=b.labels.filter(l=>!other.includes(l));event(b,'Halaman digabung manual. Verifikasi ulang diperlukan.');}
function validateBatch(b){
 if(!b||typeof b.id!=='string'||typeof b.name!=='string'||!Array.isArray(b.documents)||!Array.isArray(b.labels)||!Array.isArray(b.jobs)||!Array.isArray(b.events)||typeof b.finished!=='boolean'||typeof b.archived!=='boolean')throw Error('Struktur batch tidak valid.');
 const docs=new Map(),hashes=new Set(),used=new Set(),ids=new Set();for(const d of b.documents){if(!d||typeof d.id!=='string'||docs.has(d.id)||hashes.has(d.hash)||typeof d.name!=='string'||!/^[a-f0-9]{64}$/.test(d.hash)||!Number.isInteger(d.pageCount)||d.pageCount<1||d.pageCount>LIMIT.pages)throw Error('Dokumen tidak valid.');docs.set(d.id,d);hashes.add(d.hash);}
 for(const l of b.labels){if(!l||typeof l.id!=='string'||ids.has(l.id)||!docs.has(l.docId)||!Array.isArray(l.pages)||!l.pages.length||!Array.isArray(l.evidence)||!l.crops||typeof l.crops!=='object'||!['verified','layoutApproved','found','printed','excluded'].every(k=>typeof l[k]==='boolean')||(l.code!==null&&!validCode(l.code))||(l.verified&&!validCode(l.code)))throw Error('Rekaman label tidak valid.');ids.add(l.id);for(const p of l.pages){const k=l.docId+':'+p;if(!Number.isInteger(p)||p<0||p>=docs.get(l.docId).pageCount||used.has(k))throw Error('Halaman hilang, duplikat atau di luar batas.');used.add(k);if(l.crops[p])validateCrop(l.crops[p]);}for(const p of Object.keys(l.crops)){if(!l.pages.includes(Number(p)))throw Error('Crop tidak valid.');}}
 if(used.size!==[...docs.values()].reduce((n,d)=>n+d.pageCount,0)||used.size>LIMIT.batchPages)throw Error('Tidak semua halaman sumber tercatat atau batas batch terlampaui.');
 let jobs=0;const jobIds=new Set();for(const j of b.jobs){if(!j||typeof j.id!=='string'||jobIds.has(j.id)||!['pending','confirmed','partial','cancelled','interrupted'].includes(j.state)||!Array.isArray(j.entries)||!j.entries.length||!Array.isArray(j.confirmed))throw Error('Manifest cetak tidak valid.');jobIds.add(j.id);const seen=new Set();let next=1;for(const e of j.entries){if(typeof e.id!=='string'||seen.has(e.id)||!validCode(e.code)||!Array.isArray(e.pages)||!e.pages.length||!Array.isArray(e.output)||e.output.length!==e.pages.length||!e.output.every(n=>n===next++))throw Error('Manifest halaman tidak valid.');seen.add(e.id);if(j.state==='pending'){const l=b.labels.find(x=>x.id===e.id);if(!l||l.code!==e.code||l.docId!==e.docId||JSON.stringify(l.pages)!==JSON.stringify(e.pages)||!ready(b,l)||l.found||l.printed)throw Error('Pekerjaan cetak tidak konsisten.');}}if(new Set(j.confirmed).size!==j.confirmed.length||j.confirmed.some(id=>!seen.has(id))||(j.state==='pending'&&j.confirmed.length))throw Error('Konfirmasi cetak tidak valid.');if(j.state==='pending')jobs++;}if(jobs>1)throw Error('Lebih dari satu pekerjaan cetak aktif.');
 return true;
}
function validateCrop(c){if(!Array.isArray(c)||c.length!==4||c.some(x=>!Number.isFinite(x)||x<0||x>=1)||c[0]+c[2]>=.95||c[1]+c[3]>=.95)throw Error('Crop tidak valid.');return c;}
// Crop fractions in displayed orientation: left, top, right, bottom.
function placement(box,rotation,crop=[0,0,0,0]){validateCrop(crop);const r=((rotation%360)+360)%360;if(![0,90,180,270].includes(r))throw Error('Rotasi PDF tidak didukung.');const {x,y,width:w,height:h}=box;if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)throw Error('Ukuran halaman tidak valid.');const [l,t,rr,b]=crop;let left,top,right,bottom;if(r===0)[left,top,right,bottom]=[l,t,rr,b];if(r===90)[left,top,right,bottom]=[t,rr,b,l];if(r===180)[left,top,right,bottom]=[rr,b,l,t];if(r===270)[left,top,right,bottom]=[b,l,t,rr];const cw=w*(1-left-right),ch=h*(1-top-bottom);const sw=r%180?ch:cw,sh=r%180?cw:ch;const scale=Math.min(W/sw,H/sh);const dw=cw*scale,dh=ch*scale;const ox=(W-sw*scale)/2,oy=H-sh*scale;let dx=ox,dy=oy;if(r===90)dy+=dw;if(r===180){dx+=dw;dy+=dh;}if(r===270)dx+=dh;return {box:{left:x+w*left,bottom:y+h*bottom,right:x+w*(1-right),top:y+h*(1-top)},x:dx,y:dy,width:dw,height:dh,angle:-r};}
function manifest(labels){let n=1;return labels.map(l=>({id:l.id,code:l.code,docId:l.docId,pages:[...l.pages],output:l.pages.map(()=>n++)}));}
function finishJob(b,ids){const j=pending(b);if(!j)throw Error('Tidak ada pekerjaan cetak aktif.');const set=new Set(ids);if([...set].some(id=>!j.entries.some(e=>e.id===id)))throw Error('Konfirmasi di luar manifest.');for(const e of j.entries){if(set.has(e.id)){const l=b.labels.find(x=>x.id===e.id);if(!l||l.found||l.printed)throw Error('Status berubah.');l.printed=true;l.updated=Date.now();}}j.confirmed=[...set];j.state=set.size===j.entries.length?'confirmed':set.size?'partial':'cancelled';event(b,`${set.size}/${j.entries.length} resi dikonfirmasi lengkap tercetak.`);return j;}
async function sha(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export {LIMIT,W,uid,normalize,validCode,evidence,newBatch,makeLabels,conflicts,ready,match,counts,eligible,event,pending,invalidate,scan,merge,validateBatch,validateCrop,placement,manifest,finishJob,sha,H};
