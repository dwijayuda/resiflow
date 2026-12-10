import {test} from 'node:test';
import assert from 'node:assert/strict';
import {empty,selectAccount,logout,logoutConfirmed,beginRefresh,finishRefresh,observeClock,permits,GRACE} from '../src/entitlement.ts';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',W=1800000000,T=1799999999;
const snapshot=(accountId=A,revision=1,serverTime=T,paidThrough=T+GRACE*2,status='active')=>({kind:'snapshot',value:{accountId,revision,serverTime,paidThrough,status,entitled:status==='active'&&paidThrough>serverTime}});
function online(s=selectAccount(empty('local'),A,W),v=snapshot(),wall=W){const r=beginRefresh(s);return finishRefresh(r.state,r.request,v,wall);}
test('R7 local entitlement never exceeds paid-through or seven-day grace, outage cannot renew',()=>{
 let s=online();assert.equal(permits(s,'new-work',W),true);assert.equal(permits(s,'new-work',W+GRACE-1),true);assert.equal(permits(s,'new-work',W+GRACE),false);
 let r=beginRefresh(s);s=finishRefresh(r.state,r.request,{kind:'transient'},W+100);assert.equal(s.grant.receivedWall,W);assert.equal(permits(s,'new-work',W+GRACE),false);
 s=online(selectAccount(empty('local'),A,W),snapshot(A,1,T,T+20));assert.equal(permits(s,'new-work',W+19),true);assert.equal(permits(s,'new-work',W+20),false);
 for(const c of ['read-export','settle-existing'])assert.equal(permits(s,c,W+GRACE*4),true);
});
test('R7 any relevant denial blocks in-flight successes, newer verified response only',()=>{
 let s=online();const a=beginRefresh(s),b=beginRefresh(a.state);
 s=finishRefresh(b.state,a.request,{kind:'denied'},W+1);assert.equal(s.grant,null);assert.equal(s.mode,'denied');
 assert.deepEqual(finishRefresh(s,b.request,snapshot(A,2,T+2),W+2),s);
 s=online(s,snapshot(A,3,T+3),W+3);assert.equal(permits(s,'new-work',W+3),true);
 const c=beginRefresh(s),d=beginRefresh(c.state);s=finishRefresh(d.state,c.request,snapshot(A,4,T+4,T+100,'suspended'),W+4);assert.equal(s.mode,'denied');
 assert.deepEqual(finishRefresh(s,d.request,snapshot(A,3,T+3),W+5),s);
});
test('R7 wrong account, stale revision, malformed snapshot and local clock rollback fail closed',()=>{
 let s=online();for(const v of [snapshot(B,2),snapshot(A,0),{kind:'invalid'},{kind:'snapshot',value:{entitled:true}}]){
  const r=beginRefresh(s);const x=finishRefresh(r.state,r.request,v,W+1);assert.equal(permits(x,'new-work',W+1),false);
 }
 s=observeClock(s,W+100);assert.equal(permits(s,'new-work',W+99),false);s=observeClock(s,W+99);assert.equal(s.mode,'reverify');
 s=online(s,snapshot(A,2,T+200),W+99);assert.equal(permits(s,'new-work',W+99),true);
});
test('R7 logout and account generations reject late responses and late logout confirmation',()=>{
 let s=online();const r=beginRefresh(s);s=logout(r.state,true);assert.equal(s.mode,'logout-pending');assert.throws(()=>beginRefresh(s));assert.deepEqual(finishRefresh(s,r.request,snapshot(A,2),W),s);assert.equal(permits(s,'new-work',W),false);
 const pending=s.generation;s=selectAccount(s,B,W);const b=beginRefresh(s);s=finishRefresh(b.state,b.request,snapshot(B,1),W);assert.equal(permits(s,'new-work',W),true);assert.deepEqual(logoutConfirmed(s,pending),s);assert.deepEqual(finishRefresh(s,r.request,{kind:'denied'},W),s);
});

test('R7 denial arriving after a later-started successful refresh still blocks paid work',()=>{
 let s=online(),a=beginRefresh(s),b=beginRefresh(a.state);s=finishRefresh(b.state,b.request,snapshot(A,2,T+1),W+1);assert.equal(permits(s,'new-work',W+1),true);
 s=finishRefresh(s,a.request,{kind:'denied'},W+2);assert.equal(s.mode,'denied');assert.equal(permits(s,'new-work',W+2),false);
 s=online(s,snapshot(A,3,T+3),W+3);assert.equal(permits(s,'new-work',W+3),true);assert.deepEqual(finishRefresh(s,a.request,{kind:'denied'},W+4),s);
});

test('R7 transport latency cannot extend paid-through or offline grace',()=>{
 let s=selectAccount(empty('local'),A,W);const r=beginRefresh(s);
 s=finishRefresh(r.state,r.request,snapshot(A,1,T,T+20),W+5,W);
 assert.equal(s.grant.receivedWall,W);assert.equal(permits(s,'new-work',W+19),true);assert.equal(permits(s,'new-work',W+20),false);
 const next=beginRefresh(s);const reversed=finishRefresh(next.state,next.request,snapshot(A,2,T+5),W+4,W+5);assert.equal(permits(reversed,'new-work',W+4),false);
});
