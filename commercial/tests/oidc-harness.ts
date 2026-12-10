// Test-only entry. Explicit service binding; no global private-network permission.
import fixtures from './harness.ts';
import {createWorker} from '../src/index.ts';
import {makeProvider} from '../src/provider.ts';
import type {Env} from '../src/db.ts';
const base='http://127.0.0.2:8788';
type TestEnv=Env&{SYNTHETIC_PROVIDER:Fetcher};
export default {fetch(request:Request,env:TestEnv){
 const u=new URL(request.url);
 if(u.pathname.startsWith('/__r7_provider/')){
  const path=u.pathname.slice('/__r7_provider'.length);
  if(request.method!=='GET'||request.headers.get('x-r7-provider-bridge')!=='local-synthetic-only'||!['/authorize','/approve','/stats'].includes(path)||request.headers.has('cookie'))return new Response(null,{status:403});
  return env.SYNTHETIC_PROVIDER.fetch(base+path+u.search,{method:'GET',redirect:'manual'});
 }
 if(u.pathname.startsWith('/__r7_test/'))return fixtures.fetch(request,env);
 const worker=createWorker(()=>makeProvider({authorization:base+'/authorize',token:base+'/token',jwks:base+'/jwks'},'synthetic-client','synthetic-secret-only',(url,init)=>{
  const endpoint=new URL(url);if(endpoint.origin!==base||!['/token','/jwks'].includes(endpoint.pathname)||endpoint.search)throw Error('synthetic transport scope');
  return env.SYNTHETIC_PROVIDER.fetch(url,init);
 },(phase,result,status)=>console.log('R7_PROVIDER_PHASE '+phase+' '+result+' '+(status??'none'))));
 return worker.fetch(request,env);
}};
