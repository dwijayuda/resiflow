// Owner process only. No HTTP routes, DB connection, credential logging or writes.
import {enrollmentOptions,verifyEnrollment} from '../owner-registration.ts';
import {need,keys,uuid,exactOrigin,sha,digest,text,unique} from './core.mjs';
const cid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,512}$/.test(v);
function authority(a,local){
 keys(a,['origin','accountId','subject','roleActive','audienceEnabled','accountEnabled','ownerReviewRef','revision','knownCredentialIds','retiredCredentialIds'],'owner_authority_shape');
 exactOrigin(a.origin,{local});
 need(uuid(a.accountId)&&text(a.subject,1,255)&&text(a.ownerReviewRef,8,120)&&sha(a.revision),'owner_authority_identity');
 need(a.roleActive===true&&a.audienceEnabled===true&&a.accountEnabled===true,'owner_authority_denied');
 for(const list of [a.knownCredentialIds,a.retiredCredentialIds]){need(Array.isArray(list)&&list.length<=1000&&list.every(cid),'credential_inventory_invalid');unique(list);}
 return digest(a);
}
// getCurrent is a trusted operator-side callback, not an input from the
// registration browser. It must independently re-read authority and inventory.
// Separate ceremonies are serialized by the operator; the DB insert guard
// below also rechecks current account/role/audience/policy atomically.
export async function beginOwnerEnrollment(getCurrent,{localFixture=false,clock=()=>Date.now()}={}){
 const a=structuredClone(await getCurrent()),binding=authority(a,localFixture),start=clock();
 need(Number.isSafeInteger(start),'clock_invalid');
 const options=await enrollmentOptions(a.accountId,a.origin),challenge=options.challenge;
 let spent=false;
 const deadline=start+120000;
 async function current(){
  const t=clock();need(Number.isSafeInteger(t)&&t>=start&&t<deadline,'ceremony_expired');
  need(authority(await getCurrent(),localFixture)===binding,'authority_changed');
 }
 await current();
 return {options:structuredClone(options),async finish(response){
  need(!spent,'ceremony_consumed');spent=true; // before any await, even on failure
  await current();
  let c;try{c=await verifyEnrollment(response,challenge,a.origin);}catch{throw Error('registration_rejected');}
  await current();
  need(!a.knownCredentialIds.includes(c.id)&&!a.retiredCredentialIds.includes(c.id),'credential_reused');
  need(c.origin===a.origin&&c.rpID===new URL(a.origin).hostname,'credential_origin');
  // Private, reviewed insertion proposal. Never send this row to public logs.
  return {sql:credentialInsert,params:[c.id,a.accountId,c.origin,c.rpID,c.publicKey,c.counter,c.deviceType,c.backedUp?1:0,a.accountId,a.subject,c.origin,c.rpID],credentialId:c.id};
 }};
}
export const credentialInsert="INSERT INTO staging_credentials(id,account_id,origin,rp_id,public_key,counter,device_type,backed_up) SELECT ?,?,?,?,?,?,?,? FROM accounts a JOIN admin_roles r ON r.account_id=a.id AND r.active=1 JOIN staging_audience q ON q.subject=a.subject AND q.enabled=1 JOIN staging_policy p ON p.id=1 WHERE a.id=? AND a.subject=? AND a.disabled=0 AND p.origin=? AND p.rp_id=?";
// On the private control plane, revoke rather than delete. The accepted
// trigger removes all affected challenges/proofs. No Google-only fallback.
export function revokeCredential(accountId,credentialId){
 need(uuid(accountId)&&cid(credentialId),'revocation_identity');
 return {sql:'UPDATE staging_credentials SET active=0 WHERE account_id=? AND id=? AND active=1',params:[accountId,credentialId]};
}
