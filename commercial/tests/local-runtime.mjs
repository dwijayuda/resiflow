import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {syntheticProvider,APP} from './synthetic-provider.mjs';
export async function startLocal(config='wrangler.oidc-test.jsonc',initialSql=null,app=APP,providerConfig='wrangler.provider-test.jsonc'){
 const env={...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'};
 for(const key of Object.keys(env))if(/^CLOUDFLARE_|^CF_API_/.test(key))delete env[key];
 const dir=await mkdtemp(join(tmpdir(),'rf-r7-oidc-')),cli=resolve('node_modules/.bin/wrangler');let child,provider,output='';
 const close=async()=>{if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}if(provider)await provider.close();await rm(dir,{recursive:true,force:true});};
 try{
  provider=await syntheticProvider(app);
  execFileSync(cli,['d1','migrations','apply','DB','--local','--persist-to',dir,'--config',config],{env,stdio:'inherit',timeout:60000});
  if(initialSql)execFileSync(cli,['d1','execute','DB','--local','--persist-to',dir,'--config',config,'--command',initialSql],{env,stdio:'inherit',timeout:60000});
  child=spawn(cli,['dev','--local','--ip','127.0.0.1','--port','8787','--persist-to',dir,'--config',config,'--config',providerConfig],{env,stdio:['ignore','pipe','pipe']});
  for(const s of [child.stdout,child.stderr])s.on('data',b=>{output=(output+b.toString()).slice(-16000);});
  let ready=false;for(let i=0;i<120;i++){if(child.exitCode!==null)break;try{if((await fetch(app+'/api/session',{signal:AbortSignal.timeout(1000)})).status===401){ready=true;break;}}catch{}await delay(250);}
  if(!ready)throw Error('local runtime unavailable: '+output);
  const seed=await fetch(app+'/__r7_test/seed',{method:'POST',headers:{'Content-Type':'application/json','x-local-test':'synthetic-fixture-only'},body:'{}',signal:AbortSignal.timeout(15000)});
  if(!seed.ok)throw Error('seed failed: '+await seed.text());
  const stats=await provider.stats();if(stats.exchanges!==0||stats.privacyFailures!==0||stats.unexpectedCredentials!==0)throw Error('unexpected provider initial state');
  return {close,seed:await seed.json(),provider,output:()=>output};
 }catch(e){await close();throw e;}
}
