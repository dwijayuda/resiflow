// Pure noncredential UI policy. The future browser adapter must serialize/CAS
// this state across tabs and persist before using it; never server authority.
import {UUID} from './policy.ts';
export const GRACE=7*86400;
type Mode='signed-out'|'checking'|'eligible'|'denied'|'reverify'|'logout-pending';
type Grant={revision:number;serverTime:number;paidThrough:number;receivedWall:number};
export type Entitlement={environment:string;accountId:string|null;generation:number;issued:number;barrier:number;settled:number;revision:number;serverTime:number;maxWall:number;mode:Mode;grant:Grant|null};
export type Refresh={environment:string;accountId:string;generation:number;sequence:number};
export type Result={kind:'snapshot';value:unknown}|{kind:'denied'}|{kind:'transient'}|{kind:'invalid'};
export type Capability='new-work'|'read-export'|'settle-existing';
const time=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=253402300799;
const count=(n:number)=>{if(!Number.isSafeInteger(n)||n<0||n>=Number.MAX_SAFE_INTEGER)throw Error('generation exhausted');return n+1;};
export function empty(environment:string):Entitlement{if(!/^[a-zA-Z0-9_-]{1,80}$/.test(environment))throw Error('environment');return {environment,accountId:null,generation:0,issued:0,barrier:0,settled:0,revision:-1,serverTime:0,maxWall:0,mode:'signed-out',grant:null};}
// Called only by a verified deliberate login/account-selection transition;
// local profile text must never invoke this as proof of identity.
export function selectAccount(s:Entitlement,id:string,wall:number):Entitlement{if(!UUID.test(id)||!time(wall))throw Error('account context');return {...empty(s.environment),accountId:id,generation:count(s.generation),maxWall:wall,mode:'checking'};}
export function logout(s:Entitlement,pending=true):Entitlement{return {...empty(s.environment),generation:count(s.generation),mode:pending?'logout-pending':'signed-out'};}
export function logoutConfirmed(s:Entitlement,generation:number):Entitlement{return s.mode==='logout-pending'&&s.generation===generation?{...s,mode:'signed-out'}:s;}
export function beginRefresh(s:Entitlement):{state:Entitlement;request:Refresh}{
 if(!s.accountId||s.mode==='signed-out'||s.mode==='logout-pending')throw Error('no account context');
 const issued=count(s.issued);return {state:{...s,issued},request:{environment:s.environment,accountId:s.accountId,generation:s.generation,sequence:issued}};
}
function matching(s:Entitlement,r:Refresh){return s.environment===r.environment&&s.accountId===r.accountId&&s.generation===r.generation&&Number.isSafeInteger(r.sequence)&&r.sequence>s.barrier&&r.sequence<=s.issued;}
function block(s:Entitlement,mode:'denied'|'reverify',revision=s.revision,serverTime=s.serverTime):Entitlement{return {...s,grant:null,mode,barrier:s.issued,settled:s.issued,revision:Math.max(s.revision,revision),serverTime:Math.max(s.serverTime,serverTime)};}
export function observeClock(s:Entitlement,wall:number):Entitlement{
 if(!time(wall)||wall<s.maxWall)return s.accountId?block(s,'reverify'):s;
 return {...s,maxWall:wall};
}
type Snapshot={accountId:string;status:'inactive'|'active'|'suspended';revision:number;serverTime:number;paidThrough:number;entitled:boolean};
function parseSnapshot(v:unknown):Snapshot|null{
 if(!v||typeof v!=='object'||Array.isArray(v))return null;
 const x=v as Record<string,unknown>;
 if(typeof x.accountId!=='string'||!UUID.test(x.accountId)||(x.status!=='active'&&x.status!=='inactive'&&x.status!=='suspended')||!time(x.revision)||!time(x.serverTime)||!time(x.paidThrough)||typeof x.entitled!=='boolean'||x.entitled!==(x.status==='active'&&x.paidThrough>x.serverTime)||x.status==='inactive'&&x.paidThrough!==0)return null;
 return {accountId:x.accountId,status:x.status,revision:x.revision,serverTime:x.serverTime,paidThrough:x.paidThrough,entitled:x.entitled};
}
export function finishRefresh(s:Entitlement,r:Refresh,result:Result,wall:number,startedWall=wall):Entitlement{
 if(!matching(s,r))return s;
 // An authoritative denial from any still-relevant in-flight request
 // invalidates ALL earlier-issued requests, even a later-started success.
 if(result.kind==='denied')return block(observeClock(s,wall),'denied');
 const value=result.kind==='snapshot'?parseSnapshot(result.value):null;
 if(value&&value.accountId===s.accountId&&!value.entitled)return block(observeClock(s,wall),'denied',value.revision,value.serverTime);
 if(r.sequence!==s.issued||r.sequence<=s.settled)return s;
 if(result.kind==='transient')return observeClock({...s,settled:s.issued},wall);
 if(!value||value.accountId!==s.accountId||!time(wall)||!time(startedWall)||startedWall>wall||value.revision<s.revision||value.serverTime<s.serverTime)return block(observeClock(s,wall),'reverify');
 // A fresh validated server snapshot can establish a new conservative
 // local clock anchor after detected rollback. Never extend from an error.
 return {...s,mode:'eligible',settled:s.issued,revision:value.revision,serverTime:value.serverTime,maxWall:wall,grant:{revision:value.revision,serverTime:value.serverTime,paidThrough:value.paidThrough,receivedWall:startedWall}};
}
export function permits(s:Entitlement,capability:Capability,wall:number):boolean{
 // Existing-job recovery is still subject to all domain guards. This
 // function does NOT authorize a new plan, generate, or repeated download.
 if(capability==='read-export'||capability==='settle-existing')return true;
 const g=s.grant;if(s.mode!=='eligible'||!g||!s.accountId||!time(wall)||wall<s.maxWall||wall<g.receivedWall)return false;
 const estimate=g.serverTime+(wall-g.receivedWall);
 return estimate<Math.min(g.serverTime+GRACE,g.paidThrough);
}
