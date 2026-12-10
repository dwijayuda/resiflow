import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join,resolve,extname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
test('R7 installed commercial dependency/license and static artifact isolation',async()=>{
 const pkg=JSON.parse(await readFile('package.json','utf8')),lock=JSON.parse(await readFile('package-lock.json','utf8'));
 assert.deepEqual(pkg.dependencies,{jose:'6.3.1'});
 const installed=JSON.parse(await readFile('node_modules/jose/package.json','utf8'));
 assert.equal(installed.version,'6.3.1');assert.equal(installed.license,'MIT');assert.equal(lock.packages['node_modules/jose'].version,installed.version);assert.equal(lock.packages['node_modules/jose'].license,'MIT');
 const production=JSON.parse(execFileSync('npm',['ls','--omit=dev','--all','--json'],{encoding:'utf8',timeout:20000}));
 assert.deepEqual(Object.keys(production.dependencies??{}),['jose']);assert.deepEqual(Object.keys(production.dependencies.jose.dependencies??{}),[]);
 const noticeName=(await readdir('node_modules/jose')).find(n=>/^license(?:\..+)?$/i.test(n));assert.ok(noticeName);
 const notice=await readFile(join('node_modules/jose',noticeName),'utf8');assert.match(notice,/MIT License/i);assert.match(notice,/Copyright.*Filip Skokan/i);assert.match(notice,/Permission is hereby granted/i);
 const forbidden=['synthetic-secret-only','synthetic-fixture-only','Synthetic accounts only','/__r7_test/','/__r7_provider/','SYNTHETIC_PKCE_SECRET'];
 let files=0;async function scan(dir){for(const e of await readdir(dir,{withFileTypes:true})){const path=join(dir,e.name);if(e.isDirectory())await scan(path);else if(['.js','.mjs','.html','.json','.webmanifest','.css','.txt','.map'].includes(extname(path))){const text=await readFile(path,'utf8');for(const marker of forbidden)assert.ok(!text.includes(marker),'test fixture leaked into commercial artifact: '+e.name);files++;}}}
 await scan(resolve('../dist-commercial'));assert.ok(files>5);
 const cfg=await readFile('wrangler.local.jsonc','utf8');assert.match(cfg,/"directory":\s*"\.\.\/dist-commercial"/);assert.ok(!cfg.includes('SYNTHETIC_PROVIDER')&&!cfg.includes('tests/'));
 console.log('R7_DEPENDENCY_BOUNDARY installed runtime jose 6.3.1 MIT, no runtime transitive deps, notice sha256 '+createHash('sha256').update(notice).digest('hex')+'; '+files+' commercial text assets scanned; no synthetic credentials/routes');
});
