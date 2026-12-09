import {useEffect,useState} from 'react';
import {missing,type Batch,type Command} from '../domain/reference';
import {MAX_DRAFT_COMPONENTS,type ThermalDraft} from './thermal-draft';
type Props={batch:Batch;disabled:boolean;command:(c:Command)=>Promise<void>;prepare:(id:string)=>Promise<ThermalDraft>};
export default function PrintPanel({batch,disabled,command,prepare}:Props){
 const [selected,setSelected]=useState<string[]>([]),[message,setMessage]=useState(''),[reason,setReason]=useState(''),[draft,setDraft]=useState<ThermalDraft|null>(null),[busy,setBusy]=useState(false);
 const eligible=batch.units.filter(u=>missing(batch).includes(u.id)),job=batch.jobs.find(j=>j.phase==='planned'||j.phase==='generated');
 const valid=selected.filter(id=>eligible.some(u=>u.id===id)),count=eligible.filter(u=>valid.includes(u.id)).reduce((n,u)=>n+u.regions.length,0);
 useEffect(()=>{setDraft(null);setSelected([]);},[batch.rev]);
 async function apply(c:Command){try{await command(c);setMessage('Perubahan tersimpan di browser.');setReason('');}catch{setMessage('Tidak tersimpan. Muat ulang dan periksa kembali.');}}
 async function preview(){if(!job||job.phase!=='planned'||disabled||busy)return;setBusy(true);setDraft(null);setMessage('Membuat dan memeriksa draf secara lokal…');try{setDraft(await prepare(job.id));setMessage('Draf 100 × 150 mm: barcode dan ukuran cocok. Periksa isi lengkap; belum menjadi bukti cetak.');}catch(e){setMessage('Draf ditolak: '+(e instanceof Error?e.message:String(e)));}finally{setBusy(false);}}
 return <details className="r5-print"><summary><strong>Persiapan cetak (R5)</strong></summary>
 <p>Rekonsiliasi harus ditutup. Hanya resi hilang yang terpilih; seluruh komponen wajib disertakan. Tahap ini membuat draf pemeriksaan lokal, belum mengizinkan unduh atau konfirmasi cetak.</p>
 {!job&&<><p>{eligible.length} resi memenuhi syarat · {count} komponen dipilih (maks. {MAX_DRAFT_COMPONENTS})</p><div>{eligible.map(u=><label key={u.id}><input type="checkbox" disabled={disabled||busy} checked={valid.includes(u.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,u.id]:old.filter(id=>id!==u.id))}/> {u.identity.code} · {u.regions.length} komponen</label>)}</div><button id="r5-plan" disabled={disabled||busy||!valid.length||count>MAX_DRAFT_COMPONENTS} onClick={()=>void apply({kind:'plan',id:crypto.randomUUID(),units:valid})}>Simpan rencana cetak</button></>}
 {job&&<><p id="r5-job">{job.phase==='planned'?'Rencana tersimpan':'Artefak tercatat'} · {job.entries.reduce((n,e)=>n+e.regions.length,0)} komponen</p>
 <ol>{job.entries.map(e=><li key={e.unit}>{e.identity.carrier} · {e.identity.code} · {e.regions.length} komponen</li>)}</ol>
 <button id="r5-preview" disabled={disabled||busy||job.phase!=='planned'} onClick={()=>void preview()}>Periksa draf PDF</button>
 <label>Alasan batal <input id="r5-cancel-reason" maxLength={500} value={reason} disabled={disabled||busy} onChange={e=>setReason(e.target.value)}/></label>
 <button id="r5-cancel" disabled={disabled||busy||!reason.trim()} onClick={()=>void apply({kind:'cancel',id:job.id,reason:reason.trim()})}>Batalkan rencana</button></>}
 <p id="r5-message" role="status">{message}</p>
 {draft&&<div id="r5-review"><p>{draft.reviews.length} halaman · SHA-256 {draft.hash.slice(0,12)} · belum disimpan sebagai artefak cetak.</p>{draft.reviews.map(row=><section key={row.source.region}><strong>Halaman {row.source.outputPage} · {row.source.identity.code}</strong><div style={{display:'flex',gap:12,flexWrap:'wrap'}}><figure><figcaption>Sumber (wilayah terpilih)</figcaption><img src={row.sourcePreview} alt="Wilayah sumber" style={{maxWidth:210}}/></figure><figure><figcaption>Draf termal 100 × 150 mm</figcaption><img src={row.outputPreview} alt="Draf keluaran" style={{maxWidth:210}}/></figure></div></section>)}</div>}
 <details><summary>Riwayat rencana</summary><ol>{batch.jobs.map(j=><li key={j.id}>{j.phase} · {j.entries.length} resi</li>)}</ol></details>
 </details>;
}
