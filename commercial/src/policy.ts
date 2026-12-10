export type Status='inactive'|'active'|'suspended';
export type Action='extend'|'suspend'|'reinstate';
export type Term='30d'|'12m';
export type Intent={target:string;revision:number;action:Action;term?:Term;paymentReference?:string};
export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export class Rejected extends Error{readonly status:number;readonly code:string;constructor(status:number,code:string){super(code);this.status=status;this.code=code;}}
export function requireValue(value:unknown,status=400,code='invalid_request'):asserts value{if(!value)throw new Rejected(status,code);}
export function object(value:unknown,allowed:readonly string[]):Record<string,unknown>{
 requireValue(value!==null&&typeof value==='object'&&!Array.isArray(value));const v=value as Record<string,unknown>;requireValue(Object.keys(v).every(k=>allowed.includes(k)));return v;
}
export function uuid(v:unknown):string{requireValue(typeof v==='string'&&UUID.test(v));return v;}
export function integer(v:unknown):number{requireValue(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0);return v;}
export function parseIntent(v:unknown):Intent{
 const x=object(v,['target','revision','action','term','paymentReference']);const target=uuid(x.target),revision=integer(x.revision),action=x.action;
 requireValue(action==='extend'||action==='suspend'||action==='reinstate');
 if(action!=='extend'){requireValue(!('term'in x)&&!('paymentReference'in x));return {target,revision,action};}
 requireValue(x.term==='30d'||x.term==='12m');
 // Bounded ASCII provider/transfer identifier, no arbitrary notes or shipment field.
 requireValue(typeof x.paymentReference==='string'&&/^[A-Za-z0-9]{2,12}:[A-Za-z0-9_-]{3,80}$/.test(x.paymentReference));
 return {target,revision,action,term:x.term,paymentReference:x.paymentReference.toUpperCase()};
}
export function expiry(base:number,term:Term):number{
 requireValue(Number.isSafeInteger(base)&&base>=0&&base<=253402300799);
 if(term==='30d'){const next=base+2592000;requireValue(next<=253402300799);return next;}
 const d=new Date(base*1000),y=d.getUTCFullYear()+1,m=d.getUTCMonth(),day=d.getUTCDate();
 requireValue(y<=9999);
 const last=new Date(Date.UTC(y,m+1,0)).getUTCDate();
 const next=Date.UTC(y,m,Math.min(day,last),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds())/1000;
 requireValue(Number.isSafeInteger(next)&&next>base);return next;
}
export function proposal(current:{status:Status;paid_through:number;revision:number},intent:Intent,now:number){
 requireValue(current.revision===intent.revision,409,'stale_revision');
 if(intent.action==='extend'){requireValue(intent.term&&intent.paymentReference);return {status:current.status==='suspended'?'suspended':'active',paidThrough:expiry(Math.max(now,current.paid_through),intent.term),reason:'verified-payment'} as const;}
 if(intent.action==='suspend'){requireValue(current.status==='active',409,'invalid_transition');return {status:'suspended',paidThrough:current.paid_through,reason:'owner-suspension'} as const;}
 requireValue(current.status==='suspended'&&current.paid_through>now,409,'invalid_transition');return {status:'active',paidThrough:current.paid_through,reason:'owner-reinstatement'} as const;
}
