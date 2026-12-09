import test from 'node:test';import assert from 'node:assert/strict';
import {freshWorkspace,digest,validateWorkspace,validateBundle,encodeBundle,decodeBundle,hasOperationalHistory} from '../src/workspace/format.ts';
import {pack,unpack} from '../src/workspace/zip.ts';
import {newBatch,transition,GRID,regionRef} from '../src/domain/reference.ts';
const enc=new TextEncoder(),dec=new TextDecoder();
async function sample(){
 const workspace=freshWorkspace('Test'),bytes=enc.encode('%PDF-format-only-fixture'),hash=await digest(bytes);
 let b=newBatch('b');const doc={hash,pageCount:1,regions:[{id:'r',page:0,rect:[0,0,GRID,GRID],kind:'unresolved'}]};
 b=transition(b,{batch:b.id,expectedRev:0,command:{kind:'import',document:doc}}).next;
 workspace.snapshot.batches=[b];workspace.sources=[{hash,name:'sample.pdf'}];
 return {workspace,blobs:[{sha256:hash,bytes}]};
}
async function replaceManifest(archive,edit,rehash=true){const entries=unpack(archive),m=JSON.parse(dec.decode(entries.get('manifest.json')));edit(m);if(rehash)m.workspaceHash=await digest(enc.encode(JSON.stringify(m.workspace)));entries.set('manifest.json',enc.encode(JSON.stringify(m)));return pack([...entries].map(([name,bytes])=>({name,bytes})));}
// Format-only fixtures here; actual PDF parsing and page count checks are browser integration gates.
test('workspace binary/state roundtrip with exact references and no operational claims',async()=>{const b=await sample(),a=await encodeBundle(b),c=await decodeBundle(a);assert.deepEqual(c,b);assert.equal(hasOperationalHistory(c.workspace),false);});
test('manifest version, extra fields, wrong checksums and duplicate JSON keys rejected',async()=>{const a=await encodeBundle(await sample());for(const [edit,rehash] of [[m=>m.version=2,true],[m=>m.workspace.extra='unexpected',true],[m=>m.workspace.name='changed',false],[m=>m.workspace.snapshot.batches[0].found=['unknown'],true]])await assert.rejects(()=>replaceManifest(a,edit,rehash).then(decodeBundle));const es=unpack(a),m=dec.decode(es.get('manifest.json'));es.set('manifest.json',enc.encode(m.replace('"version":1','"version":1,"version":1')));await assert.rejects(()=>decodeBundle(pack([...es].map(([name,bytes])=>({name,bytes})))),/canonical/);});
test('missing, extra or altered PDF blobs rejected even with correct ZIP CRC',async()=>{const b=await sample(),a=await encodeBundle(b),entries=unpack(a),p='pdf/'+b.blobs[0].sha256+'.pdf';
 for(const change of [es=>es.delete(p),es=>es.set('pdf/'+'f'.repeat(64)+'.pdf',enc.encode('extra')),es=>{const x=es.get(p).slice();x[0]^=1;es.set(p,x);}]){
 const es=new Map(entries);change(es);await assert.rejects(()=>decodeBundle(pack([...es].map(([name,bytes])=>({name,bytes})))));
 }});
test('strict replay and reference checks reject incoherent status even with recomputed checksum',async()=>{const b=await sample(),a=await encodeBundle(b);await assert.rejects(()=>replaceManifest(a,m=>{m.workspace.snapshot.batches[0].session='closed';}).then(decodeBundle));await assert.rejects(()=>replaceManifest(a,m=>{m.workspace.sources=[];}).then(decodeBundle));});
test('operational history stays distinct from fresh or migrated unresolved sources',async()=>{const b=await sample(),x=b.workspace.snapshot.batches[0],d=x.documents[0],r={...d.regions[0],kind:'component'},identity={carrier:'spx',code:'SPXID1234567890'};
 b.workspace.snapshot.batches[0]=transition(x,{batch:x.id,expectedRev:x.rev,command:{kind:'classify',hash:d.hash,regions:[r],units:[{id:'u',identity,regions:[regionRef(d,r)],evidence:{kind:'manual',reason:'inspected'}}]}}).next;
 assert.equal(hasOperationalHistory(b.workspace),true);assert.equal(hasOperationalHistory((await decodeBundle(await encodeBundle(b))).workspace),true);
});
test('page checker rejects archive claiming wrong source page count before any write',async()=>{const a=await encodeBundle(await sample());let checked=0;await assert.rejects(()=>decodeBundle(a,async(_bytes,n)=>{checked++;assert.equal(n,2);}),/1 !== 2/);assert.equal(checked,1);});

test('workspace metadata just below cap is rejected if actual portable manifest exceeds it',async()=>{
 const w=freshWorkspace('Large local metadata'),max=8*1024*1024;w.legacy={format:'v2',claims:''};
 const base=enc.encode(JSON.stringify(w)).length;
 w.legacy.claims='"'.repeat(Math.floor((max-base-8)/2));
 assert.ok(enc.encode(JSON.stringify(w)).length<=max);
 validateWorkspace(w);
 await assert.rejects(()=>validateBundle({workspace:w,blobs:[]}),/manifest exceeds file limit/);
});
