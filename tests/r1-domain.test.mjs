import test from 'node:test';import assert from 'node:assert/strict';
import * as D from '../src/domain/reference.ts';
const A={carrier:'spx',code:'SPXID8000000001'},B={carrier:'spx',code:'SPXID8000000002'};
const H='a'.repeat(64),H2='b'.repeat(64);
const whole=(id='r',page=0,kind='unresolved')=>({id,page,rect:[0,0,D.GRID,D.GRID],kind});
const doc=(h=H,n=1)=>({hash:h,pageCount:n,regions:Array.from({length:n},(_,p)=>whole('r'+p,p))});
const unit=(id,identity,regions)=>({id,identity,regions,evidence:{kind:'automatic',text:[identity],decoded:[identity],complete:true}});
const step=(s,command)=>D.transition(s,{batch:s.id,expectedRev:s.rev,command}).next;
function classified(n=2){let s=D.newBatch('batch');const d=doc(H,n);s=step(s,{kind:'import',document:d});const rs=d.regions.map(r=>({...r,kind:'component'}));const us=rs.map((r,i)=>unit('u'+i,{carrier:'spx',code:'SPXID'+String(8000000000+i)},[D.regionRef(d,r)]));return step(s,{kind:'classify',hash:H,regions:rs,units:us});}
function planned(n=2){let s=step(classified(n),{kind:'close'});return step(s,{kind:'plan',id:'j',units:D.missing(s)});}
const outputs=s=>s.jobs.at(-1).entries.flatMap(e=>e.regions.map(region=>({region,identity:e.identity,contentPreserved:true}))).map((o,i)=>({...o,page:i+1}));
const generated=s=>step(s,{kind:'generate',id:s.jobs.at(-1).id,hash:H2,outputs:outputs(s)});
test('I01 exact carrier-scoped identity, conflicting and incomplete evidence rejected',()=>{
 let s=D.newBatch('b'),d=doc();s=step(s,{kind:'import',document:d});const r={...d.regions[0],kind:'component'},u=unit('u',A,[D.regionRef(d,r)]);
 for(const evidence of [{kind:'automatic',text:[A],decoded:[A,B],complete:true},{kind:'automatic',text:[A],decoded:[A],complete:false},{kind:'manual',reason:''}]){
 assert.throws(()=>step(s,{kind:'classify',hash:H,regions:[r],units:[{...u,evidence}]}));}
 s=step(s,{kind:'classify',hash:H,regions:[r],units:[u]});
 for(const identity of [{...A,carrier:'jne'},{...A,code:A.code.slice(0,-1)}])assert.throws(()=>step(s,{kind:'observe',unit:'u',identity}));
 assert.deepEqual(step(s,{kind:'observe',unit:'u',identity:A}).found,['u']);
});
test('I02 exact rectangle partition, gaps and overlaps rejected',()=>{
 for(let x=1;x<D.GRID;x+=137){const left={id:'l',page:0,rect:[0,0,x,D.GRID],kind:'unresolved'},right={id:'r',page:0,rect:[x,0,D.GRID,D.GRID],kind:'unresolved'};D.validateDocument({hash:H,pageCount:1,regions:[left,right]});
 assert.throws(()=>D.validateDocument({hash:H,pageCount:1,regions:[left]}));if(x>1)assert.throws(()=>D.validateDocument({hash:H,pageCount:1,regions:[left,{...right,rect:[x-1,0,D.GRID,D.GRID]}]}));}
 const a={id:'a',page:0,rect:[0,0,5000,10000],kind:'unresolved'},b={...a,id:'b'};assert.throws(()=>D.validateDocument({hash:H,pageCount:1,regions:[a,b]}),/overlap/);
});
test('I02 components must be uniquely owned, nonlabels need reason',()=>{
 let s=D.newBatch('b'),d=doc();s=step(s,{kind:'import',document:d});const r={...d.regions[0],kind:'component'},u=unit('u',A,[D.regionRef(d,r)]);
 for(const units of [[],[u,{...u,id:'v'}]])assert.throws(()=>step(s,{kind:'classify',hash:H,regions:[r],units}));
 assert.throws(()=>step(s,{kind:'classify',hash:H,regions:[{...r,kind:'nonlabel'}],units:[]}));
});
test('I03 content identity import idempotent and scoped to batch',()=>{let s=D.newBatch('b');const d=doc();s=step(s,{kind:'import',document:d});const q=D.transition(s,{batch:s.id,expectedRev:s.rev,command:{kind:'import',document:d}});assert.equal(q.kind,'duplicate');assert.deepEqual(q.next,s);assert.equal(step(D.newBatch('other'),{kind:'import',document:d}).documents.length,1);});
test('I04 stale and cross-batch transitions reject without mutation',()=>{const s=classified(),before=structuredClone(s);for(const [batch,expectedRev] of [['wrong',s.rev],[s.id,s.rev-1]])assert.throws(()=>D.transition(s,{batch,expectedRev,command:{kind:'close'}}));assert.deepEqual(s,before);});
test('I05 I11 generation rejects missing, duplicated, reordered, changed identity or unpreserved output',()=>{const s=planned(),o=outputs(s);for(const x of [o.slice(1),[o[0],o[0]],[o[1],o[0]],[{...o[0],identity:B},o[1]],[{...o[0],contentPreserved:false},o[1]]])assert.throws(()=>step(s,{kind:'generate',id:'j',hash:H2,outputs:x}));assert.equal(s.jobs[0].phase,'planned');assert.equal(generated(s).jobs[0].phase,'generated');});
test('I06 confirmation requires generated manifest and explicit attestation',()=>{const s=planned();assert.throws(()=>step(s,{kind:'confirm',id:'j',units:['u0'],reason:'physical'}));const g=generated(s);for(const units of [[],['u9'],['u0','u0']])assert.throws(()=>step(g,{kind:'confirm',id:'j',units,reason:'physical'}));assert.throws(()=>step(g,{kind:'confirm',id:'j',units:['u0'],reason:''}));const p=step(g,{kind:'confirm',id:'j',units:['u0'],reason:'all pages physically produced'});assert.deepEqual(p.printed,['u0']);assert.equal(p.jobs[0].phase,'partial');assert.deepEqual(p.uncertain,['u1']);assert.deepEqual(D.missing(p),[]);const u=p.units.find(u=>u.id==='u1');const checked=step(p,{kind:'recheck',unit:'u1',regions:u.regions,result:'all-absent',reason:'none printed'});assert.deepEqual(D.missing(step(checked,{kind:'close'})),['u1']);});
test('I09 unresolved and duplicate identities block closing',()=>{let s=D.newBatch('b'),d=doc(H,2);s=step(s,{kind:'import',document:d});assert.throws(()=>step(s,{kind:'close'}));const rs=d.regions.map(r=>({...r,kind:'component'}));s=step(s,{kind:'classify',hash:H,regions:rs,units:rs.map((r,i)=>unit('u'+i,A,[D.regionRef(d,r)]))});assert.throws(()=>step(s,{kind:'observe',unit:'u0',identity:A}));assert.throws(()=>step(s,{kind:'close'}));assert.deepEqual(D.missing(s),[]);});
test('I10 one scan cannot establish multipage physical completeness',()=>{let s=D.newBatch('b'),d=doc(H,2);s=step(s,{kind:'import',document:d});const rs=d.regions.map(r=>({...r,kind:'component'})),u=unit('u',A,rs.map(r=>D.regionRef(d,r)));s=step(s,{kind:'classify',hash:H,regions:rs,units:[u]});assert.throws(()=>step(s,{kind:'observe',unit:'u',identity:A}));assert.throws(()=>step(s,{kind:'attest',unit:'u',regions:u.regions.slice(1),reason:'partial'}));s=step(s,{kind:'attest',unit:'u',regions:u.regions,reason:'checked both'});assert.deepEqual(s.found,['u']);assert.deepEqual(s.printed,[]);});
test('I12 pending lock, cancel and interrupt never confirm',()=>{for(const s of [planned(),generated(planned())]){assert.throws(()=>step(s,{kind:'reopen',reason:'change'}));for(const kind of ['cancel','interrupt']){const t=step(s,{kind,id:'j',reason:'uncertain printer'});assert.equal(t.printed.length,0);assert.deepEqual(D.missing(t),s.jobs[0].phase==='generated'?[]:['u0','u1']);assert.throws(()=>step(t,{kind:'confirm',id:'j',units:['u0'],reason:'late'}));}}});
test('I06 printed provenance forbids injected status',()=>{const s=classified();s.printed=['u0'];assert.throws(()=>D.validate(s),/provenance/);});
test('property: all nonempty subsets for up to six units maintain C subset G subset M',()=>{let cases=0;for(let n=1;n<=6;n++){const s=step(classified(n),{kind:'close'}),m=D.missing(s);for(let mask=1;mask<2**n;mask++){const selected=m.filter((_,i)=>mask&(1<<i)),p=step(s,{kind:'plan',id:'j',units:selected}),g=generated(p);for(let cm=1;cm<2**selected.length;cm++){const c=selected.filter((_,i)=>cm&(1<<i)),t=step(g,{kind:'confirm',id:'j',units:c,reason:'physical'});D.validate(t);assert.deepEqual(t.printed,c);assert.ok(c.every(id=>selected.includes(id)&&m.includes(id)));assert.deepEqual(t.uncertain,selected.filter(id=>!c.includes(id)));let checked=t;for(const id of t.uncertain){const u=t.units.find(u=>u.id===id);checked=step(checked,{kind:'recheck',unit:id,regions:u.regions,result:'all-absent',reason:'physically checked'});}if(checked.session==='open')checked=step(checked,{kind:'close'});assert.deepEqual(D.missing(checked),m.filter(id=>!c.includes(id)));cases++;}}}assert.equal(cases,966);});
test('property: failed commands leave input unchanged, successful states detached',()=>{const s=planned(),before=structuredClone(s);for(const c of [{kind:'close'},{kind:'plan',id:'j2',units:['u0']},{kind:'generate',id:'wrong',hash:H2,outputs:outputs(s)},{kind:'confirm',id:'j',units:['u0'],reason:'physical'}]){assert.throws(()=>step(s,c));assert.deepEqual(s,before);}const g=generated(s);g.jobs[0].entries[0].regions.push('tamper');assert.deepEqual(s,before);});

