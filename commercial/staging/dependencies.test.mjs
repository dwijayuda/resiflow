import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
test('R7c installed dependency pins and production staging bundle exclude enrollment/test entries',async()=>{
 const lock=JSON.parse(await readFile('staging/package-lock.json','utf8')),pkg=JSON.parse(await readFile('staging/package.json','utf8'));
 assert.deepEqual(lock.packages[''].dependencies,pkg.dependencies);assert.deepEqual(pkg.dependencies,{'@simplewebauthn/server':'14.0.3'});
 let notices=0;for(const [path,p] of Object.entries(lock.packages)){
  if(!path)continue;
  assert.match(p.resolved,/^https:\/\/registry\.npmjs\.org\//);assert.match(p.integrity,/^sha512-[A-Za-z0-9+/=]+$/);
  const dir=join('staging',path),actual=JSON.parse(await readFile(join(dir,'package.json'),'utf8'));assert.equal(actual.version,p.version);assert.equal(actual.license,p.license);
  const names=(await readdir(dir)).filter(x=>/^licen[cs]e(?:\..+)?$/i.test(x));assert.ok(names.length,'missing installed license: '+path);
  for(const name of names){const bytes=await readFile(join(dir,name));assert.ok(bytes.length);console.log('R7C_NOTICE '+path+' '+p.version+' '+p.license+' '+createHash('sha256').update(bytes).digest('hex'));notices++;}
 }
 const result=await build({entryPoints:['staging/security.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,metafile:true,logLevel:'silent'});
 const inputs=Object.keys(result.metafile.inputs);
 assert.ok(inputs.some(x=>x.includes('/@simplewebauthn/server/')));assert.ok(inputs.some(x=>x.includes('/jose/')));
 for(const path of inputs){
  assert.ok(path.startsWith('src/')||path==='staging/security.ts'||path.startsWith('node_modules/jose/')||path.startsWith('staging/node_modules/'),'unapproved bundle input '+path);
  if(path.startsWith('staging/node_modules/'))assert.ok(Object.keys(lock.packages).some(p=>p&&path.startsWith('staging/'+p+'/')),'bundle input not locked');
 }
 const text=result.outputFiles[0].text;for(const marker of ['synthetic-secret-only','synthetic-fixture-only','/__r7_test/','/__r7_provider/','Synthetic accounts only'])assert.ok(!text.includes(marker));
 console.log('R7C_WORKER_GRAPH '+inputs.length+' inputs; '+notices+' installed notice hashes, registration/test harness absent');
});
