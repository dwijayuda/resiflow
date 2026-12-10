import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {assertInertTemplate,assertRouteEvidence,routeCases,sha256,summarizeResponse} from './contract.mjs';
const config=JSON.parse(await readFile(new URL('../wrangler.staging.json.example',import.meta.url),'utf8'));
test('exact staging template is deliberately inert and isolates commercial assets',()=>assertInertTemplate(config));
for(const [name,mutate] of [
  ['valid-looking Worker name',c=>c.name='resiflow-staging'],
  ['real-looking account ID',c=>c.account_id='a'.repeat(32)],
  ['production host',c=>c.vars.APP_ORIGIN='https://example.com'],
  ['alternate workers.dev',c=>c.workers_dev=true],
  ['alternate version URL',c=>c.preview_urls=true],
  ['preview environment',c=>c.previews={}],
  ['legacy shell',c=>c.assets.directory='../dist'],
  ['SPA fallback',c=>c.assets.not_found_handling='single-page-application'],
  ['wrong worker entry',c=>c.main='tests/oidc-harness.ts'],
  ['remote D1',c=>c.d1_databases[0].remote=true],
  ['missing D1 ID',c=>delete c.d1_databases[0].database_id],
  ['extra storage',c=>c.r2_buckets=[]],
  ['inline credential',c=>c.vars.GOOGLE_CLIENT_SECRET='synthetic-not-secret'],
  ['invocation logging',c=>c.observability.enabled=true],
  ['log export',c=>c.logpush=true],
  ['wildcard route',c=>c.routes[0].pattern='*.example.com/*']
]){
  test('inert template rejects '+name,()=>{const c=structuredClone(config);mutate(c);assert.throws(()=>assertInertTemplate(c));});
}
const root='<html>synthetic commercial shell</html>';
const rootDigest=sha256(root);
const protectedHeaders={'cache-control':'no-store','content-type':'application/json','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
async function evidence(){
  const samples={};
  for(const [name,route] of Object.entries(routeCases)){
    const headers=name==='root'?{'content-type':'text/html'}:name==='missingAsset'?{'content-type':'text/plain'}:protectedHeaders;
    samples[name]=await summarizeResponse(new Response(name==='root'?root:'synthetic error',{status:route.status,headers}));
  }
  return samples;
}
test('bounded redacted route observations pass only expected fixture',async()=>assertRouteEvidence(rootDigest,await evidence()));
for(const [name,mutate] of [
  ['missing route',s=>delete s.unknownAuth],
  ['redirect followed',s=>s.root.redirected=true],
  ['location redirect',s=>s.invalidCallback.locationPresent=true],
  ['legacy bytes',s=>s.root.digest=sha256('legacy')],
  ['root fallback for missing asset',s=>s.missingAsset.digest=rootDigest],
  ['HTML fallback on API',s=>s.unknownApi.html=true],
  ['cached private API',s=>s.anonymousSession.noStore=false],
  ['missing referrer policy',s=>s.invalidCallback.noReferrer=false],
  ['permissive CORS',s=>s.anonymousAdmin.corsAbsent=false],
  ['unexpected session cookie',s=>s.invalidCallback.cookiePresent=true],
  ['forbidden becomes success',s=>s.anonymousAdmin.status=200],
  ['raw response data',s=>s.invalidCallback.rawUrl='synthetic-sensitive'],
  ['missing digest',s=>s.root.digest=''],
  ['string masquerading as boolean',s=>s.unknownApi.noStore='true']
]){
  test('route observations reject '+name,async()=>{const s=await evidence();mutate(s);assert.throws(()=>assertRouteEvidence(rootDigest,s));});
}
test('capture never retains raw response body, cookie or URL',async()=>{
  const observation=await summarizeResponse(new Response('synthetic canary',{status:400,headers:{'set-cookie':'synthetic=value','location':'https://example.invalid/?code=synthetic'}}));
  assert.equal(observation.cookiePresent,true);
  assert.equal(observation.locationPresent,true);
  assert.ok(!JSON.stringify(observation).includes('synthetic'));
});
test('empty or malformed independent digest rejected',async()=>{const s=await evidence();assert.throws(()=>assertRouteEvidence('',s));});
