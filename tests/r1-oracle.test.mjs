import test from 'node:test';import assert from 'node:assert/strict';
import {GRID,validateDocument} from '../src/domain/reference.ts';
// Independent finite-cell oracle: does not use rectangle areas or overlap predicate.
test('independent bitmap oracle agrees with rectangle coverage validator on 2048 deterministic cases',()=>{
 let seed=0x7b11f00d,valid=0,invalid=0;
 const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/2**32*n);};
 const G=4,S=GRID/G,H='c'.repeat(64);
 const rect=(x0,y0,x1,y1)=>[x0,y0,x1,y1];
 for(let i=0;i<2048;i++){
  let rs=[];
  if(i%4===0){const x=1+rand(3);rs=[rect(0,0,x,4),rect(x,0,4,4)];}
  else if(i%4===1){const y=1+rand(3);rs=[rect(0,0,4,y),rect(0,y,4,4)];}
  else if(i%4===2){const x=1+rand(3);rs=[rect(0,0,x,4),rect(x-1,0,4,4)];}
  else{const n=1+rand(10);for(let j=0;j<n;j++){const x=rand(4),y=rand(4);rs.push(rect(x,y,x+1+rand(4-x),y+1+rand(4-y)));}}
  const cells=new Uint8Array(16);
  for(const [x,y,X,Y] of rs)for(let a=x;a<X;a++)for(let b=y;b<Y;b++)cells[b*4+a]++;
  const expected=cells.every(c=>c===1);
  let actual=true;try{validateDocument({hash:H,pageCount:1,regions:rs.map((r,j)=>({id:'r'+j,page:0,rect:r.map(x=>x*S),kind:'unresolved'}))});}catch{actual=false;}
  assert.equal(actual,expected,JSON.stringify({i,rs,cells:[...cells]}));if(expected)valid++;else invalid++;
 }
 assert.ok(valid>=1024);assert.ok(invalid>=512);assert.equal(valid+invalid,2048);
});
