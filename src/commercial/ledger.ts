import {empty,selectAccount,logout,logoutConfirmed,beginRefresh,finishRefresh,observeClock,permits,type Entitlement,type Result} from '../../commercial/src/entitlement.ts';
import {UUID} from '../../commercial/src/policy.ts';
const KEY='resiflow-r7-commercial-v1',LOCK=KEY,ENV='commercial-v1',HEX=/^[0-9a-f]{64}$/;
const wall=()=>Math.floor(Date.now()/1000);
type Session={accountId:string;email:string|null;status:'active'|'inactive'|'suspended';paidThrough:number;revision:number;serverTime:number;entitled:boolean;admin:boolean;csrf:string;sessionTag:string;stepUpRequired?:boolean};
type Pending={flowId:string;expires:number};
type PendingLogout={accountId:string;sessionTag:string};
export type Ledger={version:1;origin:string;instance:string;state:Entitlement;sessionTag:string|null;known:string[];pending:Pending|null;revocation:PendingLogout|null;cancelFlow:string|null};
const int=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799;
const tag=(s:unknown):s is string=>typeof s==='string'&&HEX.test(s);
const uid=(s:unknown):s is string=>typeof s==='string'&&UUID.test(s);
function initial():Ledger{return {version:1,origin:location.origin,instance:crypto.randomUUID(),state:empty(ENV),sessionTag:null,known:[],pending:null,revocation:null,cancelFlow:null};}
function valid(l:Ledger):boolean{
 if(!l||l.version!==1||l.origin!==location.origin||!uid(l.instance)||!Array.isArray(l.known)||l.known.length>500||!l.known.every(uid)||new Set(l.known).size!==l.known.length)return false;
 const s=l.state;if(!s||s.environment!==ENV||!['signed-out','checking','eligible','denied','reverify','logout-pending'].includes(s.mode)||![s.generation,s.issued,s.barrier,s.settled,s.serverTime,s.maxWall].every(int)||!Number.isSafeInteger(s.revision)||s.revision< -1||s.barrier>s.issued||s.settled>s.issued)return false;
 if(s.accountId===null?l.sessionTag!==null:!uid(s.accountId)||!tag(l.sessionTag)||!l.known.includes(s.accountId))return false;
 const g=s.grant;if(g!==null&&(!g||![g.revision,g.serverTime,g.paidThrough,g.receivedWall].every(int)||g.revision!==s.revision||g.serverTime!==s.serverTime||g.paidThrough<=g.serverTime||g.receivedWall>s.maxWall||s.mode!=='eligible'||!s.accountId))return false;
 if(s.mode==='eligible'&&!g)return false;
 if(l.pending!==null&&(!l.pending||!tag(l.pending.flowId)||!int(l.pending.expires)||s.accountId!==null))return false;
 if(l.cancelFlow!==null&&(!tag(l.cancelFlow)||s.mode!=='logout-pending'))return false;
 if(l.revocation!==null&&(!l.revocation||!uid(l.revocation.accountId)||!tag(l.revocation.sessionTag)||s.mode!=='logout-pending'))return false;
 return true;
}
export function readLedger():Ledger|null{const raw=localStorage.getItem(KEY);if(raw===null)return null;const l=JSON.parse(raw) as Ledger;if(!valid(l))throw Error('Status keanggotaan lokal tidak valid. Data workspace tidak dihapus.');return l;}
function persist(l:Ledger){if(!valid(l))throw Error('Status lokal tidak valid');localStorage.setItem(KEY,JSON.stringify(l));window.dispatchEvent(new Event('resiflow-membership-change'));return l;}
async function locked<T>(fn:()=>Promise<T>|T):Promise<T>{if(!navigator.locks)throw Error('Browser tidak mendukung penguncian akun. Ekspor tetap tersedia.');return navigator.locks.request(LOCK,{mode:'exclusive'},fn);}
function ledger(){return readLedger()??persist(initial());}
export function observeMembership(listener:()=>void){
 const change=(e:StorageEvent)=>{if(e.key===KEY||e.key===null)listener();};window.addEventListener('storage',change);window.addEventListener('resiflow-membership-change',listener);window.addEventListener('focus',listener);
 return()=>{window.removeEventListener('storage',change);window.removeEventListener('resiflow-membership-change',listener);window.removeEventListener('focus',listener);};
}
export function accountProfile(id:string){return 'acct-'+id;}
export function allowed(l:Ledger|null,profile:string){return !!l?.state.accountId&&accountProfile(l.state.accountId)===profile&&permits(l.state,'new-work',wall());}
export function assertPaid(profile:string){if(!allowed(readLedger(),profile))throw Error('Keanggotaan belum aktif untuk ruang kerja ini. Ekspor dan pemulihan tetap tersedia.');}
export async function paidCommit<T>(profile:string,fn:(authorize:()=>void)=>Promise<T>):Promise<T>{
 return locked(async()=>{const l=ledger(),observed=observeClock(l.state,wall());persist({...l,state:observed});assertPaid(profile);return fn(()=>assertPaid(profile));});
}
export async function tickClock(){await locked(()=>{const l=ledger();if(!l.state.accountId)return;const next=observeClock(l.state,wall());if(JSON.stringify(next)!==JSON.stringify(l.state))persist({...l,state:next});});}
type Reply={kind:'ok';data:unknown}|{kind:'denied';status:number}|{kind:'transient'}|{kind:'invalid'};
async function request(path:string,method:'GET'|'POST'='GET',data:unknown={},headers:Record<string,string>={}):Promise<Reply>{
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),8000);
 try{
  const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',redirect:'manual',signal:ctrl.signal,headers:{...headers,...(method==='POST'?{'Content-Type':'application/json'}:{})},body:method==='POST'?JSON.stringify(data):undefined});
  if(r.status===401||r.status===403)return {kind:'denied',status:r.status};
  if(r.status===429||r.status>=500)return {kind:'transient'};
  if(!r.ok||r.type==='opaqueredirect'||!r.headers.get('content-type')?.includes('application/json'))return {kind:'invalid'};
  const text=await r.text();if(text.length>65536)return {kind:'invalid'};return {kind:'ok',data:JSON.parse(text)};
 }catch(e){return e instanceof SyntaxError?{kind:'invalid'}:{kind:'transient'};}finally{clearTimeout(timer);}
}
function session(r:Reply):Session|null{
 if(r.kind!=='ok'||!r.data||typeof r.data!=='object'||Array.isArray(r.data))return null;const x=r.data as Session;
 if(!uid(x.accountId)||!tag(x.sessionTag)||!tag(x.csrf)||!(x.email===null||typeof x.email==='string'&&x.email.length<=254)||typeof x.admin!=='boolean'||(x.stepUpRequired!==undefined&&typeof x.stepUpRequired!=='boolean')||!['active','inactive','suspended'].includes(x.status)||![x.paidThrough,x.revision,x.serverTime].every(int)||typeof x.entitled!=='boolean'||x.entitled!==(x.status==='active'&&x.paidThrough>x.serverTime)||x.status==='inactive'&&x.paidThrough!==0)return null;
 return x;
}
export async function completeLogin():Promise<void>{
 const capture=await locked(()=>{const l=ledger();if(!l.pending)return null;if(l.pending.expires<wall()){persist({...l,pending:null});return null;}return {instance:l.instance,generation:l.state.generation,flow:l.pending.flowId,startedWall:wall()};});
 if(!capture)return;
 const r=await request('/api/session'),s=session(r);
 if(!s||s.sessionTag!==capture.flow)return;
 await locked(()=>{const l=ledger();if(l.instance!==capture.instance||l.state.generation!==capture.generation||l.pending?.flowId!==capture.flow)return;
  const next=selectAccount(l.state,s.accountId,wall()),f=beginRefresh(next),state=finishRefresh(f.state,f.request,{kind:'snapshot',value:s},wall(),capture.startedWall);
  const known=[...new Set([...l.known,s.accountId])];if(known.length>500)throw Error('Batas profil lokal tercapai');
  persist({...l,state,sessionTag:s.sessionTag,known,pending:null,revocation:null,cancelFlow:null});});
}
export async function refreshMembership():Promise<Session|null>{
 const cap=await locked(()=>{const l=ledger();if(!l.state.accountId||!l.sessionTag||l.pending||l.revocation)return null;const f=beginRefresh(l.state);persist({...l,state:f.state});return {instance:l.instance,tag:l.sessionTag,refresh:f.request,startedWall:wall()};});
 if(!cap)return null;
 let r=await request('/api/session'),s=session(r);
 // A verified inactive/suspended/expired GET is already authoritative.
 // Do not replace it with a subsequent transient POST failure.
 if(s&&s.entitled&&s.accountId===cap.refresh.accountId&&s.sessionTag===cap.tag){r=await request('/api/session/refresh','POST',{}, {'x-resiflow-csrf':s.csrf});s=session(r);}
 const matching=!!s&&s.sessionTag===cap.tag&&s.accountId===cap.refresh.accountId;
 const result:Result=matching?{kind:'snapshot',value:s}:r.kind==='denied'?{kind:'denied'}:r.kind==='transient'?{kind:'transient'}:{kind:'invalid'};
 return locked(()=>{const l=ledger();if(l.instance!==cap.instance||l.sessionTag!==cap.tag)return null;const state=finishRefresh(l.state,cap.refresh,result,wall(),cap.startedWall);persist({...l,state});return matching&&state.accountId===s!.accountId?s:null;});
}
export async function login():Promise<void>{
 const destination=await locked(async()=>{let l=ledger();
  // Serialize with logout. A deliberate new login may supersede an offline
  // pending revocation; old cookies never become local authority without a
  // successful callback matching this exact newly issued flow tag.
  l=persist({...l,state:logout(l.state,false),sessionTag:null,pending:null,revocation:null,cancelFlow:null});
  const h={'x-resiflow-auth':'1'},prep=await request('/auth/prepare','POST',{},h);
  if(prep.kind!=='ok'||!tag((prep.data as {csrf?:unknown})?.csrf))throw Error('Masuk tidak tersedia. Sambungkan kembali.');
  const start=await request('/auth/start','POST',{}, {...h,'x-resiflow-csrf':(prep.data as {csrf:string}).csrf});
  if(start.kind!=='ok')throw Error('Masuk tidak tersedia. Coba lagi.');
  const v=start.data as {flowId?:unknown;authorizationUrl?:unknown};if(!tag(v.flowId)||typeof v.authorizationUrl!=='string')throw Error('Respons masuk tidak valid');
  const u=new URL(v.authorizationUrl),isGoogle=u.origin==='https://accounts.google.com'&&u.pathname==='/o/oauth2/v2/auth';
  // Local HTTP navigation is permitted only on the local loopback origin,
  // not a synthetic identity implementation or an entitlement bypass.
  const local=(location.hostname==='127.0.0.1'||location.origin==='http://localhost:8787')&&u.origin==='http://127.0.0.2:8788'&&u.pathname==='/authorize';
  if(!isGoogle&&!local)throw Error('Penyedia identitas tidak valid');
  persist({...l,pending:{flowId:v.flowId,expires:wall()+300}});return u.toString();});
 location.assign(destination);
}
async function revokePending(l:Ledger):Promise<Ledger>{
 if(!l.revocation)return l;const r=await request('/api/session'),s=session(r);
 if(r.kind==='denied'&&r.status===401)return persist({...l,state:logoutConfirmed(l.state,l.state.generation),revocation:null});
 if(!s||s.accountId!==l.revocation.accountId||s.sessionTag!==l.revocation.sessionTag)return l;
 const out=await request('/api/logout','POST',{}, {'x-resiflow-csrf':s.csrf});
 if(out.kind==='ok'&&(out.data as {revoked?:unknown})?.revoked===true||out.kind==='denied'&&out.status===401)return persist({...l,state:logoutConfirmed(l.state,l.state.generation),revocation:null});
 return l;
}
async function cancelPending(l:Ledger):Promise<Ledger>{
 if(!l.cancelFlow)return l;
 const prep=await request('/auth/prepare','POST',{}, {'x-resiflow-auth':'1'});
 if(prep.kind!=='ok'||!tag((prep.data as {csrf?:unknown})?.csrf))return l;
 const out=await request('/auth/cancel','POST',{flowId:l.cancelFlow},{'x-resiflow-auth':'1','x-resiflow-csrf':(prep.data as {csrf:string}).csrf});
 if(out.kind==='ok'&&(out.data as {cancelled?:unknown})?.cancelled===true)return persist({...l,state:logoutConfirmed(l.state,l.state.generation),cancelFlow:null});
 return l;
}
export async function signOut():Promise<void>{
 await locked(async()=>{let l=ledger();if(l.revocation){await revokePending(l);return;}if(l.cancelFlow){await cancelPending(l);return;}
  const prior=l.state.accountId&&l.sessionTag?{accountId:l.state.accountId,sessionTag:l.sessionTag}:null,cancelFlow=l.pending?.flowId??null;
  l=persist({...l,state:logout(l.state,!!prior||!!cancelFlow),sessionTag:null,pending:null,revocation:prior,cancelFlow});if(prior)await revokePending(l);else if(cancelFlow)await cancelPending(l);});
}
export async function retryLogout(){await locked(async()=>{const l=ledger();if(l.revocation)await revokePending(l);else if(l.cancelFlow)await cancelPending(l);});}
export async function adminRequest(path:'/api/admin/accounts'|'/api/admin/preview'|'/api/admin/commit'|'/api/admin/stepup/start'|'/api/admin/stepup/finish',payload:unknown){
 // Never use local admin cache for authorization. Hold the commercial
 // transition lock for the bounded request to avoid sending a different session.
 return locked(async()=>{const l=ledger();if(!l.state.accountId||!l.sessionTag||l.revocation||l.pending)throw Error('Masuk diperlukan');
  const s=session(await request('/api/session'));if(!s||s.accountId!==l.state.accountId||s.sessionTag!==l.sessionTag||!s.admin)throw Error('Akses admin ditolak');
  const r=await request(path,'POST',payload,{'x-resiflow-csrf':s.csrf});if(r.kind!=='ok')throw Error('Permintaan admin ditolak atau hasil belum diketahui. Periksa status sebelum mengulang.');return r.data;});
}
export async function getOnlineSession(){const l=readLedger();if(!l?.state.accountId||!l.sessionTag)return null;const s=session(await request('/api/session'));return s&&s.accountId===l.state.accountId&&s.sessionTag===l.sessionTag?s:null;}
