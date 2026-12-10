import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join,resolve,extname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
test('R7 installed commercial dependency/license and static artifact isolation',async()=>{
 const pkg=JSON.parse(await readFile('package.json','utf8')),lock=JSON.parse(await readFile('package-lock.json','utf8'));
 assert.deepEqual(pkg.dependencies,{jose:'6.3.1'});
 const installed=JSON.parse(await readFile('node_modules/jose/package.json','utf8'));
 assert.equal(installed.version,'6.3.1');assert.equal(installed.license,'MIT');assert.equal(lock.packages['node_modules/jose'].version,installed.version);assert.equal(lock.packages['node_modules/jose'].license,'MIT');
 const production=JSON.parse(execFileSync('npm',['ls','--omit=dev','--all','--json'],{encoding:'utf8',timeout:20000}));
 // npm ls --omit=dev can expose hoisted optional sharp tooling leaves.
 // Keep the runtime allowlist strict: verify each extra installed package's
 // exact pinned dev-only provenance and separately check the Worker graph.
 const optionalDev=['@emnapi/runtime','@img/sharp-wasm32','tslib'];
 const pk=lock.packages,root=pk[''];
 assert.deepEqual(root.dependencies,pkg.dependencies);assert.deepEqual(root.devDependencies,pkg.devDependencies);
 assert.deepEqual(Object.keys(installed.dependencies??{}),[]);assert.deepEqual(Object.keys(installed.optionalDependencies??{}),[]);assert.deepEqual(Object.keys(installed.peerDependencies??{}),[]);
 assert.ok(pk['node_modules/wrangler'].dev&&pk['node_modules/miniflare'].dev&&pk['node_modules/sharp'].dev);
 assert.equal(pk['node_modules/wrangler'].dependencies.miniflare,pk['node_modules/miniflare'].version);
 assert.equal(pk['node_modules/miniflare'].dependencies.sharp,pk['node_modules/sharp'].version);
 assert.ok(pk['node_modules/sharp'].optionalDependencies['@img/sharp-webcontainers-wasm32']);
 assert.equal(pk['node_modules/@img/sharp-webcontainers-wasm32'].dependencies['@img/sharp-wasm32'],pk['node_modules/@img/sharp-wasm32'].version);
 assert.ok(pk['node_modules/@img/sharp-wasm32'].dependencies['@emnapi/runtime']);assert.ok(pk['node_modules/@emnapi/runtime'].dependencies.tslib);
 for(const name of optionalDev){const locked=pk['node_modules/'+name];assert.equal(locked.dev,true);assert.equal(locked.optional,true);}
 const listed=production.dependencies??{};assert.ok(listed.jose);assert.deepEqual(Object.keys(listed.jose.dependencies??{}),[]);
 for(const [name,item] of Object.entries(listed)){
  assert.ok(name==='jose'||optionalDev.includes(name),'unexpected package in npm omit-dev tree: '+name);
  const locked=pk['node_modules/'+name],actual=JSON.parse(await readFile(join('node_modules',name,'package.json'),'utf8'));
  assert.equal(item.version,locked.version);assert.equal(actual.version,locked.version);assert.equal(actual.license,locked.license);
  if(name!=='jose')console.log('R7_OPTIONAL_TOOL '+name+' '+locked.version+' '+locked.license);
 }
 // An independent, non-deploying browser-platform bundle reachability
 // audit of the actual production entry. No test entry or dev tool may
 // reach this graph; Wrangler's real local runtime is tested separately.
 const bundle=await build({entryPoints:['src/index.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',write:false,metafile:true,logLevel:'silent'});
 const inputs=Object.keys(bundle.metafile.inputs).map(x=>x.replaceAll('\\\\','/'));
 assert.ok(inputs.some(x=>x.startsWith('node_modules/jose/')));
 assert.ok(inputs.every(x=>x.startsWith('src/')||x.startsWith('node_modules/jose/')),'unexpected Worker bundle input');
 const workerModules=inputs.filter(x=>x.startsWith('node_modules/')).length;
 assert.equal(bundle.outputFiles.length,1);
 const noticeName=(await readdir('node_modules/jose')).find(n=>/^license(?:\..+)?$/i.test(n));assert.ok(noticeName);
 const notice=await readFile(join('node_modules/jose',noticeName),'utf8');assert.match(notice,/MIT License/i);assert.match(notice,/Copyright.*Filip Skokan/i);assert.match(notice,/Permission is hereby granted/i);
 const forbidden=['synthetic-secret-only','synthetic-fixture-only','Synthetic accounts only','/__r7_test/','/__r7_provider/','SYNTHETIC_PKCE_SECRET'];
 let files=0;async function scan(dir){for(const e of await readdir(dir,{withFileTypes:true})){const path=join(dir,e.name);if(e.isDirectory())await scan(path);else if(['.js','.mjs','.html','.json','.webmanifest','.css','.txt','.map'].includes(extname(path))){const text=await readFile(path,'utf8');for(const marker of forbidden)assert.ok(!text.includes(marker),'test fixture leaked into commercial artifact: '+e.name);files++;}}}
 await scan(resolve('../dist-commercial'));assert.ok(files>5);
 for(const marker of forbidden)assert.ok(!bundle.outputFiles[0].text.includes(marker),'synthetic fixture leaked into Worker graph');
 console.log('R7_WORKER_GRAPH '+inputs.length+' inputs, '+workerModules+' JOSE module inputs, no tooling or test sources');
 const cfg=await readFile('wrangler.local.jsonc','utf8');assert.match(cfg,/"directory":\s*"\.\.\/dist-commercial"/);assert.ok(!cfg.includes('SYNTHETIC_PROVIDER')&&!cfg.includes('tests/'));
 console.log('R7_DEPENDENCY_BOUNDARY installed runtime jose 6.3.1 MIT, no reachable new runtime transitive deps, optional dev leaves checked, notice sha256 '+createHash('sha256').update(notice).digest('hex')+'; '+files+' commercial text assets scanned; no synthetic credentials/routes');
});
