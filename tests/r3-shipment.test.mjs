import test from 'node:test';import assert from 'node:assert/strict';
import {splitRegion,draftOf,pageGrid,manualClassification} from '../src/document/classification.ts';
import {validateDocument,transition,newBatch,verifyHistory} from '../src/domain/reference.ts';
import {parseShipmentTruth,countShipments,shipmentSummary,zeroShipments} from '../src/document/shipment-evaluation.ts';
import {PROFILE_ID,PROFILE,assessProfile,matchesProfile} from '../src/document/profiles.ts';
const H='a'.repeat(64),J='b'.repeat(64),A='SPXID8100000000',B='SPXID8100000001';
const doc={hash:H,pageCount:1,regions:pageGrid(0,1,1)};
test('irregular T-junction partition is exact, unique, bounded and reversible',()=>{
 const draft=draftOf(doc,[]),first=splitRegion(doc,draft,draft[0].region.id,'y',3000),second=splitRegion(doc,first,first[1].region.id,'x',6500);
 assert.equal(second.length,3);assert.deepEqual(second.map(d=>d.region.rect),[[0,0,10000,3000],[0,3000,6500,10000],[6500,3000,10000,10000]]);
 validateDocument({...doc,regions:second.map(d=>d.region)});assert.equal(draft.length,1);
 for(const c of [0,10000,1.5,NaN])assert.throws(()=>splitRegion(doc,draft,draft[0].region.id,'x',c));
 const full=draftOf({...doc,regions:pageGrid(0,8,8)},[]);assert.throws(()=>splitRegion(doc,full,full[0].region.id,'x',100));
 let b=transition(newBatch('b'),{batch:'b',expectedRev:0,command:{kind:'import',document:doc}}).next;
 b=transition(b,{batch:'b',expectedRev:1,command:manualClassification(doc,second)}).next;assert.ok(verifyHistory(b));
});
test('splitting a classified region resets its entire group across pages',()=>{
 const d={hash:H,pageCount:2,regions:[...pageGrid(0,1,1),...pageGrid(1,1,1)]};
 const ds=draftOf(d,[]).map(x=>({...x,region:{...x.region,kind:'component'},code:A,group:'same',reason:'checked'}));
 const result=splitRegion(d,ds,ds[0].region.id,'y',2500);assert.equal(result.length,3);assert.ok(result.every(x=>x.region.kind==='unresolved'&&x.code===''&&x.reason===''));assert.equal(manualClassification(d,result).units.length,0);
});
test('profile evidence never grants automatic eligibility, rejects other carriers and aliases',()=>{
 assert.equal(PROFILE.automaticEnabled,false);assert.equal(matchesProfile({carrier:'jne',code:A}),false);
 for(const e of [{text:[A],decoded:[A],errors:[]},{text:[A],decoded:[A,B],errors:[]},{text:[A],decoded:[A],errors:['partial']}]){const a=assessProfile(e);assert.equal(a.complete,false);assert.equal(a.automaticEligible,false);}
 assert.equal(assessProfile({text:[A],decoded:[A],errors:[]}).identity.code,A);
});
const regions=[{id:'a',page:0,rect:[0,0,10000,3000],role:'required',shipment:'u'},{id:'b',page:0,rect:[0,3000,6500,10000],role:'required',shipment:'u'},{id:'c',page:0,rect:[6500,3000,10000,10000],role:'nonlabel',shipment:null}];
const td=(hash,split,cohort)=>({hash,split,cohort,regions:structuredClone(regions),shipments:[{id:'u',identity:{carrier:'spx',code:A},eligible:true,regions:['a','b']}]});
const truth=()=>({version:2,source:'synthetic',permissionConfirmed:true,frozenBeforeEvaluation:true,profile:PROFILE_ID,documents:[td(H,'development','d'),td(J,'holdout','h')]});
const parse=t=>parseShipmentTruth(JSON.stringify(t),[doc,{...doc,hash:J}]);
test('shipment truth rejects overlapping cohorts, missing components, invalid eligibility and unknown fields',()=>{
 assert.deepEqual(parse(truth()),truth());
 for(const change of [t=>t.documents[1].cohort='d',t=>t.documents[0].shipments[0].regions=['a'],t=>t.documents[0].regions[1].shipment='other',t=>t.documents[0].regions[2].shipment='u',t=>t.documents[0].shipments[0].identity.carrier='jne',t=>t.profile='approved',t=>t.automaticEnabled=true]){const t=truth();change(t);assert.throws(()=>parse(t));}
});
test('shipment scoring requires exact component set, distinguishes merge, split and negative suggestions',()=>{
 const d=parse(truth()).documents[0];const count=(a,b,c)=>countShipments(d,new Map([['a',a],['b',b],['c',c]]));
 assert.equal(count(A,A,null).exactCompleteSuggestions,1);
 const partial=count(A,null,null);assert.equal(partial.exactCompleteSuggestions,0);assert.equal(partial.wrongGroups,1);assert.equal(partial.incompleteShipments,1);
 const split=count(A,B,null);assert.equal(split.wrongGroups,1);assert.equal(split.unexpectedGroups,1);
 const merge=count(A,A,A);assert.equal(merge.exactCompleteSuggestions,0);assert.equal(merge.negativeSuggestions,1);assert.equal(merge.wrongGroups,1);
 assert.throws(()=>countShipments(d,new Map([['a',A]])));
 const report=shipmentSummary('synthetic',count(A,A,null),zeroShipments());assert.equal(report.automaticCoverage,null);assert.equal(report.automaticProfileEnabled,false);assert.equal(report.cohortIndependentlyVerified,false);assert.ok(!JSON.stringify(report).includes(A));assert.ok(!JSON.stringify(report).includes(H));
});
