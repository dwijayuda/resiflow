import {useState,useEffect} from 'react';
import {type Batch,type Document,type Command,type Region} from '../domain/reference';
import {draftOf,replacePageGrid,manualClassification,type DraftRegion} from './classification';
import {inspectRegion,type Inspection} from './inspect';

type Props={batch:Batch;disabled:boolean;load:(hash:string)=>Promise<Uint8Array>;commit:(c:Extract<Command,{kind:'classify'}>)=>Promise<void>};
export default function DocumentReview(props:Props){
 const [hash,setHash]=useState('');
 const doc=props.batch.documents.find(d=>d.hash===hash)??props.batch.documents[0];
 if(!doc)return null;
 return <details className="r3-review"><summary><strong>Pemeriksaan dokumen lokal (R3)</strong></summary>
 <p>Profil otomatis belum tervalidasi dengan dokumen marketplace nyata. Kandidat bukan bukti identitas lengkap. Periksa secara manual sebelum menyimpan.</p>
 <label>Dokumen <select id="r3-document" value={doc.hash} disabled={props.disabled} onChange={e=>setHash(e.target.value)}>{props.batch.documents.map((d,i)=><option key={d.hash} value={d.hash}>PDF {i+1} · {d.hash.slice(0,12)}</option>)}</select></label>
 <Editor key={props.batch.id+':'+doc.hash+':'+props.batch.rev} {...props} doc={doc}/>
 </details>;
}
function Editor({batch,doc,disabled,load,commit}:Props&{doc:Document}){
 const [draft,setDraft]=useState(()=>draftOf(doc,batch.units)),[page,setPage]=useState(0),[rows,setRows]=useState(1),[cols,setCols]=useState(1);
 const [regionId,setRegionId]=useState(''),[evidence,setEvidence]=useState<{id:string;result:Inspection}|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const regions=draft.filter(d=>d.region.page===page),selected=regions.find(d=>d.region.id===regionId)??regions[0];
 const blocked=disabled||busy||batch.session!=='open';
 // Reset evidence when the selected page or region changes; an old preview cannot be applied to another region.
 useEffect(()=>{setEvidence(null);},[page,selected?.region.id]);
 const patch=(change:Partial<DraftRegion>)=>{if(!selected)return;setDraft(old=>old.map(d=>d.region.id===selected.region.id?{...d,...change}:d));};
 const disposition=(kind:Region['kind'])=>{if(selected)patch({region:{...selected.region,kind}});};
 async function inspect(){
  if(!selected||blocked)return;setBusy(true);setEvidence(null);setMessage('');
  try{const result=await inspectRegion(await load(doc.hash),selected.region.page,selected.region.rect);setEvidence({id:selected.region.id,result});setMessage('Pemeriksaan selesai; seluruh kandidat belum tentu terbaca.');}
  catch(e){setMessage('Gagal: '+(e instanceof Error?e.message:String(e)));}finally{setBusy(false);}
 }
 async function save(){
  if(blocked)return;setBusy(true);setMessage('');
  try{await commit(manualClassification(doc,draft));}
  catch(e){setMessage('Gagal: '+(e instanceof Error?e.message:String(e)));}finally{setBusy(false);}
 }
 const shown=evidence?.id===selected?.region.id?evidence?.result:null;
 return <>
 <p id="r3-count">{draft.length} wilayah · {draft.filter(d=>d.region.kind==='unresolved').length} belum diselesaikan · {draft.filter(d=>d.region.kind==='component').length} komponen</p>
 <div className="row">
 <label>Halaman <select id="r3-page" value={page} disabled={blocked} onChange={e=>{setPage(Number(e.target.value));setRegionId('');}}>{Array.from({length:doc.pageCount},(_,i)=><option key={i} value={i}>{i+1}</option>)}</select></label>
 <label>Baris <input id="r3-rows" type="number" min="1" max="8" value={rows} disabled={blocked} onChange={e=>setRows(Number(e.target.value))}/></label>
 <label>Kolom <input id="r3-cols" type="number" min="1" max="8" value={cols} disabled={blocked} onChange={e=>setCols(Number(e.target.value))}/></label>
 <button id="r3-grid" disabled={blocked} onClick={()=>{try{setDraft(replacePageGrid(draft,page,rows,cols));setRegionId('');setEvidence(null);setMessage('Pembagian halaman diubah; kelompok terkait perlu diperiksa ulang.');}catch(e){setMessage(String(e));}}}>Bagi halaman</button>
 </div>
 <p className="hint">Grid mencakup seluruh halaman. Jika pembagian tidak cocok, biarkan wilayah belum diselesaikan. Perubahan grid mengatur ulang komponen kelompok terkait. Simpan sebelum berpindah dokumen.</p>
 <div className="row"><label>Wilayah <select id="r3-region" disabled={blocked} value={selected?.region.id??''} onChange={e=>setRegionId(e.target.value)}>{regions.map((d,i)=><option key={d.region.id} value={d.region.id}>{i+1} · {d.region.kind} · {d.region.rect.join(',')}</option>)}</select></label><button id="r3-inspect" disabled={blocked||!selected} onClick={()=>void inspect()}>Lihat & cari kandidat</button></div>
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
 <button id="r3-save" disabled={blocked} onClick={()=>void save()}>Simpan klasifikasi manual</button>
 <p id="r3-message" role="status">{message}</p>
 </>;
}
