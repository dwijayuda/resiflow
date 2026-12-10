// Local evidence only; no remote access. Manifest contains paths/hashes/sizes,
// not secrets, raw config, provider identifiers or shipping data.
import {readFile,readdir,lstat} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {need,hash,digest,sha,canonical,parentSha} from './core.mjs';
const paths=['package-lock.json','commercial/package-lock.json','commercial/staging/package-lock.json','commercial/migrations/0001_commercial.sql','commercial/migrations/0002_oidc.sql','commercial/migrations/0003_staging_security.sql','commercial/node_modules/wrangler/config-schema.json','scripts/build-offline.mjs','commercial/staging/security.ts'];
async function file(root,path){
 const p=join(root,path);need((await lstat(p)).isFile()&&!(await lstat(p)).isSymbolicLink(),'nonregular_file');
 const bytes=await readFile(p);return {path,bytes:bytes.length,sha256:hash(bytes)};
}
async function walk(root,dir=''){
 const entries=await readdir(join(root,dir),{withFileTypes:true});let out=[];
 for(const e of entries){
  need(/^[A-Za-z0-9_.-]+$/.test(e.name)&&e.name!=='.'&&e.name!=='..','unsafe_asset_path');const p=dir?dir+'/'+e.name:e.name;
  if(e.isDirectory())out=out.concat(await walk(root,p));else{need(e.isFile(),'nonregular_asset');out.push(p);}
 }
 return out.sort();
}
export async function inventoryCommercial(root){
 const dir=join(root,'dist-commercial');need((await lstat(dir)).isDirectory()&&!(await lstat(dir)).isSymbolicLink(),'invalid_dist');
 const all=await walk(dir);
 need(all.includes('sw.js')&&all.includes('index.html')&&all.includes('manifest.webmanifest')&&all.every(p=>['index.html','sw.js','manifest.webmanifest','_headers','_redirects'].includes(p)||/^(assets|pdf-assets|icons)\//.test(p)),'unexpected_dist_file');
 const files=await Promise.all(all.map(p=>file(dir,p)));
 const worker=await readFile(join(dir,'sw.js'),'utf8');
 const line=worker.split('\n').find(l=>l.startsWith('const VERSION='));
 const match=line?.match(/^const VERSION="([a-f0-9]{64})",NAME='resiflow-app:'\+VERSION,ASSETS=new Map\((.*)\);$/);
 need(match,'offline_inventory_missing');
 const entries=JSON.parse(match[2]);
 const expected=files.filter(x=>x.path==='index.html'||x.path==='manifest.webmanifest'||/^(assets|pdf-assets|icons)\//.test(x.path)).map(x=>['/'+x.path,'sha256-'+Buffer.from(x.sha256,'hex').toString('base64')]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 need(canonical(entries)===canonical(expected),'offline_asset_digest_mismatch');
 const computed=createHash('sha256').update(JSON.stringify(expected)).update(await readFile(join(root,'scripts/build-offline.mjs'))).digest('hex');
 need(match[1]===computed,'offline_version_mismatch');
 return {offlineVersion:computed,precacheCount:expected.length,indexSha256:files.find(x=>x.path==='index.html').sha256,files};
}
export async function makeLocalManifest(root,head,configSha256){
 need(typeof head==='string'&&/^[a-f0-9]{40}$/.test(head)&&sha(configSha256),'manifest_identity');
 const commercial=await inventoryCommercial(root);
 const result=await build({absWorkingDir:join(root,'commercial'),entryPoints:['staging/security.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,metafile:true,logLevel:'silent'});
 need(result.outputFiles.length===1,'unexpected_bundle_outputs');
 const inputs=Object.keys(result.metafile.inputs).sort();
 need(inputs.some(p=>p.includes('/@simplewebauthn/server/'))&&inputs.every(p=>p==='staging/security.ts'||p.startsWith('src/')||p.startsWith('node_modules/jose/')||p.startsWith('staging/node_modules/')),'bundle_graph');
 const lock=JSON.parse(await readFile(join(root,'commercial/staging/package-lock.json'),'utf8'));
 need(inputs.filter(p=>p.startsWith('staging/node_modules/')).every(p=>Object.keys(lock.packages).some(k=>k&&p.startsWith('staging/'+k+'/'))),'unlocked_bundle_input');
 const output=result.outputFiles[0];for(const marker of ['synthetic-fixture-only','synthetic-secret-only','/__r7_test/','/__r7_provider/','owner-capture'])need(!output.text.includes(marker),'fixture_in_bundle');
 const inputsHashed=await Promise.all(inputs.map(p=>file(join(root,'commercial'),p)));
 const manifest={schema:1,kind:'local-esbuild-not-hosted-deployment',acceptedParent:parentSha,sourceCommit:head,configSha256,commercial,files:await Promise.all(paths.map(p=>file(root,p))),worker:{kind:'local-esbuild-not-wrangler-upload',sha256:hash(output.contents),bytes:output.contents.length,inputs:inputsHashed},hostedVersion:null};
 return {manifest,manifestSha256:digest(manifest)};
}
export async function verifyLocalManifest(root,record,head,configSha256){
 const actual=await makeLocalManifest(root,head,configSha256);need(canonical(actual)===canonical(record),'manifest_mismatch');return true;
}
