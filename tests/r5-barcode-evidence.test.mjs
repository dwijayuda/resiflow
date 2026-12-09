import test from 'node:test';
import assert from 'node:assert/strict';
import {checkPreviewEvidence} from '../src/print/barcode-evidence.ts';
const code='SPXID8100000000',other='SPXID8100000010',both=new Set([203,300]),empty={decoded:[],text:[],errors:[]};
test('R5 both actual DPI decodes required; preview abstention is not a conflicting decode',()=>{
 assert.doesNotThrow(()=>checkPreviewEvidence(empty,code,both,'source'));
 for(const dpis of [new Set(),new Set([203]),new Set([300])])assert.throws(()=>checkPreviewEvidence({...empty,decoded:[code]},code,dpis,'source'),/DPI/);
});
test('R5 preview conflicts and decoder errors veto even successful thermal-resolution checks',()=>{
 for(const e of [{...empty,decoded:[other]},{...empty,decoded:[code,other]},{...empty,text:[other]},{...empty,errors:['decode failed']}])assert.throws(()=>checkPreviewEvidence(e,code,both,'output'));
 assert.doesNotThrow(()=>checkPreviewEvidence({...empty,decoded:[code],text:[code]},code,both,'output'));
});
