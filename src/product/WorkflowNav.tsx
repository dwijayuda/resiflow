import type {Batch} from '../domain/reference';
export default function WorkflowNav({batch,quarantined}:{batch:Batch|undefined;quarantined:boolean}){
 function go(id:string){const section=document.getElementById(id);if(!section)return;if(section instanceof HTMLDetailsElement){section.open=true;section.querySelector('summary')?.focus();}else section.focus();section.scrollIntoView({block:'start'});}
 const unresolved=batch?.documents.reduce((n,d)=>n+d.regions.filter(r=>r.kind==='unresolved').length,0)??0;
 const canOperate=!!batch&&!quarantined;
 return <section className="r6-workflow" aria-label="Langkah pekerjaan"><h2>Langkah pekerjaan</h2><p>{quarantined?'Salinan hanya untuk pemeriksaan. Buat salinan sumber untuk bekerja.':batch?'Batch dipilih · '+unresolved+' wilayah belum diselesaikan · '+batch.uncertain.length+' resi perlu periksa ulang.':'Pilih atau buat batch terlebih dahulu.'}</p><div className="r6-steps">
 <button type="button" disabled={!canOperate||!batch.documents.length} onClick={()=>go('r6-review')}>2. Periksa dokumen</button><button type="button" disabled={!canOperate} onClick={()=>go('r6-reconcile')}>3. Rekonsiliasi</button><button type="button" disabled={!canOperate} onClick={()=>go('r6-print')}>4. Cetak termal</button><button type="button" onClick={()=>go('r6-report')}>Riwayat & laporan</button><button type="button" onClick={()=>go('r6-backup')}>5. Simpan cadangan</button>
 </div><p className="hint">Tombol langkah hanya berpindah tampilan. Aturan bukti, revisi dan kelayakan cetak tetap berlaku.</p></section>;
}
