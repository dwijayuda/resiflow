// Trusted owner-side verifier only: never imported by the staging Worker entry.
import {generateRegistrationOptions,verifyRegistrationResponse,type RegistrationResponseJSON} from '@simplewebauthn/server';
import {requireValue} from '../src/policy.ts';
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export async function enrollmentOptions(accountId:string,origin:string){
 const rpID=new URL(origin).hostname;
 return generateRegistrationOptions({rpName:'ResiFlow staging',rpID,userID:new TextEncoder().encode(accountId),userName:accountId,userDisplayName:'ResiFlow administrator',attestationType:'none',authenticatorSelection:{residentKey:'discouraged',userVerification:'required'},supportedAlgorithmIDs:[-7],timeout:60000});
}
export async function verifyEnrollment(response:RegistrationResponseJSON,challenge:string,origin:string){
 const rpID=new URL(origin).hostname;
 requireValue(response.type==='public-key'&&response.id===response.rawId&&/^[A-Za-z0-9_-]{16,512}$/.test(response.id)&&response.response.clientDataJSON.length<=1536&&response.response.attestationObject.length<=8192,401,'invalid_registration');
 const raw=response.response.clientDataJSON.replace(/-/g,'+').replace(/_/g,'/');
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(Uint8Array.from(atob(raw.padEnd(Math.ceil(raw.length/4)*4,'=')),c=>c.charCodeAt(0))));
 requireValue(data.type==='webauthn.create'&&data.origin===origin&&data.challenge===challenge&&(data.crossOrigin===undefined||data.crossOrigin===false)&&data.topOrigin===undefined,401,'invalid_registration');
 const r=await verifyRegistrationResponse({response,expectedChallenge:challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,supportedAlgorithmIDs:[-7]});
 requireValue(r.verified&&r.registrationInfo&&r.registrationInfo.userVerified,401,'invalid_registration');
 const info=r.registrationInfo,c=info.credential;
 requireValue(c.id===response.id&&c.publicKey.length<=1536,401,'invalid_registration');
 return {id:c.id,publicKey:b64(c.publicKey),counter:c.counter,deviceType:info.credentialDeviceType,backedUp:info.credentialBackedUp,origin,rpID};
}
