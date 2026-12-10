'use strict';
// Not an application asset or enrollment endpoint. Serve only through an
// independently authorized temporary, private, exact-origin ceremony.
const input=document.querySelector('#options'),button=document.querySelector('#register'),status=document.querySelector('#status');
let selected=null,selectionEpoch=0;
input.addEventListener('change',async()=>{
 const epoch=++selectionEpoch;selected=null;button.disabled=true;
 try{
  const file=input.files?.[0];if(!file||file.size>16384)throw Error();
  const data=JSON.parse(await file.text()),p=data.options;
  if(!window.isSecureContext||window.top!==window.self||data.origin!==location.origin||p.rp.id!==location.hostname||p.authenticatorSelection.userVerification!=='required'||p.attestation!=='none'||!Array.isArray(p.pubKeyCredParams)||p.pubKeyCredParams.length!==1||p.pubKeyCredParams[0].alg!==-7||typeof p.challenge!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(p.challenge))throw Error();
  if(epoch!==selectionEpoch)return;selected=p;button.disabled=false;status.textContent='Options ready; verify the origin and intended authenticator.';
 }catch{if(epoch===selectionEpoch)status.textContent='Options rejected.';}
});
button.addEventListener('click',async()=>{
 const p=selected;selected=null;button.disabled=true;input.value='';input.disabled=true;
 try{
  if(!p||!window.isSecureContext||window.top!==window.self)throw Error();
  const credential=await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(p)});
  if(!(credential instanceof PublicKeyCredential)||!(credential.response instanceof AuthenticatorAttestationResponse))throw Error();
  const payload=JSON.stringify(credential.toJSON());if(payload.length>16384)throw Error();
  const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='private-registration-response.json';a.click();URL.revokeObjectURL(url);
  status.textContent='Response saved. Return it privately to the owner verifier; close this page.';
 }catch{status.textContent='Registration failed; restart with new owner options.';}
});
