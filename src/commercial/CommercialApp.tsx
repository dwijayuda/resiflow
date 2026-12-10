import {useCallback,useEffect,useState} from 'react';
import WorkspacePanel from '../workspace/WorkspacePanel';
import {WorkspaceStore} from '../workspace/store';
import OfflineStatus from '../product/OfflineStatus';
import {accountProfile,allowed,assertPaid,paidCommit,readLedger,observeMembership,tickClock,completeLogin,refreshMembership,login,signOut,retryLogout,getOnlineSession,adminRequest,type Ledger} from './ledger';
import {stepUp} from './stepup';
type Account={accountId:string;email:string|null;status:string;paidThrough:number;revision:number;disabled:number};
type Preview={previewId:string;target:string;oldStatus:string;newStatus:string;oldPaidThrough:number;newPaidThrough:number;expiresAt:number};
const date=(s:number)=>s?new Date(s*1000).toLocaleString('id-ID',{timeZone:'UTC'})+' UTC':'—';
function AdminPanel({stepUpRequired}:{stepUpRequired:boolean}){
 const [accounts,setAccounts]=useState<Account[]>([]),[cursor,setCursor]=useState<string|null>(null),[target,setTarget]=useState(''),[action,setAction]=useState<'extend'|'suspend'|'reinstate'>('extend'),[term,setTerm]=useState<'30d'|'12m'>('30d'),[reference,setReference]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[operation,setOperation]=useState(''),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);try{await fn();}catch(e){setMsg(e instanceof Error?e.message:'Permintaan gagal');}finally{setBusy(false);}};
 const load=async(after:string|null)=>{const r=await adminRequest('/api/admin/accounts',{after}) as {accounts:Account[];next:string|null};setAccounts(r.accounts);setCursor(r.next);setTarget('');setPreview(null);setOperation('');setMsg('Daftar akun dibaca dari server.');};
 const reset=()=>{setPreview(null);setOperation('');};
 const selected=accounts.find(x=>x.accountId===target);
 return <section aria-label="Administrasi keanggotaan" className="r6-intro"><h2>Administrasi keanggotaan</h2><p>Verifikasi transfer di luar aplikasi. Pratinjau tidak menyimpan pembayaran. Operasi memerlukan autentikasi terbaru yang diverifikasi server.</p>
 {stepUpRequired&&<button id="r7c-admin-stepup" disabled={busy} onClick={()=>void run(async()=>{await stepUp();reset();setMsg('Autentikasi admin terverifikasi.');})}>Verifikasi admin dengan passkey</button>} <button id="r7-admin-load" disabled={busy} onClick={()=>void run(()=>load(null))}>Muat akun</button> <button disabled={busy||!cursor} onClick={()=>void run(()=>load(cursor))}>Halaman berikut</button>
 <label>Akun <select id="r7-admin-target" value={target} disabled={busy} onChange={e=>{setTarget(e.target.value);reset();}}><option value="">Pilih akun</option>{accounts.map(a=><option key={a.accountId} value={a.accountId} disabled={a.disabled!==0}>{a.email??a.accountId} · {a.status} · revisi {a.revision}</option>)}</select></label>
 {selected&&<p>Aktif sampai {date(selected.paidThrough)}.</p>}
 <label>Tindakan <select id="r7-admin-action" disabled={busy} value={action} onChange={e=>{setAction(e.target.value as typeof action);reset();}}><option value="extend">Perpanjang (pembayaran diverifikasi)</option><option value="suspend">Tangguhkan</option><option value="reinstate">Aktifkan kembali (belum kedaluwarsa)</option></select></label>
 {action==='extend'&&<><label>Masa <select id="r7-admin-term" value={term} disabled={busy} onChange={e=>{setTerm(e.target.value as typeof term);reset();}}><option value="30d">30 hari</option><option value="12m">12 bulan</option></select></label><label>Referensi transfer (contoh BANK:ABC123) <input id="r7-admin-ref" value={reference} maxLength={93} disabled={busy} onChange={e=>{setReference(e.target.value);reset();}}/></label></>}
 <button id="r7-admin-preview" disabled={busy||!selected||action==='extend'&&!reference.trim()} onClick={()=>void run(async()=>{if(!selected)return;const v=await adminRequest('/api/admin/preview',{target:selected.accountId,revision:selected.revision,action,...(action==='extend'?{term,paymentReference:reference}:{})}) as Preview;setPreview(v);setOperation(crypto.randomUUID());setMsg('Periksa perubahan sebelum menyimpan.');})}>Pratinjau perubahan</button>
 {preview&&<div id="r7-admin-preview-result"><p>{preview.oldStatus} → {preview.newStatus} · {date(preview.oldPaidThrough)} → {date(preview.newPaidThrough)}. Pratinjau berlaku hingga {date(preview.expiresAt)}.</p><button id="r7-admin-commit" disabled={busy} onClick={()=>{if(!confirm('Simpan perubahan keanggotaan ini? Untuk perpanjangan, pastikan pembayaran sudah diverifikasi.'))return;void run(async()=>{const r=await adminRequest('/api/admin/commit',{previewId:preview.previewId,operationId:operation}) as {operation_id:string;new_revision:number};setMsg('Tersimpan · bukti '+r.operation_id+' · revisi '+r.new_revision);setPreview(null);setOperation('');setAccounts([]);setTarget('');});}}>Simpan perubahan</button></div>}
 <p id="r7-admin-status" role="status">{msg}</p></section>;
}
export default function CommercialApp(){
 const [ledger,setLedger]=useState<Ledger|null>(()=>{try{return readLedger();}catch{return null;}}),[profile,setProfile]=useState(()=>{try{const id=readLedger()?.state.accountId;return id?accountProfile(id):'local';}catch{return 'local';}}),[safe,setSafe]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('Memeriksa status lokal…'),[admin,setAdmin]=useState(false),[stepUpRequired,setStepUpRequired]=useState(false),[email,setEmail]=useState<string|null>(null),[recovery,setRecovery]=useState<string[]>([]);
 const sync=useCallback(()=>{try{setLedger(readLedger());}catch{setLedger(null);setMessage('Status akun tidak dapat dibaca; pemulihan lokal tetap tersedia.');}},[]);
 const safeChange=useCallback((value:boolean)=>{setSafe(value);if(value)void WorkspaceStore.recoveryProfiles().then(setRecovery).catch(()=>{});},[]);
 const refresh=useCallback(async()=>{await completeLogin();const s=await refreshMembership();setAdmin(!!s?.admin);setStepUpRequired(s?.stepUpRequired===true);setEmail(s?.email??null);sync();},[sync]);
 useEffect(()=>{let live=true;const failed=location.hash==='#r7-auth-failed';if(failed)history.replaceState(history.state,'',location.pathname+location.search);const initial=async()=>{try{await retryLogout();await refresh();if(live)setMessage(failed?'Masuk tidak berhasil. Coba lagi atau batalkan proses masuk. Data lokal tetap tersedia.':'Status lokal diperiksa.');}catch{if(live)setMessage('Koneksi atau penyimpanan akun tidak tersedia.');}finally{sync();}};void initial();
 const off=observeMembership(sync),online=()=>void refresh().catch(()=>sync());
 window.addEventListener('online',online);const timer=window.setInterval(()=>void tickClock().catch(()=>sync()),5000);
 return()=>{live=false;off();window.removeEventListener('online',online);window.clearInterval(timer);};},[refresh,sync]);
 useEffect(()=>{if(!ledger?.state.accountId){setAdmin(false);setEmail(null);}},[ledger?.state.accountId]);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);try{await fn();setMessage('Status diperbarui.');}catch(e){setMessage(e instanceof Error?e.message:'Akun tidak tersedia');}finally{sync();setBusy(false);}};
 const active=ledger?.state.accountId??null,scope=active?accountProfile(active):null,paid=allowed(ledger,profile);
 function switchProfile(next:string){if(!safe||busy)return;setSafe(false);setProfile(next);}
 const status=ledger?.state.mode??'signed-out';
 return <><a className="r6-skip" href="#r6-main">Lewati ke workspace</a><header className="r6-header"><div className="brand"><span className="logo" aria-hidden="true">RF</span><div><h1>ResiFlow</h1><p>Workspace resi lokal · Keanggotaan</p></div></div></header>
 <main id="r6-main" tabIndex={-1} className="r6-main"><section className="r6-intro" aria-label="Akun dan keanggotaan"><h2>Akun dan keanggotaan</h2>
 <p id="r7-account-status" role="status">{status==='eligible'&&ledger?.state.grant?'Keanggotaan terverifikasi · '+date(ledger.state.grant.paidThrough):status==='logout-pending'?'Keluar lokal; pencabutan sesi menunggu koneksi':active?'Keanggotaan tidak aktif atau perlu verifikasi':'Belum masuk'}</p>
 {active&&<p>{email??active}</p>}{ledger?.pending&&<p>Proses masuk belum selesai. Jangan gunakan data akun lain.</p>}
 <p id="r7-message" role="status">{message}</p>
 <div className="row"><button id="r7-login" disabled={busy||!safe} onClick={()=>void run(login)}>{active?'Masuk ulang / ganti akun':'Masuk dengan Google'}</button>
 <button id="r7-refresh" disabled={busy||!active} onClick={()=>void run(refresh)}>Periksa keanggotaan</button>
 <button id="r7-logout" disabled={busy||!safe||(!active&&!ledger?.pending&&!ledger?.revocation&&!ledger?.cancelFlow)} onClick={()=>void run(signOut)}>Keluar</button></div>
 {(ledger?.revocation||ledger?.cancelFlow)&&<button id="r7-retry-logout" disabled={busy} onClick={()=>void run(retryLogout)}>Selesaikan keluar online</button>}
 <p>Keanggotaan hanya mengatur pekerjaan baru. Data, PDF sumber, cadangan, dan pemulihan tetap di perangkat. Masuk bukan enkripsi atau keamanan bersama perangkat.</p>
 <label>Ruang kerja <select id="r7-profile" value={profile} disabled={!safe||busy} onChange={e=>switchProfile(e.target.value)}><option value="local">Data lokal lama (pemulihan)</option>{[...new Set([...(ledger?.known??[]).map(accountProfile),...recovery.filter(p=>p!=='local'),...(profile!=='local'?[profile]:[])])].map(p=><option key={p} value={p}>{p===scope?'Akun aktif':'Pemulihan lokal '+p.slice(0,17)}</option>)}</select></label>
 {scope&&scope!==profile&&<button id="r7-open-account" disabled={!safe||busy} onClick={()=>switchProfile(scope)}>Buka ruang akun</button>}
 <p>Untuk memindahkan data lama ke akun aktif, ekspor .resiflow lalu buka salinan secara eksplisit. Riwayat lama tetap dikarantina; tidak ada pemindahan otomatis.</p>
 </section>{admin&&active&&<AdminPanel key={active} stepUpRequired={stepUpRequired}/>}<OfflineStatus/>
 <WorkspacePanel key={profile} access={{profile,paid,assertNew:()=>assertPaid(profile),commit:fn=>paidCommit(profile,fn),onSafeChange:safeChange}}/>
 </main><footer className="foot">ResiFlow · Simpan cadangan .resiflow secara berkala.</footer></>;
}
