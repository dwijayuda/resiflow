// Trusted operator-side, offline utilities. Never import in the Worker.
import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
export function need(ok,code){if(!ok)throw new Error(code);}
export function keys(value,fields,code='invalid_shape'){
 need(value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===fields.length&&fields.every(k=>Object.hasOwn(value,k)),code);
}
export function canonical(value){
 if(value===null||typeof value==='boolean'||typeof value==='string')return JSON.stringify(value);
 if(typeof value==='number'){need(Number.isSafeInteger(value),'invalid_number');return JSON.stringify(value);}
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 need(value&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype,'invalid_value');
 return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
}
export const hash=value=>createHash('sha256').update(value).digest('hex');
export const digest=value=>hash(canonical(value));
export const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export const text=(v,min,max)=>typeof v==='string'&&v.length>=min&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
export function exactOrigin(value,{local=false}={}){
 need(typeof value==='string','invalid_origin');
 let u;try{u=new URL(value);}catch{throw Error('invalid_origin');}
 const fixture=local&&u.protocol==='http:'&&u.hostname==='localhost'&&u.port!=='';
 need(u.origin===value&&!u.username&&!u.password&&(fixture||(u.protocol==='https:'&&u.port===''&&!isIP(u.hostname)&&u.hostname.includes('.')&&u.hostname.length<=253&&u.hostname.split('.').every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))&&u.hostname!=='workers.dev'&&!u.hostname.endsWith('.workers.dev'))),'invalid_origin');
 return u;
}
export function unique(values,code='duplicate_value'){need(new Set(values).size===values.length,code);}
export const parentSha='2c4e8b4d5fc542ab3d485252536d713210a8b2e6';
