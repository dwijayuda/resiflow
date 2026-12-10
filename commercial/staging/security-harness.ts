// Synthetic local entry only. Never import from a deployable entry.
import inherited from '../tests/oidc-harness.ts';
import {createStagingWorker} from './security.ts';
import {enrollmentOptions,verifyEnrollment} from './owner-registration.ts';
import {makeProvider} from '../src/provider.ts';
import {sha256} from '../src/auth.ts';
import type {Env} from '../src/db.ts';
import type {RegistrationResponseJSON} from '@simplewebauthn/server';
const APP='http://localhost:8787',base='http://127.0.0.2:8788',account='00000000-0000-4000-8000-000000000001',member='00000000-0000-4000-8000-000000000003';
type TestEnv=Env&{SYNTHETIC_PROVIDER:Fetcher};
let enrollment:{challenge:string;expires:number}|null=null;
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export default {async fetch(request:Request,env:TestEnv){
 const u=new URL(request.url);
 if(u.pathname.startsWith('/__r7_provider/'))return inherited.fetch(request,env);
 if(u.pathname.startsWith('/__r7_test/')){
  if(u.origin!==APP||request.method!=='POST'||request.headers.get('x-local-test')!=='synthetic-fixture-only')return json({error:'fixture_denied'},403);
  if(u.pathname==='/__r7_test/seed'){
   const seeded=await inherited.fetch(request,env);if(!seeded.ok)return seeded;
   await env.DB.batch([env.DB.prepare("DELETE FROM sessions WHERE account_id=(SELECT id FROM accounts WHERE subject='synthetic-other')"),env.DB.prepare("DELETE FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE subject='synthetic-other')"),env.DB.prepare("DELETE FROM accounts WHERE subject='synthetic-other'")]);return seeded;
  }
  if(!u.pathname.startsWith('/__r7_test/r7c-'))return inherited.fetch(request,env);
  try{
   if(u.pathname.endsWith('enroll-start')){const options=await enrollmentOptions(account,APP);enrollment={challenge:options.challenge,expires:Date.now()+120000};return json(options);}
   if(u.pathname.endsWith('enroll-finish')){
    const current=enrollment;enrollment=null;if(!current||current.expires<Date.now())return json({error:'fixture_denied'},400);
    const c=await verifyEnrollment(await request.json() as RegistrationResponseJSON,current.challenge,APP);
    await env.DB.prepare('INSERT INTO staging_credentials(id,account_id,origin,rp_id,public_key,counter,device_type,backed_up) VALUES(?,?,?,?,?,?,?,?)').bind(c.id,account,c.origin,c.rpID,c.publicKey,c.counter,c.deviceType,c.backedUp?1:0).run();return json({id:c.id});
   }
   if(u.pathname.endsWith('inspect')){const r=await env.DB.batch([env.DB.prepare('SELECT count(*) n FROM staging_proofs'),env.DB.prepare('SELECT count(*) n FROM staging_challenges'),env.DB.prepare('SELECT count(*) n FROM staging_proof_commands'),env.DB.prepare('SELECT count(*) n FROM membership_ops'),env.DB.prepare('SELECT revision FROM memberships WHERE account_id=?').bind(member),env.DB.prepare("SELECT count(*) n FROM accounts WHERE subject='synthetic-other'")]);return json(r.map(x=>x.results[0]));}
   if(u.pathname.endsWith('policy-check')){let immutable=false;try{await env.DB.prepare('DELETE FROM staging_policy').run();}catch{immutable=true;}return json({immutable});}
   if(u.pathname.endsWith('credential-state')){const row=await env.DB.prepare('SELECT counter,version,active FROM staging_credentials WHERE account_id=? ORDER BY id LIMIT 1').bind(account).first();return json(row);}
   if(u.pathname.endsWith('old-generation')){const now=Math.floor(Date.now()/1000);await env.DB.prepare('INSERT INTO sessions(token_hash,account_id,generation,issued_at,expires_at,last_seen,verified_auth_at) VALUES(?,?,?,?,?,?,?)').bind(await sha256('8'.repeat(64)),account,'synthetic-old-generation',now,now+3600,now,now).run();return json({ok:true});}
   if(u.pathname.endsWith('expire')){await env.DB.prepare('UPDATE staging_challenges SET expires_at=unixepoch()-1').run();return json({ok:true});}
   if(u.pathname.endsWith('expire-proof')){await env.DB.prepare('UPDATE staging_proofs SET verified_at=unixepoch()-901,expires_at=unixepoch()-1').run();return json({ok:true});}
   if(u.pathname.endsWith('revoke-credential')){await env.DB.prepare('UPDATE staging_credentials SET active=0 WHERE account_id=?').bind(account).run();return json({ok:true});}
   if(u.pathname.endsWith('revoke-role')){await env.DB.prepare('UPDATE admin_roles SET active=0 WHERE account_id=?').bind(account).run();return json({ok:true});}
   if(u.pathname.endsWith('restore-role')){await env.DB.prepare('UPDATE admin_roles SET active=1 WHERE account_id=?').bind(account).run();return json({ok:true});}
   if(u.pathname.endsWith('revoke-audience')){await env.DB.prepare("UPDATE staging_audience SET enabled=0 WHERE subject='synthetic-member'").run();return json({ok:true});}
   if(u.pathname.endsWith('restore-audience')){await env.DB.prepare("UPDATE staging_audience SET enabled=1 WHERE subject='synthetic-member'").run();return json({ok:true});}
   if(u.pathname.endsWith('direct-guard')){
    const p=await request.json() as {operationId:string;previewId:string;token:string};
    if(!/^[a-f0-9]{64}$/.test(p.token))return json({error:'fixture_denied'},400);
    try{await env.DB.prepare('INSERT INTO membership_commands(operation_id,preview_id,token_hash,generation) VALUES(?,?,?,?)').bind(p.operationId,p.previewId,await sha256(p.token),env.AUTH_GENERATION).run();return json({committed:true});}catch{return json({rejected:true},409);}
   }
   return json({error:'fixture_unknown'},404);
  }catch{return json({error:'fixture_failed'},500);}
 }
 return createStagingWorker(()=>makeProvider({authorization:base+'/authorize',token:base+'/token',jwks:base+'/jwks'},'synthetic-client','synthetic-secret-only',(url,init)=>{
  const e=new URL(url);if(e.origin!==base||!['/token','/jwks'].includes(e.pathname)||e.search)throw Error('fixture transport scope');return env.SYNTHETIC_PROVIDER.fetch(url,init);
 }),true).fetch(request,env);
}};
