// Offline planning only. No DB/network handle or destructive command.
// Private snapshots contain account metadata; never publish them.
import {need,keys,digest,sha,uuid,int,text,unique,canonical} from './core.mjs';
import {validatePlan} from './config.mjs';
import {proposal,parseIntent} from '../../src/policy.ts';
const fields={
 accounts:['id','issuer','subject','email','disabled','created_at'],
 memberships:['account_id','status','paid_through','revision'],
 membership_ops:['operation_id','preview_id','actor','target','action','term','payment_reference','reason','previous_revision','new_revision','previous_status','new_status','previous_expiry','new_expiry','committed_at']
};
const expiry=v=>int(v,0,253402300799),count=v=>int(v,0,Number.MAX_SAFE_INTEGER),flag=v=>v===0||v===1;
const status=v=>['inactive','active','suspended'].includes(v);
const by=(a,b)=>a<b?-1:a>b?1:0;
export const transientTables=Object.freeze(['sessions','auth_challenges','browser_flows','login_commands','membership_previews','membership_commands','staging_challenges','staging_proofs','staging_proof_commands','staging_credentials']);
export function normalizedSnapshot(s){
 keys(s,Object.keys(fields),'backup_shape');
 for(const [table,cols] of Object.entries(fields)){need(Array.isArray(s[table])&&s[table].length<=100000,'backup_rows');for(const r of s[table])keys(r,cols,'backup_column');}
 const a=s.accounts,m=s.memberships,o=s.membership_ops;
 for(const r of a)need(uuid(r.id)&&r.issuer==='https://accounts.google.com'&&text(r.subject,1,255)&&(r.email===null||text(r.email,1,254))&&flag(r.disabled)&&count(r.created_at),'account_row');
 unique(a.map(r=>r.id));unique(a.map(r=>r.subject));const ids=new Set(a.map(r=>r.id));
 for(const r of m)need(ids.has(r.account_id)&&status(r.status)&&expiry(r.paid_through)&&count(r.revision)&&(r.status!=='inactive'||r.paid_through===0),'membership_row');
 unique(m.map(r=>r.account_id));need(m.length===a.length,'membership_coverage');
 const byTarget=new Map();
 for(const r of o){
  need(uuid(r.operation_id)&&uuid(r.preview_id)&&ids.has(r.actor)&&ids.has(r.target)&&count(r.previous_revision)&&count(r.new_revision)&&r.new_revision===r.previous_revision+1&&status(r.previous_status)&&['active','suspended'].includes(r.new_status)&&expiry(r.previous_expiry)&&expiry(r.new_expiry)&&expiry(r.committed_at),'receipt_row');
  need(r.action==='extend'?r.term!==null&&r.payment_reference!==null:r.term===null&&r.payment_reference===null,'receipt_action_fields');
  const list=byTarget.get(r.target)??[];list.push(r);byTarget.set(r.target,list);
 }
 unique(o.map(r=>r.operation_id));unique(o.map(r=>r.preview_id));unique(o.filter(r=>r.payment_reference!==null).map(r=>r.payment_reference));
 for(const row of m){
  let state={status:'inactive',paid_through:0,revision:0};
  for(const r of (byTarget.get(row.account_id)??[]).sort((x,y)=>x.new_revision-y.new_revision)){
   need(r.previous_revision===state.revision&&r.previous_status===state.status&&r.previous_expiry===state.paid_through,'receipt_chain');
   // Preview basis is not in durable receipt. Bound it using original 120s
   // preview lifetime; do not invent the original timestamp.
   let intent,low,high;
   try{intent=parseIntent({target:r.target,revision:r.previous_revision,action:r.action,...(r.action==='extend'?{term:r.term,paymentReference:r.payment_reference}:{})});
    need(r.action!=='extend'||intent.paymentReference===r.payment_reference,'noncanonical_payment_ref');
    low=proposal(state,intent,Math.max(0,r.committed_at-120));
    high=r.action==='extend'?proposal(state,intent,r.committed_at):low;
   }catch{throw Error('receipt_policy');}
   need(low.status===r.new_status&&low.reason===r.reason&&r.new_expiry>=low.paidThrough&&r.new_expiry<=high.paidThrough,'receipt_transition');
   state={status:r.new_status,paid_through:r.new_expiry,revision:r.new_revision};
  }
  need(state.status===row.status&&state.paid_through===row.paid_through&&state.revision===row.revision,'receipt_membership_mismatch');
 }
 return {accounts:[...a].sort((x,y)=>by(x.id,y.id)),memberships:[...m].sort((x,y)=>by(x.account_id,y.account_id)),membership_ops:[...o].sort((x,y)=>by(x.target,y.target)||x.new_revision-y.new_revision||by(x.operation_id,y.operation_id))};
}
function normalizedAuthority(a,s,plan){
 keys(a,['sourceDatabaseId','origin','snapshotSha256','revision','audience','roles','retiredCredentialIds','credentialInventoryComplete'],'authority_shape');
 need(a.sourceDatabaseId===plan.databaseId&&a.origin===plan.origin&&a.snapshotSha256===digest(s)&&sha(a.revision)&&a.credentialInventoryComplete===true,'authority_scope');
 for(const list of [a.audience,a.roles,a.retiredCredentialIds])need(Array.isArray(list)&&list.length<=100000,'authority_rows');
 const accounts=new Map(s.accounts.map(x=>[x.id,x]));
 for(const r of a.audience){keys(r,['subject','enabled']);need(text(r.subject,1,255)&&flag(r.enabled),'audience_row');}
 unique(a.audience.map(r=>r.subject));const audience=new Map(a.audience.map(r=>[r.subject,r.enabled]));
 need(s.accounts.every(r=>audience.has(r.subject)),'audience_history_missing');
 for(const r of a.roles){keys(r,['account_id','active']);const account=accounts.get(r.account_id);need(account&&flag(r.active)&&(!r.active||account.disabled===0&&audience.get(account.subject)===1),'role_reconciliation');}
 unique(a.roles.map(r=>r.account_id));
 need(a.retiredCredentialIds.every(v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,512}$/.test(v)),'retired_ids');
 unique(a.retiredCredentialIds);
 return {...a,audience:[...a.audience].sort((x,y)=>by(x.subject,y.subject)),roles:[...a.roles].sort((x,y)=>by(x.account_id,y.account_id)),retiredCredentialIds:[...a.retiredCredentialIds].sort()};
}
export function snapshotDigest(snapshot){return digest(normalizedSnapshot(snapshot));}
export function authorityDigest(authority,snapshot,plan){return digest(normalizedAuthority(authority,normalizedSnapshot(snapshot),plan));}
function expectedCounts(s,a){return {accounts:s.accounts.length,memberships:s.memberships.length,membership_ops:s.membership_ops.length,admin_roles:a.roles.length,staging_audience:a.audience.length,staging_policy:1,...Object.fromEntries(transientTables.map(t=>[t,0]))};}
export function prepareDisposableRestore(plan,snapshot,authority,approval){
 validatePlan(plan);const s=normalizedSnapshot(snapshot),a=normalizedAuthority(authority,s,plan);
 keys(approval,['sourceDatabaseId','targetDatabaseId','latestSnapshotSha256','latestAuthoritySha256','oldGenerationSha256','newGenerationSha256','sourceQuiesced','targetEmpty','targetDetached','targetDisposable','reviewRef'],'restore_scope');
 need(approval.sourceDatabaseId===plan.databaseId&&approval.targetDatabaseId===plan.restoreDatabaseId&&approval.targetDatabaseId!==approval.sourceDatabaseId&&approval.reviewRef===plan.approvalRef,'restore_wrong_target');
 need(approval.sourceQuiesced===true&&approval.targetEmpty===true&&approval.targetDetached===true&&approval.targetDisposable===true,'restore_not_isolated');
 need(sha(approval.latestSnapshotSha256)&&approval.latestSnapshotSha256===digest(s)&&sha(approval.latestAuthoritySha256)&&approval.latestAuthoritySha256===digest(a),'restore_stale_or_tampered');
 need(sha(approval.oldGenerationSha256)&&sha(approval.newGenerationSha256)&&approval.oldGenerationSha256!==approval.newGenerationSha256,'restore_generation_not_rotated');
 const statements=[{sql:'INSERT INTO staging_policy(id,origin,rp_id) VALUES(1,?,?)',params:[plan.origin,new URL(plan.origin).hostname]}];
 const insert=(table,cols,rows)=>{for(const row of rows)statements.push({sql:'INSERT INTO '+table+'('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')',params:cols.map(c=>row[c])});};
 insert('staging_audience',['subject','enabled'],a.audience);insert('accounts',fields.accounts,s.accounts);
 for(const row of s.memberships)statements.push({sql:'UPDATE memberships SET status=?,paid_through=?,revision=? WHERE account_id=?',params:[row.status,row.paid_through,row.revision,row.account_id]});
 insert('membership_ops',fields.membership_ops,s.membership_ops);insert('admin_roles',['account_id','active'],a.roles);
 // No sessions, challenges, proofs, preview/command rows or credential rows
 // imported. ALL prior credentials stay retired in separate trusted ledger.
 // Returned statements are private proposals, never automatically executed.
 return {mode:'disposable-restore-plan-not-authorized',snapshotSha256:digest(s),authoritySha256:digest(a),retiredCredentialIds:[...a.retiredCredentialIds],statements,expectedCounts:expectedCounts(s,a)};
}
export function verifyRestoredState(plan,prepared,snapshot,authority,actual){
 validatePlan(plan);
 keys(actual,['snapshot','audience','roles','policy','counts'],'restore_verification_shape');
 const s=normalizedSnapshot(snapshot),a=normalizedAuthority(authority,s,plan);
 need(prepared.snapshotSha256===digest(s)&&prepared.authoritySha256===digest(a),'restore_plan_changed');
 need(canonical(normalizedSnapshot(actual.snapshot))===canonical(s)&&canonical([...actual.audience].sort((x,y)=>by(x.subject,y.subject)))===canonical(a.audience)&&canonical([...actual.roles].sort((x,y)=>by(x.account_id,y.account_id)))===canonical(a.roles),'restore_state_mismatch');
 need(canonical(actual.policy)==canonical([{id:1,origin:plan.origin,rp_id:new URL(plan.origin).hostname}]),'restore_policy_mismatch');
 const expected=expectedCounts(s,a);
 need(canonical(prepared.expectedCounts)===canonical(expected)&&canonical(actual.counts)===canonical(expected),'restore_count_mismatch');
 return {verifiedLogicalState:true,eligibleForPromotion:false}; // requires separate hosted/owner verification
}
