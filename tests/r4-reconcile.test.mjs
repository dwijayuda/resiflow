import test from 'node:test';import assert from 'node:assert/strict';
import {newBatch,transition,regionRef,verifyHistory} from '../src/domain/reference.ts';
import {normalizeScan,reconcile,physicalCommand,parsePending,parseJournal,CHUNK} from '../src/scan/reconcile.ts';
const A='SPXID8100000000',B='SPXID8100000001',C='SPXID8100000002',D='SPXID8100000003';
const hash='a'.repeat(64),rect=[0,0,10000,10000];
function fixture(){let b=newBatch('scan-batch');const d={hash,pageCount:5,regions:Array.from({length:5},(_,page)=>({id:'p'+page,page,rect,kind:'unresolved'}))};
 b=transition(b,{batch:b.id,expectedRev:b.rev,command:{kind:'import',document:d}}).next;
 const rs=d.regions.map(r=>({...r,kind:'component'})),unit=(id,carrier,code,indices)=>({id,identity:{carrier,code},regions:indices.map(i=>regionRef(d,rs[i])),evidence:{kind:'manual',reason:'synthetic confirmed'}});
 b=transition(b,{batch:b.id,expectedRev:b.rev,command:{kind:'classify',hash,regions:rs,units:[unit('single','spx',A,[0]),unit('multi','spx',B,[1,2]),unit('same1','spx',C,[3]),unit('same2','jne',C,[4])]}}).next;return b;}
test('scan normalization exact, no substrings or Unicode alias',()=>{assert.equal(normalizeScan(' '+A.toLowerCase()+' '),A);for(const x of ['SPXID８100000000','prefix '+A,A+'-', 'ABCDEFXX','123','A'.repeat(33)])assert.equal(normalizeScan(x),null);assert.throws(()=>reconcile(fixture(),[A.toLowerCase()]));});
test('scan queue preserves exact identity, component and ambiguity rules; no false print or dispatch',()=>{const b=fixture(),out=reconcile(b,[A,A,B,C,D]);assert.deepEqual(out.results.map(x=>x.status),['observed','duplicate','components','ambiguous','unknown']);assert.deepEqual(out.next.found,['single']);assert.deepEqual(b.found,[]);assert.deepEqual(out.next.printed,[]);assert.ok(verifyHistory(out.next));const u=b.units[1];assert.throws(()=>physicalCommand(b,u.id,[u.regions[0]],'checked'));const c=physicalCommand(out.next,u.id,u.regions,'all physically inspected');const next=transition(out.next,{batch:b.id,expectedRev:out.next.rev,command:c}).next;assert.deepEqual(next.found,['single','multi']);assert.ok(verifyHistory(next));});
test('500 continuous mixed scan inputs accounted without cross-batch mutation',()=>{const b=fixture(),other=newBatch('other');let next=b;const codes=Array.from({length:500},(_,i)=>[A,B,C,D][i%4]);let results=[];for(let i=0;i<codes.length;i+=CHUNK){const out=reconcile(next,codes.slice(i,i+CHUNK));next=out.next;results.push(...out.results);}assert.equal(results.length,500);assert.equal(results.filter(x=>x.status==='observed').length,1);assert.equal(results.filter(x=>x.status==='duplicate').length,124);for(const status of ['components','ambiguous','unknown'])assert.equal(results.filter(x=>x.status===status).length,125);assert.equal(next.rev,b.rev+1);assert.ok(verifyHistory(next));assert.deepEqual(other.found,[]);});
test('pending journal bounds and invalid entries fail closed',()=>{assert.deepEqual(parsePending(null),[]);assert.deepEqual(parsePending(JSON.stringify([A,A,B])),[A,A,B]);for(const raw of ['{}','[null]',JSON.stringify([A.toLowerCase()]),JSON.stringify(Array(1001).fill(A))])assert.throws(()=>parsePending(raw));});

test('pending journal binds codes to exact workspace revision and rejects old unscoped arrays',()=>{
 const j={version:1,revision:7,codes:[A,B]};assert.deepEqual(parseJournal(JSON.stringify(j)),j);assert.equal(parseJournal(null),null);
 for(const x of [[A],{...j,revision:-1},{...j,revision:1.5},{...j,version:2},{...j,codes:[]},{...j,codes:[null]},{...j,extra:true}])assert.throws(()=>parseJournal(JSON.stringify(x)));
});
test('500 distinct exact single-component shipments each recorded once',()=>{
 let b=newBatch('unique-500');const codes=Array.from({length:500},(_,i)=>'SPXID'+(8300000000+i));
 const d={hash,pageCount:500,regions:codes.map((_,page)=>({id:'p'+page,page,rect,kind:'unresolved'}))};
 b=transition(b,{batch:b.id,expectedRev:b.rev,command:{kind:'import',document:d}}).next;
 const regions=d.regions.map(r=>({...r,kind:'component'}));b=transition(b,{batch:b.id,expectedRev:b.rev,command:{kind:'classify',hash,regions,units:codes.map((code,i)=>({id:'u'+i,identity:{carrier:'spx',code},regions:[regionRef(d,regions[i])],evidence:{kind:'manual',reason:'synthetic fixture'}}))}}).next;
 let seen=[];for(let i=0;i<codes.length;i+=CHUNK){const r=reconcile(b,codes.slice(i,i+CHUNK));b=r.next;seen.push(...r.results);}
 assert.equal(seen.length,500);assert.ok(seen.every(r=>r.status==='observed'));assert.equal(b.found.length,500);assert.equal(new Set(b.found).size,500);assert.equal(b.printed.length,0);assert.ok(verifyHistory(b));
});
