import {sessionCookie,sha256} from './auth.ts';
import {parseIntent,proposal,uuid,object,requireValue,Rejected,type Status} from './policy.ts';
export interface Env {DB:D1Database;ASSETS?:Fetcher;APP_ORIGIN:string;AUTH_GENERATION?:string;CSRF_KEY?:string;PKCE_KEY?:string;RATE_LIMIT?:RateLimit;GOOGLE_CLIENT_ID?:string;GOOGLE_CLIENT_SECRET?:string;}
export type Actor={account_id:string;email:string|null;status:Status;paid_through:number;revision:number;admin:number;verified_auth_at:number|null;server_time:number;staging:number;stepup_at:number|null;browser_hash:string|null;login_flow:string|null;token:string;hash:string};
const actorSQL=`SELECT a.id account_id,a.email,m.status,m.paid_through,m.revision,
 COALESCE(r.active,0) admin,s.verified_auth_at,s.browser_hash,s.login_flow,unixepoch() server_time,
 EXISTS(SELECT 1 FROM staging_policy) staging,
 (SELECT f.verified_at FROM staging_fresh_proof f WHERE f.token_hash=s.token_hash AND f.account_id=s.account_id AND f.generation=s.generation) stepup_at
 FROM sessions s JOIN accounts a ON a.id=s.account_id AND a.disabled=0
 JOIN memberships m ON m.account_id=a.id LEFT JOIN admin_roles r ON r.account_id=a.id
 WHERE s.token_hash=? AND s.generation=? AND s.revoked_at IS NULL
 AND s.expires_at>unixepoch() AND s.last_seen>unixepoch()-86400
 AND (NOT EXISTS(SELECT 1 FROM staging_policy) OR EXISTS(SELECT 1 FROM staging_audience q WHERE q.subject=a.subject AND q.enabled=1))`;
