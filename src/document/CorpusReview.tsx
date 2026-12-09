import {useEffect,useRef,useState} from 'react';
import type {Batch} from '../domain/reference';
import {inspectRegions,REVIEW_LIMITS} from './inspect';
import {parseTruth,countDocument,accumulate,emptyCounts,summary,type TruthSet} from './evaluation';
import {parseShipmentTruth,countShipments,sumShipments,zeroShipments,shipmentSummary,type ShipmentTruth} from './shipment-evaluation';
import {PROFILE_ID} from './profiles';
type Report=ReturnType<typeof summary>|ReturnType<typeof shipmentSummary>;
function downloadJSON(name:string,value:unknown){
 const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export default function CorpusReview({batch,load,disabled}:{batch:Batch;load:(hash:string)=>Promise<Uint8Array>;disabled:boolean}){
 const [truth,setTruth]=useState<TruthSet|ShipmentTruth|null>(null),[report,setReport]=useState<Report|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const running=useRef<AbortController|null>(null);
 useEffect(()=>()=>running.current?.abort(Error('Evaluasi dibatalkan')),[]);
 const reset=()=>{setTruth(null);setReport(null);};
 async function run(){
  if(!truth||busy||disabled||running.current)return;
  const controller=new AbortController();running.current=controller;setBusy(true);setReport(null);
  try{
   let development=emptyCounts(),holdout=emptyCounts(),devShipments=zeroShipments(),holdShipments=zeroShipments(),done=0;
   for(const d of truth.documents){
    if(controller.signal.aborted)throw controller.signal.reason;
    setMessage('Evaluasi dokumen '+(done+1)+' / '+truth.documents.length);
    const bytes=await load(d.hash),observed=new Map<string,string|null>();
    for(let i=0;i<d.regions.length;i+=REVIEW_LIMITS.regions){
     const findings=await inspectRegions(bytes,d.regions.slice(i,i+REVIEW_LIMITS.regions),{signal:controller.signal});
     for(const [id,v] of findings)observed.set(id,v.proposed);
    }
    if('shipments' in d){const c=countShipments(d,observed);if(d.split==='development')devShipments=sumShipments(devShipments,c);else holdShipments=sumShipments(holdShipments,c);}else{const c=countDocument(d,observed);if(d.split==='development')development=accumulate(development,c);else holdout=accumulate(holdout,c);}done++;
   }
   if(controller.signal.aborted)throw controller.signal.reason;
   setReport(truth.version===2?shipmentSummary(truth.source,devShipments,holdShipments):summary(truth.source,development,holdout));setMessage('Evaluasi kandidat selesai; bukan validasi persetujuan otomatis.');
  }catch{setReport(null);setMessage('Evaluasi gagal atau dibatalkan; tidak ada laporan parsial.');}
  finally{running.current=null;setBusy(false);}
 }
 return <details className="r3-corpus"><summary>Evaluasi korpus lokal (R3)</summary>
 <p>Gunakan hanya dokumen sintetis atau dokumen nyata yang telah dianonimkan dan disetujui untuk evaluasi. Manifest ground truth tetap di perangkat. Pisahkan development dan holdout sebelum menjalankan evaluasi. Tidak ada unggahan atau perubahan klasifikasi.</p>
 <button disabled={disabled||busy||batch.documents.length<2} id="r3-truth-template" onClick={()=>downloadJSON('r3-ground-truth-local.json',{version:1,source:'synthetic',permissionConfirmed:false,frozenBeforeEvaluation:false,documents:batch.documents.slice(0,100).map(d=>({hash:d.hash,split:'development',regions:d.regions.map(r=>({id:r.id,page:r.page,rect:r.rect,expected:null}))}))})}>Unduh template ground truth (privat)</button>
 <button disabled={disabled||busy||batch.documents.length<2} id="r3-shipment-template" onClick={()=>downloadJSON('r3-shipment-truth-local.json',{version:2,source:'synthetic',permissionConfirmed:false,frozenBeforeEvaluation:false,profile:PROFILE_ID,documents:batch.documents.slice(0,100).map(d=>({hash:d.hash,split:'development',cohort:'set-cohort',regions:d.regions.map(r=>({id:r.id,page:r.page,rect:r.rect,role:'unsupported',shipment:null})),shipments:[]}))})}>Unduh template shipment v2 (privat)</button>
 <p>V2 membandingkan himpunan komponen lengkap per resi dan memisahkan cohort development/holdout. Profil SPX masih hipotesis; tidak ada persetujuan otomatis.</p>
 <label> Manifest lokal <input id="r3-truth-file" type="file" accept=".json,application/json" disabled={disabled||busy} onChange={async e=>{const f=e.target.files?.[0];e.target.value='';reset();if(!f)return;try{if(f.size>1024*1024)throw Error('Manifest terlalu besar');const raw=await f.text();const version=JSON.parse(raw)?.version;setTruth(version===2?parseShipmentTruth(raw,batch.documents):parseTruth(raw,batch.documents));setMessage('Manifest valid secara struktur; provenans belum diverifikasi.');}catch(err){setMessage('Gagal: '+(err instanceof Error?err.message:'Manifest tidak valid'));}}}/></label>
 <button id="r3-truth-run" disabled={disabled||busy||!truth} onClick={()=>void run()}>Jalankan evaluasi lokal</button>
 <button disabled={!busy} id="r3-truth-cancel" onClick={()=>running.current?.abort()}>Batalkan</button>
 <p id="r3-truth-message" role="status">{message}</p>
 {report&&<><pre id="r3-truth-report" className="r2-claims">{JSON.stringify(report,null,2)}</pre><button id="r3-truth-export" onClick={()=>downloadJSON('r3-aggregate-suggestions.json',report)}>Unduh ringkasan agregat</button><p>Ringkasan tidak berisi nama file, hash dokumen, resi, pratinjau atau data pelanggan. Provenans dan risiko pengungkapan agregat tetap harus diperiksa sebelum dibagikan. Cakupan persetujuan otomatis belum diukur.</p></>}
 </details>;
}
