import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expiry,proposal,parseIntent} from '../src/policy.ts';
const id='00000000-0000-4000-8000-000000000001';
test('R7 UTC expiry clamps leap day, uses exactly 30 days, preserves seconds',()=>{
 const base=Date.parse('2024-02-29T12:34:56Z')/1000;
 assert.equal(new Date(expiry(base,'12m')*1000).toISOString(),'2025-02-28T12:34:56.000Z');
 assert.equal(expiry(base,'30d')-base,2592000);
 assert.throws(()=>expiry(253402300799,'12m'));
});
test('R7 strict intent and fixed membership state rules',()=>{
 const i=parseIntent({target:id,revision:0,action:'extend',term:'30d',paymentReference:'bank:transfer-123'});
 assert.equal(i.paymentReference,'BANK:TRANSFER-123');
 for(const bad of [{...i,workspace:'canary'},{...i,paymentReference:'contains spaces'},{...i,revision:-1},{target:id,revision:0,action:'suspend',term:'30d'}])assert.throws(()=>parseIntent(bad));
 assert.deepEqual(proposal({status:'inactive',paid_through:0,revision:0},i,100),{status:'active',paidThrough:2592100,reason:'verified-payment'});
 assert.equal(proposal({status:'suspended',paid_through:200,revision:0},i,100).status,'suspended');
 assert.throws(()=>proposal({status:'suspended',paid_through:99,revision:0},{target:id,revision:0,action:'reinstate'},100));
 assert.throws(()=>proposal({status:'active',paid_through:200,revision:1},i,100));
});