test('I12 uncertain output requires full physical recheck before reprinting',()=>{const s=step(generated(planned()),{kind:'interrupt',id:'j',reason:'unknown outcome'});assert.throws(()=>step(s,{kind:'close'}));assert.throws(()=>step(s,{kind:'plan',id:'next',units:['u0']}));assert.throws(()=>step(s,{kind:'observe',unit:'u0',identity:s.units[0].identity}));assert.throws(()=>step(s,{kind:'recheck',unit:'u0',regions:[],result:'all-absent',reason:'partial'}));let q=step(s,{kind:'recheck',unit:'u0',regions:s.units[0].regions,result:'all-present',reason:'all physical labels found'});q=step(q,{kind:'recheck',unit:'u1',regions:s.units[1].regions,result:'all-absent',reason:'none present'});q=step(q,{kind:'close'});assert.deepEqual(D.missing(q),['u1']);assert.deepEqual(q.printed,[]);});

test('history oracle rejects forged observations and missing uncertainty',()=>{
 const s=classified();assert.equal(D.verifyHistory(s),true);
 const forged=structuredClone(s);forged.found=['u0'];assert.throws(()=>D.verifyHistory(forged),/differs from replay/);
 const interrupted=step(generated(planned()),{kind:'interrupt',id:'j',reason:'unknown output'});assert.equal(D.verifyHistory(interrupted),true);
 const removed=structuredClone(interrupted);removed.uncertain=[];assert.throws(()=>D.verifyHistory(removed),/differs from replay/);
 const confirmed=step(generated(planned()),{kind:'confirm',id:'j',units:['u0','u1'],reason:'physical'});assert.equal(D.verifyHistory(confirmed),true);
 const altered=structuredClone(confirmed);altered.jobs[0].entries[0].identity=B;assert.throws(()=>D.validate(altered),/manifest mismatch|output proof/);
});
test('history replay is deterministic, including no-op duplicate import',()=>{let s=D.newBatch('b');const d=doc();s=step(s,{kind:'import',document:d});s=step(s,{kind:'import',document:d});assert.equal(s.rev,1);assert.equal(s.events.length,1);assert.equal(D.verifyHistory(s),true);});
