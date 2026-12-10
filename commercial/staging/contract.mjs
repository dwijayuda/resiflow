// Offline only. Never contacts a provider, reads credentials, or deploys.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const baseSha='c1ddb8c93a8fe9abc9c9c2a6e4ba2953010fe45f';
export function assertInertTemplate(config){
  // Exact allowlist for this inert artifact. It is NOT a validator or generator
  // of an active deployment configuration.
  assert.deepEqual(config, {
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "<OWNER_APPROVED_STAGING_WORKER>",
  "account_id": "<OWNER_APPROVED_ACCOUNT_ID>",
  "main": "staging/security.ts",
  "compatibility_date": "2026-12-07",
  "workers_dev": false,
  "preview_urls": false,
  "logpush": false,
  "observability": {
    "enabled": false
  },
  "send_metrics": false,
  "upload_source_maps": false,
  "routes": [
    {
      "pattern": "<OWNER_APPROVED_STAGING_HOST>",
      "custom_domain": true
    }
  ],
  "assets": {
    "directory": "../dist-commercial",
    "binding": "ASSETS",
    "not_found_handling": "none",
    "run_worker_first": [
      "/api",
      "/api/*",
      "/auth",
      "/auth/*"
    ]
  },
  "vars": {
    "APP_ORIGIN": "https://<OWNER_APPROVED_STAGING_HOST>"
  },
  "ratelimits": [
    {
      "name": "RATE_LIMIT",
      "namespace_id": "<OWNER_APPROVED_RATE_NAMESPACE>",
      "simple": {
        "limit": 120,
        "period": 60
      }
    }
  ],
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "<OWNER_APPROVED_STAGING_D1>",
      "database_id": "<OWNER_APPROVED_STAGING_D1_ID>",
      "migrations_dir": "migrations",
      "remote": false
    }
  ]
});
}
export function sha256(bytes){return createHash('sha256').update(bytes).digest('hex');}
export const routeCases=Object.freeze({
  root:Object.freeze({method:'GET',path:'/',status:200}),
  missingAsset:Object.freeze({method:'GET',path:'/assets/__r7c_missing__.js',status:404}),
  anonymousSession:Object.freeze({method:'GET',path:'/api/session',status:401}),
  wrongMethod:Object.freeze({method:'GET',path:'/api/admin/commit',status:405}),
  unknownApi:Object.freeze({method:'GET',path:'/api/__r7c_missing__',status:404}),
  unknownAuth:Object.freeze({method:'GET',path:'/auth/__r7c_missing__',status:404}),
  anonymousAdmin:Object.freeze({method:'POST',path:'/api/admin/preview',status:401}),
  invalidCallback:Object.freeze({method:'GET',path:'/auth/callback',status:400})
});
// Adapter contract: caller must already have separate remote authorization,
// the approved perimeter session (NOT an application session), and a raw
// response obtained with redirects disabled. Never print raw headers/body.
export async function summarizeResponse(response){
  const digest=sha256(new Uint8Array(await response.arrayBuffer()));
  const h=response.headers;
  return {status:response.status,digest,redirected:response.redirected,
    locationPresent:h.has('location'),cookiePresent:h.has('set-cookie'),
    noStore:(h.get('cache-control')??'').split(',').some(v=>v.trim().toLowerCase()==='no-store'),
    json:(h.get('content-type')??'').split(';')[0].trim().toLowerCase()==='application/json',
    html:(h.get('content-type')??'').split(';')[0].trim().toLowerCase()==='text/html',
    nosniff:h.get('x-content-type-options')==='nosniff',
    noReferrer:h.get('referrer-policy')==='no-referrer',
    denyAllCsp:(h.get('content-security-policy')??'').split(';').some(v=>v.trim()==="default-src 'none'"),
    corsAbsent:!h.has('access-control-allow-origin')};
}
const safeFields=['status','digest','redirected','locationPresent','cookiePresent','noStore','json','html','nosniff','noReferrer','denyAllCsp','corsAbsent'].sort();
const isDigest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function assertRouteEvidence(buildRootDigest,samples){
  assert.ok(isDigest(buildRootDigest),'independent exact commercial index digest required');
  assert.deepEqual(Object.keys(samples).sort(),Object.keys(routeCases).sort(),'every route required');
  for(const [key,route] of Object.entries(routeCases)){
    const s=samples[key];
    assert.deepEqual(Object.keys(s).sort(),safeFields,'only redacted observations allowed');
    assert.ok(isDigest(s.digest),'response digest required');
    for(const field of safeFields.filter(f=>!['status','digest'].includes(f)))assert.equal(typeof s[field],'boolean','boolean observation required');
    assert.equal(s.status,route.status,key+': status');
    assert.equal(s.redirected,false,key+': followed redirect');
    assert.equal(s.locationPresent,false,key+': unexpected redirect');
    assert.equal(s.cookiePresent,false,key+': unexpected cookie');
    if(key==='root'){
      assert.equal(s.digest,buildRootDigest,'root differs from independently built commercial index');
      assert.equal(s.html,true,'root content type');
    }else{
      assert.notEqual(s.digest,buildRootDigest,key+': shell fallback');
      if(key!=='missingAsset'){
        for(const f of ['noStore','json','nosniff','noReferrer','denyAllCsp','corsAbsent'])assert.equal(s[f],true,key+': '+f);
        assert.equal(s.html,false,key+': HTML fallback');
      }
    }
  }
  // A pass only validates this bounded subset of route observations. It
  // cannot authenticate captures or establish real hosted acceptance.
}
