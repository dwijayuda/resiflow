import {adminRequest} from './ledger';
type Options={challenge:string;rpId:string;timeout?:number;userVerification:string;allowCredentials:{id:string;type:string}[]};
function bytes(s:string){if(!/^[A-Za-z0-9_-]+$/.test(s)||s.length>512)throw Error('Tantangan tidak valid');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));}
const b64=(b:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export async function stepUp(){
 if(!window.isSecureContext||!window.PublicKeyCredential||window.top!==window.self)throw Error('Autentikator tidak tersedia pada origin ini');
 const options=await adminRequest('/api/admin/stepup/start',{}) as Options;
 if(options.rpId!==location.hostname||options.userVerification!=='required'||!Array.isArray(options.allowCredentials)||options.allowCredentials.length!==1||options.allowCredentials[0].type!=='public-key')throw Error('Tantangan tidak valid');
 const credential=await navigator.credentials.get({publicKey:{challenge:bytes(options.challenge),rpId:options.rpId,timeout:60000,userVerification:'required',allowCredentials:[{type:'public-key',id:bytes(options.allowCredentials[0].id)}]}});
 if(!(credential instanceof PublicKeyCredential)||!(credential.response instanceof AuthenticatorAssertionResponse))throw Error('Autentikator tidak memberikan bukti');
 const r=credential.response;
 await adminRequest('/api/admin/stepup/finish',{id:credential.id,rawId:b64(credential.rawId),type:'public-key',response:{clientDataJSON:b64(r.clientDataJSON),authenticatorData:b64(r.authenticatorData),signature:b64(r.signature),...(r.userHandle?{userHandle:b64(r.userHandle)}:{})},clientExtensionResults:{}});
}
