import test from 'node:test';import assert from 'node:assert/strict';
import {parseTruth,countDocument,accumulate,emptyCounts,summary} from '../src/document/evaluation.ts';
const A='SPXID8100000000',B='SPXID8100000001',H='a'.repeat(64),J='b'.repeat(64),rect=[0,0,10000,10000];
const sources=[{hash:H,pageCount:1,regions:[]},{hash:J,pageCount:1,regions:[]}];
const fixture=()=>({version:1,source:'synthetic',permissionConfirmed:true,frozenBeforeEvaluation:true,documents:[{hash:H,split:'development',regions:[{id:'r',page:0,rect,expected:A}]},{hash:J,split:'holdout',regions:[{id:'s',page:0,rect,expected:B}]}]});
const parse=x=>parseTruth(JSON.stringify(x),sources);
test('corpus manifest must be explicitly frozen, disjoint, complete and local',()=>{
 assert.deepEqual(parse(fixture()),fixture());
 for(const edit of [x=>x.permissionConfirmed=false,x=>x.frozenBeforeEvaluation=false,x=>x.documents[1].hash=H,x=>x.documents[1].hash='c'.repeat(64),x=>x.documents[1].split='development',x=>x.documents[1].regions[0].rect=[0,0,1,1],x=>x.documents[1].regions[0].expected='invalid',x=>x.documents[1].regions[0].name='private',x=>x.documents[1].regions=[]]){const x=fixture();edit(x);assert.throws(()=>parse(x));}
});
test('report counts correct, incorrect and abstained candidates without exposing identity or hash',()=>{
 const x=parse(fixture());const d=countDocument(x.documents[0],new Map([['r',A]])),h=countDocument(x.documents[1],new Map([['s',A]]));
 assert.equal(d.correctSuggestions,1);assert.equal(h.wrongSuggestions,1);
 const a=countDocument(x.documents[1],new Map([['s',null]]));assert.equal(a.abstainedEligible,1);
 const u=countDocument({...x.documents[1],regions:[{...x.documents[1].regions[0],expected:null}]},new Map([['s',A]]));assert.equal(u.unexpectedSuggestions,1);
 assert.throws(()=>countDocument(x.documents[1],new Map([['wrong',A]])));
 const report=summary(x.source,accumulate(emptyCounts(),d),h),json=JSON.stringify(report);
 assert.equal(report.automaticCoverage,null);assert.equal(report.automaticProfileEnabled,false);assert.equal(report.provenanceIndependentlyVerified,false);
 for(const secret of [A,B,H,J])assert.ok(!json.includes(secret));assert.equal(report.holdout.wrongSuggestions,1);
});
