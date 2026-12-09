import test from 'node:test';import assert from 'node:assert/strict';import * as C from '../src/core.mjs';
const A='SPXID1234567890',B='SPXID1234567891';
function batch(codes=[A,B]){const b=C.newBatch('test'),d={id:'doc',name:'test.pdf',hash:'a'.repeat(64),pageCount:codes.length};b.documents=[d];b.labels=C.makeLabels(d,codes.map(code=>({code,verified:!!code,layoutOK:true,printed:code?[code]:[],decoded:code?[code]:[]})));return b;}
test('partial codes and arbitrary aliases never match',()=>{const b=batch();assert.equal(C.match(b,A.slice(0,-1)).kind,'notfound');assert.equal(C.match(b,'081234567890').kind,'notfound');assert.equal(C.match(b,A.toLowerCase()).kind,'match');});
test('duplicate identities are never auto-selected',()=>{const b=batch([A,A]);assert.equal(C.match(b,A).kind,'ambiguous');assert.equal(C.counts(b).review,2);assert.equal(C.eligible(b).length,0);});
test('extractor never appends Jakarta or accepts SKU as tracking',()=>{assert.equal(C.evidence(['SPXID 1234567890 Jakarta'],[A]).code,A);assert.equal(C.evidence(['SKU AB1234567890'],[]).code,null);});
test('tracking text without barcode is not auto-verified',()=>{assert.equal(C.evidence(['No Resi: '+A],[]).verified,false);assert.equal(C.evidence(['No Resi: '+A],[B]).verified,false);assert.equal(C.evidence(['No Resi: '+A],[A]).verified,true);});
test('multiple text candidates remain unresolved',()=>assert.equal(C.evidence([A,B],[A]).verified,false));
test('unknown pages accounted for and blocked from printing',()=>{const b=batch([A,null,B]);assert.equal(C.counts(b).review,1);assert.equal(C.validateBatch(b),true);assert.equal(C.eligible(b).length,2);});
test('manual merge preserves source pages and requires verification',()=>{const b=batch([A,null,B]);C.merge(b,b.labels[0].id,[b.labels[1].id]);assert.deepEqual(b.labels[0].pages,[0,1]);assert.equal(b.labels[0].verified,false);assert.equal(C.validateBatch(b),true);});
test('duplicate or invalid page references rejected',()=>{const b=batch();b.labels[1].pages=[0];assert.throws(()=>C.validateBatch(b));b.labels[1].pages=[5];assert.throws(()=>C.validateBatch(b));});
test('no silent missing page',()=>{const b=batch();b.labels.pop();assert.throws(()=>C.validateBatch(b));});
test('batch scan isolation and repeat',()=>{const b=batch(),other=batch();assert.equal(C.scan(b,A).kind,'found');assert.equal(C.scan(b,A).kind,'already');assert.equal(other.labels[0].found,false);assert.deepEqual(C.eligible(b).map(x=>x.code),[B]);});
test('manifest completeness, partial confirmation and pending lock',()=>{const b=batch();b.finished=true;const entries=C.manifest(C.eligible(b));b.jobs=[{id:'job',state:'pending',confirmed:[],entries}];assert.equal(C.validateBatch(b),true);assert.throws(()=>C.scan(b,A));assert.throws(()=>C.finishJob(b,['nonexistent']));C.finishJob(b,[b.labels[0].id]);assert.equal(b.labels[0].printed,true);assert.equal(b.labels[1].printed,false);assert.equal(b.jobs[0].state,'partial');assert.equal(C.validateBatch(b),true);});
test('cannot confirm outside requested manifest',()=>{const b=batch();b.labels[0].found=true;b.jobs=[{id:'job',state:'pending',confirmed:[],entries:C.manifest([b.labels[1]])}];assert.throws(()=>C.finishJob(b,[b.labels[0].id]));});
test('thermal geometry all rotations stays inside target',()=>{for(const r of [0,90,180,270]){const p=C.placement({x:10,y:20,width:600,height:800},r,[.1,.2,.05,.15]);const a=p.angle*Math.PI/180;for(const [x,y] of [[0,0],[p.width,0],[0,p.height],[p.width,p.height]]){const xx=p.x+x*Math.cos(a)-y*Math.sin(a),yy=p.y+x*Math.sin(a)+y*Math.cos(a);assert.ok(xx>=-1e-8&&xx<=C.W+1e-8);assert.ok(yy>=-1e-8&&yy<=C.H+1e-8);}}});
test('crop rejects invalid and overcropping',()=>{assert.throws(()=>C.placement({x:0,y:0,width:100,height:150},0,[.5,0,.5,0]));assert.throws(()=>C.validateCrop([-1,0,0,0]));});
test('non-thermal layout never auto-approved',()=>{const d={id:'doc'};const [l]=C.makeLabels(d,[{code:A,verified:true,layoutOK:false}]);assert.equal(l.verified,false);});
test('multipage barcode alone is insufficient physical evidence',()=>{const b=batch([A,null]);C.merge(b,b.labels[0].id,[b.labels[1].id]);b.labels[0].verified=true;b.labels[0].layoutApproved=true;assert.equal(C.scan(b,A).kind,'incomplete');assert.equal(b.labels[0].found,false);assert.equal(C.scan(b,A,{allPagesConfirmed:true}).kind,'found');assert.equal(b.labels[0].found,true);});

test('distinct decoded candidate identities cannot auto-verify a label',()=>{
 const e=C.evidence(['No Resi: '+A],[A,B]);assert.equal(e.verified,false);
 assert.equal(C.evidence(['No Resi: '+A],[A,A]).verified,true);
 const d={id:'doc'};assert.equal(C.makeLabels(d,[{...e,layoutOK:true}])[0].verified,false);
});
