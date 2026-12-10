// TEST ONLY. Separate entry/config; never a production route or runtime switch.
import worker from '../src/index.ts';
import {verifyGoogleIdToken,sha256} from '../src/auth.ts';
import {createLocalJWKSet,type JSONWebKeySet} from 'jose';
import type {Env} from '../src/db.ts';
const ids={admin:'00000000-0000-4000-8000-000000000001',admin2:'00000000-0000-4000-8000-000000000002',member:'00000000-0000-4000-8000-000000000003',other:'00000000-0000-4000-8000-000000000004',disabled:'00000000-0000-4000-8000-000000000005'};
const generation='synthetic-local-generation';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export default {async fetch(request:Request,env:Env){
 const u=new URL(request.url);
 if(!u.pathname.startsWith('/__r7_test/'))return worker.fetch(request,env);
 if(u.origin!==env.APP_ORIGIN||!['http://127.0.0.1:8787','http://localhost:8787'].includes(u.origin)||request.method!=='POST'||request.headers.get('x-local-test')!=='synthetic-fixture-only')return json({error:'test_harness_denied'},403);
 try{
  if(u.pathname==='/__r7_test/seed'){
   const row=await env.DB.prepare('SELECT unixepoch() now').first<{now:number}>();const now=row!.now;
   const statements:D1PreparedStatement[]=[];
   for(const [key,id] of Object.entries(ids))statements.push(env.DB.prepare('INSERT INTO accounts(id,issuer,subject,email,disabled,created_at) VALUES(?,?,?,?,?,?)').bind(id,'https://accounts.google.com','synthetic-'+key,null,key==='disabled'?1:0,now));
   for(const id of [ids.admin,ids.admin2])statements.push(env.DB.prepare('INSERT INTO admin_roles(account_id,active) VALUES(?,1)').bind(id));
   for(const [letter,account,fresh] of [['a',ids.admin,now],['b',ids.admin,now-1800],['c',ids.member,null],['d',ids.admin2,now],['e',ids.disabled,now],['f',ids.other,null],['9',ids.admin,null]] as const)
    statements.push(env.DB.prepare('INSERT INTO sessions(token_hash,account_id,generation,issued_at,expires_at,last_seen,verified_auth_at) VALUES(?,?,?,?,?,?,?)').bind(await sha256(letter.repeat(64)),account,generation,now-1,now+604800,now-1,fresh));
   await env.DB.batch(statements);return json({ids,now});
  }
  if(u.pathname==='/__r7_test/inspect'){
   const [m,o,c]=await env.DB.batch([env.DB.prepare('SELECT account_id,status,paid_through,revision FROM memberships ORDER BY account_id'),env.DB.prepare('SELECT * FROM membership_ops ORDER BY committed_at,operation_id'),env.DB.prepare('SELECT count(*) n FROM membership_commands')]);
   return json({memberships:m.results,receipts:o.results,inbox:c.results});
  }
  if(u.pathname==='/__r7_test/revoke-role'){
   await env.DB.prepare('UPDATE admin_roles SET active=0 WHERE account_id=?').bind(ids.admin2).run();return json({ok:true});
  }
  if(u.pathname==='/__r7_test/expire-preview'){
   // Only synthetic test fixtures; exercise database clock predicate without sleeping.
   const {id}=await request.json() as {id:string};
   await env.DB.prepare('UPDATE membership_previews SET basis=unixepoch()-121,expires_at=unixepoch()-1 WHERE id=?').bind(id).run();return json({ok:true});
  }
  if(u.pathname==='/__r7_test/guard-command'){
   // Bypass HTTP prechecks ONLY in the isolated harness to prove DB write-boundary guards.
   const {operationId,previewId,letter}=await request.json() as {operationId:string;previewId:string;letter:string};
   if(!['a','d'].includes(letter))return json({error:'fixture_only'},400);
   try{await env.DB.prepare('INSERT INTO membership_commands(operation_id,preview_id,token_hash,generation) VALUES(?,?,?,?)').bind(operationId,previewId,await sha256(letter.repeat(64)),generation).run();return json({committed:true});}catch{return json({rejected:true},409);}
  }
  if(u.pathname==='/__r7_test/late-failure'){
   // Synthetic trigger forces an abort AFTER receipt insertion, during membership update.
   await env.DB.prepare("CREATE TRIGGER synthetic_late_abort BEFORE UPDATE ON memberships BEGIN SELECT RAISE(ABORT,'synthetic_late_failure'); END").run();return json({ok:true});
  }
  if(u.pathname==='/__r7_test/clear-late-failure'){
   await env.DB.prepare('DROP TRIGGER synthetic_late_abort').run();return json({ok:true});
  }
  if(u.pathname==='/__r7_test/verify'){
   const p=await request.json() as {token:string;jwks:JSONWebKeySet;nonce:string;now:number};
   try{return json(await verifyGoogleIdToken(p.token,createLocalJWKSet(p.jwks),'synthetic-client',p.nonce,p.now));}catch{return json({error:'invalid_identity'},401);}
  }
  return json({error:'not_found'},404);
 }catch(e){return json({error:String(e)},500);}
}};
