import {generateAuthenticationOptions,verifyAuthenticationResponse,type AuthenticationResponseJSON} from '@simplewebauthn/server';
import {object,requireValue,Rejected} from '../src/policy.ts';
import {admin,type Actor,type Env} from '../src/db.ts';
import {createWorker,type SecurityExtension} from '../src/index.ts';
import {googleProvider,type Provider} from '../src/provider.ts';

type Credential={id:string;account_id:string;origin:string;rp_id:string;public_key:string;counter:number;version:number;device_type:'singleDevice'|'multiDevice';backed_up:number};
type Attempt=Credential&{challenge:string};
const b64=(v:unknown,max:number,min=1):string=>{requireValue(typeof v==='string'&&v.length>=min&&v.length<=max&&/^[A-Za-z0-9_-]+$/.test(v)&&v.length%4!==1);return v;};
function decode(v:string){return Uint8Array.from(atob(v.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(v.length/4)*4,'=')),c=>c.charCodeAt(0));}
function encoded(v:Uint8Array){return btoa(String.fromCharCode(...v)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function rp(env:Env){const u=new URL(env.APP_ORIGIN);return {origin:u.origin,rpID:u.hostname};}
async function start(env:Env,a:Actor,payload:unknown){
 admin(a,false);requireValue(a.staging===1,503,'configuration_unavailable');
 const input=object(payload,['credentialId']),chosen=input.credentialId===undefined?null:b64(input.credentialId,512,16),{origin,rpID}=rp(env);
 const c=await env.DB.prepare('SELECT id FROM staging_credentials WHERE account_id=? AND active=1 AND origin=? AND rp_id=? AND (? IS NULL OR id=?) ORDER BY id LIMIT 1').bind(a.account_id,origin,rpID,chosen,chosen).first<{id:string}>();
 requireValue(c,403,'stepup_unavailable');
 const options=await generateAuthenticationOptions({rpID,allowCredentials:[{id:c.id}],userVerification:'required',timeout:60000});
 const result=await env.DB.prepare(`INSERT INTO staging_challenges(token_hash,account_id,generation,credential_id,challenge,expires_at)
 SELECT a.token_hash,a.account_id,a.generation,c.id,?,unixepoch()+120 FROM staging_live_admin a
 JOIN staging_credentials c ON c.id=? AND c.account_id=a.account_id AND c.active=1 AND c.origin=? AND c.rp_id=?
 WHERE a.token_hash=? AND a.account_id=? AND a.generation=?
 ON CONFLICT(token_hash) DO UPDATE SET account_id=excluded.account_id,generation=excluded.generation,credential_id=excluded.credential_id,challenge=excluded.challenge,expires_at=excluded.expires_at`).bind(options.challenge,c.id,origin,rpID,a.hash,a.account_id,env.AUTH_GENERATION).run();
 requireValue(result.meta.changes===1,403,'stepup_denied');
 return options;
}
function parseAssertion(payload:unknown,attempt:Attempt,origin:string):AuthenticationResponseJSON{
 const p=object(payload,['id','rawId','type','response','clientExtensionResults','authenticatorAttachment']);
 requireValue(p.type==='public-key'&&p.id===attempt.id&&p.rawId===attempt.id,401,'invalid_assertion');
 requireValue(Object.keys(object(p.clientExtensionResults,[])).length===0);
 const r=object(p.response,['clientDataJSON','authenticatorData','signature','userHandle']);
 const clientDataJSON=b64(r.clientDataJSON,1536),authenticatorData=b64(r.authenticatorData,1024),signature=b64(r.signature,512);
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(decode(clientDataJSON))) as Record<string,unknown>;
 requireValue(data&&data.type==='webauthn.get'&&data.origin===origin&&data.challenge===attempt.challenge&&(data.crossOrigin===undefined||data.crossOrigin===false)&&data.topOrigin===undefined,401,'invalid_assertion');
 const userHandle=r.userHandle===undefined||r.userHandle===null?undefined:b64(r.userHandle,128);
 if(userHandle)requireValue(userHandle===encoded(new TextEncoder().encode(attempt.account_id)),401,'invalid_assertion');
 return {id:attempt.id,rawId:attempt.id,type:'public-key',response:{clientDataJSON,authenticatorData,signature,...(userHandle?{userHandle}:{})},clientExtensionResults:{}};
}
async function finish(env:Env,a:Actor,payload:unknown){
 admin(a,false);requireValue(a.staging===1,503,'configuration_unavailable');
 const {origin,rpID}=rp(env);
 const attempt=await env.DB.prepare(`SELECT c.*,h.challenge FROM staging_challenges h
 JOIN staging_live_admin a ON a.token_hash=h.token_hash AND a.account_id=h.account_id AND a.generation=h.generation
 JOIN staging_credentials c ON c.id=h.credential_id AND c.account_id=h.account_id AND c.active=1
 WHERE h.token_hash=? AND h.account_id=? AND h.generation=? AND h.expires_at>unixepoch() AND c.origin=? AND c.rp_id=?`).bind(a.hash,a.account_id,env.AUTH_GENERATION,origin,rpID).first<Attempt>();
 requireValue(attempt,401,'invalid_assertion');
 let newCounter:number,backedUp:boolean;
 try{
  const response=parseAssertion(payload,attempt,origin);
  const result=await verifyAuthenticationResponse({response,expectedChallenge:attempt.challenge,expectedOrigin:origin,expectedRPID:rpID,credential:{id:attempt.id,publicKey:decode(attempt.public_key),counter:attempt.counter},requireUserVerification:true});
  requireValue(result.verified&&result.authenticationInfo.userVerified&&result.authenticationInfo.credentialID===attempt.id&&result.authenticationInfo.credentialDeviceType===attempt.device_type,401,'invalid_assertion');
  newCounter=result.authenticationInfo.newCounter;backedUp=result.authenticationInfo.credentialBackedUp;
  requireValue(Number.isSafeInteger(newCounter)&&newCounter>=0&&newCounter<=4294967295,401,'invalid_assertion');
 }catch{throw new Rejected(401,'invalid_assertion');}
 try{
  await env.DB.prepare('INSERT INTO staging_proof_commands(token_hash,account_id,generation,credential_id,challenge,old_counter,old_version,new_counter,backed_up) VALUES(?,?,?,?,?,?,?,?,?)').bind(a.hash,a.account_id,env.AUTH_GENERATION,attempt.id,attempt.challenge,attempt.counter,attempt.version,newCounter,backedUp?1:0).run();
 }catch(e){if(/stepup_guard|constraint failed/i.test(String(e)))throw new Rejected(409,'stepup_denied');throw new Rejected(503,'service_unavailable');}
 const fresh=await env.DB.prepare('SELECT verified_at FROM staging_fresh_proof WHERE token_hash=? AND account_id=? AND generation=?').bind(a.hash,a.account_id,env.AUTH_GENERATION).first<{verified_at:number}>();
 requireValue(fresh,403,'stepup_denied');return {verified:true,expiresAt:fresh.verified_at+900};
}
export function createStagingWorker(factory:(env:Env)=>Provider|null=googleProvider,localFixture=false){
 const extension:SecurityExtension={
  async before(env){const u=new URL(env.APP_ORIGIN);requireValue(u.origin===env.APP_ORIGIN&&(u.protocol==='https:'||localFixture&&u.origin==='http://localhost:8787'),503,'configuration_unavailable');requireValue(await env.DB.prepare('SELECT id FROM staging_policy WHERE id=1 AND origin=? AND rp_id=?').bind(u.origin,u.hostname).first(),503,'configuration_unavailable');},
  routes:new Map([['/api/admin/stepup/start','POST'],['/api/admin/stepup/finish','POST']]),
  async handle(path,env,a,payload){return path==='/api/admin/stepup/start'?start(env,a,payload):finish(env,a,payload);}
 };
 return createWorker(factory,extension);
}
export default createStagingWorker();