export async function actor(request:Request,env:Env):Promise<Actor>{
 requireValue(env.AUTH_GENERATION&&/^[a-zA-Z0-9_-]{16,128}$/.test(env.AUTH_GENERATION),503,'configuration_unavailable');
 const token=sessionCookie(request),hash=await sha256(token);
 const row=await env.DB.prepare(actorSQL).bind(hash,env.AUTH_GENERATION).first<Omit<Actor,'token'|'hash'>>();
 requireValue(row,401,'unauthenticated');return {...row,token,hash};
}
export function admin(a:Actor,fresh=true){requireValue(a.admin===1,403,'forbidden');if(fresh){requireValue(a.staging===0||a.staging===1,503,'configuration_unavailable');if(a.staging===1)requireValue(a.stepup_at!==null&&a.stepup_at<=a.server_time&&a.stepup_at>a.server_time-900,403,'stepup_required');else requireValue(a.verified_auth_at!==null&&a.verified_auth_at>=a.server_time-900&&a.verified_auth_at<=a.server_time+60,403,'reauthentication_required');}}
export async function snapshot(a:Actor,env:Env){
 return {accountId:a.account_id,email:a.email,status:a.status,paidThrough:a.paid_through,revision:a.revision,serverTime:a.server_time,entitled:a.status==='active'&&a.paid_through>a.server_time,admin:a.admin===1,sessionTag:a.login_flow,...(a.staging===1?{stepUpRequired:a.admin===1}:{})};
}
export async function createPreview(env:Env,a:Actor,body:unknown){
 admin(a);const i=parseIntent(body);
 // Read target at primary. This preview does not authorize a later write.
 const m=await env.DB.prepare('SELECT m.status,m.paid_through,m.revision,unixepoch() now FROM memberships m JOIN accounts t ON t.id=m.account_id AND t.disabled=0 WHERE m.account_id=? AND (NOT EXISTS(SELECT 1 FROM staging_policy) OR EXISTS(SELECT 1 FROM staging_audience q WHERE q.subject=t.subject AND q.enabled=1))').bind(i.target).first<{status:Status;paid_through:number;revision:number;now:number}>();
 requireValue(m,404,'not_found');const p=proposal(m,i,m.now),id=crypto.randomUUID();
 if(i.paymentReference){const used=await env.DB.prepare('SELECT 1 used FROM membership_ops WHERE payment_reference=?').bind(i.paymentReference).first();requireValue(!used,409,'payment_reference_used');}
 // Bound expiry; only server constructs preview. The commit trigger repeats all authority and CAS checks.
 await env.DB.prepare('DELETE FROM membership_previews WHERE id IN(SELECT id FROM membership_previews WHERE expires_at<=unixepoch() LIMIT 100)').run();
 await env.DB.prepare(`INSERT INTO membership_previews(id,actor,target,token_hash,generation,action,term,payment_reference,reason,expected_revision,old_status,old_expiry,new_status,new_expiry,basis,expires_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,a.account_id,i.target,a.hash,env.AUTH_GENERATION,i.action,i.term??null,i.paymentReference??null,p.reason,i.revision,m.status,m.paid_through,p.status,p.paidThrough,m.now,m.now+120).run();
 return {previewId:id,target:i.target,action:i.action,revision:i.revision,oldStatus:m.status,oldPaidThrough:m.paid_through,newStatus:p.status,newPaidThrough:p.paidThrough,basis:m.now,expiresAt:m.now+120};
}
type Receipt={operation_id:string;preview_id:string;actor:string;target:string;action:string;term:string|null;payment_reference:string|null;reason:string;previous_revision:number;new_revision:number;previous_status:string;new_status:string;previous_expiry:number;new_expiry:number;committed_at:number};
async function receipt(env:Env,op:string){return env.DB.prepare('SELECT * FROM membership_ops WHERE operation_id=?').bind(op).first<Receipt>();}
function matchReceipt(r:Receipt,a:Actor,preview:string){requireValue(r.actor===a.account_id&&r.preview_id===preview,409,'operation_conflict');return r;}
export async function commit(env:Env,request:Request,a:Actor,body:unknown){
 admin(a);const o=object(body,['operationId','previewId']),op=uuid(o.operationId),preview=uuid(o.previewId);
 const existing=await receipt(env,op);
 if(existing){const latest=await actor(request,env);admin(latest);return matchReceipt(existing,latest,preview);}
 try{
  // A single statement triggers guard, audit insertion, revision advance, and
  // transient command deletion. A late constraint/guard failure aborts all effects.
  await env.DB.prepare('INSERT INTO membership_commands(operation_id,preview_id,token_hash,generation) VALUES(?,?,?,?)').bind(op,preview,a.hash,env.AUTH_GENERATION).run();
 }catch(e){
  // Distinguish a lost/racing response from a genuinely rejected operation.
  // No error string or reference is returned to caller.
  const latest=await actor(request,env);admin(latest);
  const committed=await receipt(env,op);if(committed)return matchReceipt(committed,latest,preview);
  // Only known guard/uniqueness errors map to conflict; outage stays unavailable.
  const message=e instanceof Error?e.message:String(e);
  if(/membership_guard|receipt_count|revision_count|UNIQUE constraint failed|constraint failed/i.test(message))throw new Rejected(409,'mutation_conflict');
  throw new Rejected(503,'service_unavailable');
 }
 const committed=await receipt(env,op);requireValue(committed,503,'commit_receipt_unavailable');
 // Reauthorize before disclosing receipt; if revoked after commit, durable effect
 // remains auditable and response is denied, not falsely reported as rolled back.
 const latest=await actor(request,env);admin(latest);return matchReceipt(committed,latest,preview);
}
export async function touch(env:Env,a:Actor){
 await env.DB.prepare(`UPDATE sessions SET last_seen=unixepoch() WHERE token_hash=? AND generation=? AND revoked_at IS NULL AND expires_at>unixepoch() AND last_seen>unixepoch()-86400 AND last_seen<=unixepoch()-300 AND EXISTS(SELECT 1 FROM accounts WHERE id=account_id AND disabled=0)`).bind(a.hash,env.AUTH_GENERATION).run();
}
export async function revoke(env:Env,a:Actor){
 const statements:D1PreparedStatement[]=[];
 if(a.browser_hash)for(const table of ['auth_challenges','browser_flows'])statements.push(env.DB.prepare('DELETE FROM '+table+' WHERE browser_hash=? AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND generation=? AND revoked_at IS NULL)').bind(a.browser_hash,a.hash,env.AUTH_GENERATION));
 statements.push(env.DB.prepare('UPDATE sessions SET revoked_at=unixepoch() WHERE token_hash=? AND generation=? AND revoked_at IS NULL').bind(a.hash,env.AUTH_GENERATION));
 await env.DB.batch(statements);
}
export async function listAccounts(env:Env,request:Request,a:Actor,payload:unknown){
 admin(a,a.staging===1);const o=object(payload,['after']);const after=o.after===null?'':uuid(o.after);
 const rows=await env.DB.prepare('SELECT a.id accountId,a.email,m.status,m.paid_through paidThrough,m.revision,a.disabled FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE a.id>? AND (NOT EXISTS(SELECT 1 FROM staging_policy) OR EXISTS(SELECT 1 FROM staging_audience q WHERE q.subject=a.subject AND q.enabled=1)) ORDER BY a.id LIMIT 51').bind(after).all<{accountId:string;email:string|null;status:Status;paidThrough:number;revision:number;disabled:number}>();
 const latest=await actor(request,env);admin(latest,latest.staging===1);const page=rows.results.slice(0,50);
 return {accounts:page,next:rows.results.length>50?page[page.length-1].accountId:null};
}
