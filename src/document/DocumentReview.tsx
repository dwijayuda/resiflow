import {useState,useEffect,useRef} from 'react';
import {type Batch,type Document,type Command,type Region} from '../domain/reference';
import {draftOf,replacePageGrid,splitRegion,manualClassification,type DraftRegion} from './classification';
import {inspectRegion,inspectRegions,REVIEW_LIMITS,type Inspection} from './inspect';
import CorpusReview from './CorpusReview';

type Props={newWorkDisabled?:boolean;onDraftDirty?:(dirty:boolean)=>void;batch:Batch;disabled:boolean;load:(hash:string)=>Promise<Uint8Array>;commit:(c:Extract<Command,{kind:'classify'}>)=>Promise<void>};
export default function DocumentReview(props:Props){
 const [hash,setHash]=useState(''),[dirty,setDirty]=useState(false);
 useEffect(()=>{props.onDraftDirty?.(dirty);return()=>props.onDraftDirty?.(false);},[dirty,props.onDraftDirty]);
 const doc=props.batch.documents.find(d=>d.hash===hash)??props.batch.documents[0];
 if(!doc)return null;
 return <details id="r6-review" className="r3-review"><summary><strong>2 · Periksa dokumen dan komponen</strong></summary>
 <p>Profil otomatis belum tervalidasi dengan dokumen marketplace nyata. Kandidat bukan bukti identitas lengkap. Periksa secara manual sebelum menyimpan.</p>
 <label>Dokumen <select id="r3-document" value={doc.hash} disabled={props.disabled} onChange={e=>{if(dirty&&!confirm('Buang perubahan klasifikasi yang belum disimpan?'))return;setDirty(false);setHash(e.target.value);}}>{props.batch.documents.map((d,i)=><option key={d.hash} value={d.hash}>PDF {i+1} · {d.hash.slice(0,12)}</option>)}</select></label>
 <Editor key={props.batch.id+':'+doc.hash+':'+props.batch.rev} {...props} doc={doc} onDirty={setDirty}/>
 <CorpusReview key={props.batch.id+':'+props.batch.rev} batch={props.batch} disabled={props.disabled} load={props.load}/>
 </details>;
}
function Editor({batch,doc,disabled,load,commit,onDirty,newWorkDisabled=false}:Props&{doc:Document;onDirty:(dirty:boolean)=>void}){
 const [draft,setDraft]=useState(()=>draftOf(doc,batch.units)),[page,setPage]=useState(0),[rows,setRows]=useState(1),[cols,setCols]=useState(1);
 const [axis,setAxis]=useState<'x'|'y'>('y'),[cut,setCut]=useState('5000');
 const [regionId,setRegionId]=useState(''),[evidence,setEvidence]=useState<{id:string;result:Inspection}|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [cached,setCached]=useState<Map<string,Inspection>>(new Map()),[progress,setProgress]=useState(''),[dirty,setDirty]=useState(false);
 const running=useRef<AbortController|null>(null);
 useEffect(()=>()=>running.current?.abort(Error('Pemeriksaan dibatalkan')),[]);
 useEffect(()=>{onDirty(dirty);if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty,onDirty]);
 const regions=draft.filter(d=>d.region.page===page),selected=regions.find(d=>d.region.id===regionId)??regions[0];
 const blocked=disabled||busy||batch.session!=='open';
 // Reset evidence when the selected page or region changes; an old preview cannot be applied to another region.
 useEffect(()=>{setEvidence(null);},[page,selected?.region.id]);
 const patch=(change:Partial<DraftRegion>)=>{if(!selected)return;setDirty(true);setDraft(old=>old.map(d=>d.region.id===selected.region.id?{...d,...change}:d));};
 const disposition=(kind:Region['kind'])=>{if(selected)patch({region:{...selected.region,kind}});};
 async function inspect(){
  if(!selected||blocked||running.current)return;const control=new AbortController();running.current=control;setBusy(true);setEvidence(null);setMessage('');setProgress('');
  try{const result=await inspectRegion(await load(doc.hash),selected.region.page,selected.region.rect,control.signal);if(control.signal.aborted)return;setEvidence({id:selected.region.id,result});setMessage('Pemeriksaan selesai; seluruh kandidat belum tentu terbaca.');}
  catch(e){setMessage('Gagal: '+(e instanceof Error?e.message:String(e)));}finally{running.current=null;setBusy(false);}
 }
 const unresolved=draft.filter(d=>d.region.kind==='unresolved');
 function goTo(d:DraftRegion){setPage(d.region.page);setRegionId(d.region.id);setEvidence(null);}
 function nextUnresolved(){const at=draft.findIndex(d=>d.region.id===selected?.region.id);const next=draft.slice(at+1).find(d=>d.region.kind==='unresolved')??unresolved[0];if(next)goTo(next);}
 async function batchInspect(){
  if(blocked||running.current||!unresolved.length)return;
  const start=Math.max(0,unresolved.findIndex(d=>d.region.id===selected?.region.id));
  const targets=unresolved.slice(start,start+REVIEW_LIMITS.regions).map(d=>d.region);
  const control=new AbortController();running.current=control;setBusy(true);setProgress('0 / '+targets.length);setMessage('');
  try{
   const results=await inspectRegions(await load(doc.hash),targets,{signal:control.signal,onProgress:(n,total)=>setProgress(n+' / '+total)});
   if(control.signal.aborted)return;setCached(results);setMessage('Pencarian batch selesai; tidak ada klasifikasi otomatis.');
  }catch(e){setMessage('Gagal: '+(e instanceof Error?e.message:String(e)));}finally{running.current=null;setBusy(false);}
 }
 async function save(){
  if(blocked)return;setBusy(true);setMessage('');
  try{await commit(manualClassification(doc,draft));setDirty(false);}
  catch(e){setMessage('Gagal: '+(e instanceof Error?e.message:String(e)));}finally{setBusy(false);}
 }
 const shown=evidence?.id===selected?.region.id?evidence?.result:null;
 return <>
 <p id="r3-count">{draft.length} wilayah · {draft.filter(d=>d.region.kind==='unresolved').length} belum diselesaikan · {draft.filter(d=>d.region.kind==='component').length} komponen</p>
 <p id="r3-dirty">{dirty?'Klasifikasi belum disimpan':'Tidak ada perubahan klasifikasi yang belum disimpan'}</p>
 <div className="row">
 <button id="r3-batch-inspect" disabled={blocked||!unresolved.length} onClick={()=>void batchInspect()}>Cari kandidat (maks. 24 wilayah)</button>
 <button id="r3-next-unresolved" disabled={blocked||!unresolved.length} onClick={nextUnresolved}>Wilayah belum selesai berikutnya</button>
 <button id="r3-cancel" disabled={!busy||!running.current} onClick={()=>running.current?.abort(Error('Pemeriksaan dibatalkan'))}>Batalkan pencarian</button>
 <span id="r3-progress" role="status">{progress}</span>
 </div>
 {cached.size>0&&<details open><summary>Hasil pencarian batch (belum disetujui)</summary><ul id="r3-batch-results">{[...cached].map(([id,e])=>{const d=draft.find(x=>x.region.id===id);return d&&<li key={id}><button disabled={blocked} onClick={()=>goTo(d)}>Halaman {d.region.page+1} · {id}</button> · {e.proposed??'Perlu pemeriksaan'} · {d.region.kind}</li>;})}</ul><p>Hasil hanya saran. Lihat wilayah dan konfirmasi secara manual.</p></details>}
 <div className="row">
 <label>Halaman <select id="r3-page" value={page} disabled={blocked} onChange={e=>{setPage(Number(e.target.value));setRegionId('');}}>{Array.from({length:doc.pageCount},(_,i)=><option key={i} value={i}>{i+1}</option>)}</select></label>
 <label>Baris <input id="r3-rows" type="number" min="1" max="8" value={rows} disabled={blocked} onChange={e=>setRows(Number(e.target.value))}/></label>
 <label>Kolom <input id="r3-cols" type="number" min="1" max="8" value={cols} disabled={blocked} onChange={e=>setCols(Number(e.target.value))}/></label>
 <button id="r3-grid" disabled={blocked} onClick={()=>{try{setDraft(replacePageGrid(draft,page,rows,cols));setDirty(true);setCached(new Map());setRegionId('');setEvidence(null);setMessage('Pembagian halaman diubah; kelompok terkait perlu diperiksa ulang.');}catch(e){setMessage(String(e));}}}>Bagi halaman</button>
 </div>
 <p className="hint">Grid mencakup seluruh halaman. Jika pembagian tidak cocok, biarkan wilayah belum diselesaikan. Perubahan grid mengatur ulang komponen kelompok terkait. Simpan sebelum berpindah dokumen.</p>
 <div className="row"><label>Wilayah <select id="r3-region" disabled={blocked} value={selected?.region.id??''} onChange={e=>setRegionId(e.target.value)}>{regions.map((d,i)=><option key={d.region.id} value={d.region.id}>{i+1} · {d.region.kind} · {d.region.rect.join(',')}</option>)}</select></label><button id="r3-inspect" disabled={blocked||!selected} onClick={()=>void inspect()}>Lihat & cari kandidat</button></div>
 {selected&&<div className="row"><label>Arah potong <select id="r3-axis" value={axis} disabled={blocked} onChange={e=>setAxis(e.target.value as 'x'|'y')}><option value="x">Vertikal (X)</option><option value="y">Horizontal (Y)</option></select></label><label>Posisi 0–10000 <input id="r3-cut" type="number" min="1" max="9999" value={cut} disabled={blocked} onChange={e=>setCut(e.target.value)}/></label><button id="r3-split" disabled={blocked} onClick={()=>{try{setDraft(splitRegion(doc,draft,selected.region.id,axis,Number(cut)));setDirty(true);setCached(new Map());setEvidence(null);setRegionId('');setMessage('Wilayah dibagi; komponen terkait perlu diperiksa ulang.');}catch(e){setMessage('Gagal: '+String(e));}}}>Potong wilayah terpilih</button></div>}
 <svg aria-label="Peta wilayah halaman" viewBox="0 0 10000 10000" style={{width:'min(100%,240px)',height:'auto',border:'1px solid currentColor'}}>{regions.map(d=><g key={d.region.id}><rect x={d.region.rect[0]} y={d.region.rect[1]} width={d.region.rect[2]-d.region.rect[0]} height={d.region.rect[3]-d.region.rect[1]} fill={d.region.id===selected?.region.id?'#c7e6dc':'#f5f5f5'} stroke="#333" strokeWidth={45}/><title>{d.region.id} · {d.region.kind}</title></g>)}</svg>
 <p className="hint">Peta koordinat normalisasi (bukan rasio ukuran fisik halaman). Potongan individual tidak harus berjarak sama; periksa pratinjau setiap wilayah.</p>
 {shown&&<div className="r3-evidence">
 <img id="r3-preview" src={shown.preview} alt="Pratinjau wilayah PDF lokal"/>
 <p id="r3-geometry">Rotasi {shown.rotation}° · {shown.widthMm.toFixed(1)} × {shown.heightMm.toFixed(1)} mm (halaman)</p>
 <p id="r3-text">Teks: {shown.text.join(' · ')||'Tidak ada kandidat'}</p>
 <p id="r3-decoded">Barcode: {shown.decoded.join(' · ')||'Tidak terbaca'}</p>
 {shown.errors.length>0&&<p>{shown.errors.join(' · ')}</p>}
 <p id="r3-proposal">{shown.proposed?'Kandidat cocok: '+shown.proposed:'Tidak ada kandidat tunggal yang cocok'}</p>
 <button id="r3-use-candidate" disabled={blocked||!shown.proposed} onClick={()=>patch({code:shown.proposed??'',carrier:'spx'})}>Salin kandidat (belum disetujui)</button>
 </div>}
 {selected&&<div>
 <div className="row"><label>Status <select id="r3-kind" value={selected.region.kind} disabled={blocked} onChange={e=>disposition(e.target.value as Region['kind'])}><option value="unresolved">Belum diselesaikan</option><option value="component">Komponen resi (manual)</option><option value="nonlabel">Bukan label</option><option value="excluded">Dikecualikan dengan alasan</option></select></label></div>
 {selected.region.kind==='component'&&<div className="row"><label>Kurir <input id="r3-carrier" value={selected.carrier} disabled={blocked} maxLength={32} onChange={e=>patch({carrier:e.target.value})}/></label><label>Nomor resi <input id="r3-code" value={selected.code} disabled={blocked} maxLength={32} onChange={e=>patch({code:e.target.value})}/></label><label>Kelompok <input id="r3-group" value={selected.group} disabled={blocked} maxLength={100} onChange={e=>patch({group:e.target.value})}/></label></div>}
 {selected.region.kind!=='unresolved'&&<label>Alasan pemeriksaan / pengecualian <input id="r3-reason" value={selected.reason} disabled={blocked} maxLength={500} onChange={e=>patch({reason:e.target.value})}/></label>}
 </div>}
 <p>Gunakan ID kelompok, kurir, nomor resi dan alasan yang sama hanya jika semua wilayah benar-benar merupakan komponen resi yang sama. Tidak ada pengelompokan otomatis.</p>
 <button id="r3-save" disabled={blocked||newWorkDisabled} onClick={()=>void save()}>Simpan klasifikasi manual</button><button id="r3-discard" disabled={blocked||!dirty} onClick={()=>{if(confirm("Buang draf klasifikasi yang belum disimpan?")){setDraft(draftOf(doc,batch.units));setCached(new Map());setEvidence(null);setRegionId("");setDirty(false);setMessage("Draf dibuang; klasifikasi tersimpan tidak berubah.");}}}>Buang draf</button>
 <p id="r3-message" role="status" className={message.startsWith("Gagal:")?"r6-error":""}>{message}</p>
 </>;
}
