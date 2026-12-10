// Pinned Wrangler local configuration parsing/type generation only.
// Synthetic invalid DNS names/IDs, no secrets, no deploy or remote commands.
import {execFileSync} from 'node:child_process';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {plan,active,inert} from './fixtures.mjs';
import {validateActiveConfig} from './config.mjs';
const dir=await mkdtemp(join(tmpdir(),'r7c-ops-schema-')),config=resolve('.r7c-synthetic-'+randomUUID()+'.json'),cli=resolve('node_modules/.bin/wrangler');
const env={...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'};for(const k of Object.keys(env))if(/^(CLOUDFLARE_|CF_API_)/.test(k))delete env[k];
try{
 for(const paid of [false,true]){
  const p=plan();if(paid)Object.assign(p.budget,{plan:'paid',cpuMs:50,maxExtraSpendCents:500,workerSpendLimitCents:300,workerSpendLimitConfirmed:true});
  const c=active(p);validateActiveConfig(c,p,inert);await writeFile(config,JSON.stringify(c),{mode:0o600});
  const output=join(dir,paid?'paid.d.ts':'free.d.ts');
  const result=execFileSync(cli,['types',output,'--config',config,'--include-runtime','false'],{env,encoding:'utf8',timeout:60000});
  const types=await readFile(output,'utf8');if(!types.includes('DB: D1Database')||!types.includes('ASSETS: Fetcher')||!types.includes('RATE_LIMIT: RateLimit'))throw Error('unexpected generated binding types');
  console.log('R7C_OPS_SCHEMA pinned Wrangler parsed synthetic '+(paid?'Paid':'Free')+' config and generated expected bindings');
 }
}finally{await rm(config,{force:true});await rm(dir,{recursive:true,force:true});}
