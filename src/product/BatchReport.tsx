import {useState} from 'react';
import type {Batch} from '../domain/reference';
import {summarize,searchBatches} from './report';
export default function BatchReport({batches,quarantined,disabled,select,download}:{batches:Batch[];quarantined:boolean;disabled:boolean;select:(id:string)=>void;download:()=>Promise<void>}){
 const [query,setQuery]=useState('');const results=searchBatches(batches,query);
 return <details id="r6-report" className="r6-report"><summary>Riwayat batch & laporan lokal</summary>
 <p>{quarantined?'Riwayat impor: hanya pemeriksaan, bukan bukti operasional.':'Ringkasan revisi tersimpan. Ditemukan dan dicetak adalah jenis bukti terpisah; bukan bukti pengiriman.'}</p>
 <label>Cari nomor batch atau nomor resi lengkap <input id="r6-search" type="search" maxLength={100} value={query} onChange={e=>setQuery(e.target.value)}/></label>
 {query.trim()&&<div id="r6-search-results" aria-live="polite">{results.length?results.map(r=><p key={r.id}>Batch {r.number} · {r.exactMatches} kecocokan resi persis <button disabled={disabled||quarantined} onClick={()=>select(r.id)}>Buka batch {r.number}</button></p>):<p>Tidak ada kecocokan persis.</p>}</div>}
 <div className="r6-table" role="region" aria-label="Ringkasan batch" tabIndex={0}><table><caption>Ringkasan seluruh batch pada workspace ini</caption><thead><tr>{['Batch','Revisi','Halaman','Wilayah belum selesai','Resi','Ditemukan','Dicetak','Periksa ulang','Layak direncanakan'].map(x=><th key={x} scope="col">{x}</th>)}</tr></thead><tbody>{batches.map((b,i)=>{const s=summarize(b,i,quarantined);return <tr key={b.id}><th scope="row">{s.batch}</th>{[s.revision,s.pages,s.unresolved,s.units,s.found,s.printed,s.uncertain,s.eligible].map((v,j)=><td key={j}>{v}</td>)}</tr>;})}</tbody></table></div>
 <button id="r6-report-download" disabled={disabled} onClick={()=>void download()}>Unduh ringkasan CSV</button><p className="hint">CSV berisi hitungan dan kategori tetap, tanpa nomor resi, nama file atau data penerima. Gunakan .resiflow untuk cadangan lengkap. Laporan tidak mengubah status.</p></details>;
}
