import test from 'node:test';
import assert from 'node:assert/strict';
import {newBatch,transition,regionRef} from '../src/domain/reference.ts';
import {sourcePlan} from '../src/print/source-plan.ts';
const H='a'.repeat(64),identity={carrier:'spx',code:'SPXID8000000001'};
function fixture(){
 let b=newBatch('b');const step=c=>{b=transition(b,{batch:b.id,expectedRev:b.rev,command:c}).next;};
 const d={hash:H,pageCount:2,regions:[0,1].map(page=>({id:'r'+page,page,rect:[0,0,10000,10000],kind:'unresolved'}))};
 step({kind:'import',document:d});const regions=d.regions.map(r=>({...r,kind:'component'}));
 step({kind:'classify',hash:H,regions,units:[{id:'u',identity,regions:[regionRef(d,regions[1]),regionRef(d,regions[0])],evidence:{kind:'manual',reason:'synthetic reviewed'}}]});
 step({kind:'close'});step({kind:'plan',id:'j',units:['u']});return b;
}
test('R5 ordered source plan preserves every required component and does not confirm',()=>{
 const b=fixture(),before=structuredClone(b),p=sourcePlan(b,'j');
 assert.deepEqual(p.map(x=>[x.hash,x.sourcePage,x.outputPage]),[[H,1,1],[H,0,2]]);
 assert.deepEqual(p.map(x=>x.region),b.jobs[0].entries[0].regions);
 p[0].identity.code='changed';p[0].rect[0]=100;
 assert.deepEqual(b,before);assert.deepEqual(b.printed,[]);
});
test('R5 refuses wrong job and invalid or cancelled manifests',()=>{
 const b=fixture();assert.throws(()=>sourcePlan(b,'wrong'));
 const invalid=structuredClone(b);invalid.jobs[0].entries[0].regions.pop();
 assert.throws(()=>sourcePlan(invalid,'j'));
 const cancelled=transition(b,{batch:b.id,expectedRev:b.rev,command:{kind:'cancel',id:'j',reason:'test'}}).next;
 assert.throws(()=>sourcePlan(cancelled,'j'));
});
