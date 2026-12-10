// Bounded anonymous protocol probes only. No authenticated application
// session, no arbitrary URL, no redirect following, no raw response logging.
import {routeCases,summarizeResponse,assertRouteEvidence} from '../contract.mjs';
import {need,exactOrigin,keys,sha,uuid} from './core.mjs';
import {validatePlan} from './config.mjs';
async function capture(origin,rootDigest,transport){
 need(sha(rootDigest),'invalid_root_digest');
 const observations={};
 for(const [name,route] of Object.entries(routeCases)){
  const url=origin+route.path;let r;
  try{
   r=await transport(url,{method:route.method,redirect:'manual',credentials:'omit',cache:'no-store',headers:route.method==='POST'?{'content-type':'application/json'}:{},...(route.method==='POST'?{body:'{}'}:{}),signal:AbortSignal.timeout(8000)});
   need(r instanceof Response&&!r.redirected&&(!r.url||r.url===url),'unexpected_response_destination');
   const reader=r.body?.getReader();const chunks=[];let size=0;
   if(reader){try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;need(size<=1048576,'response_too_large');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}}
   const bytes=Buffer.concat(chunks);observations[name]=await summarizeResponse(new Response(bytes,{status:r.status,headers:r.headers}));
  }catch{throw Error('probe_failed:'+name);}
 }
 assertRouteEvidence(rootDigest,observations);
 return {mode:'bounded-anonymous-route-observations',observations};
}
// Call only after separate remote authorization and approval of public
// anonymous protocol probes. Authorization reference is a caller assertion,
// not verified cryptographic authority; manual gate still mandatory.
// No CLI, no eager fetch, no credentials or custom headers accepted.
export async function captureHostedRoutes(plan,scope,rootDigest){
 validatePlan(plan);keys(scope,['approvedOrigin','approvalRef','approvedVersion','anonymousProbesApproved'],'probe_scope');
 need(scope.approvedOrigin===plan.origin&&scope.approvalRef===plan.approvalRef&&uuid(scope.approvedVersion)&&scope.anonymousProbesApproved===true,'probe_not_approved');
 return capture(exactOrigin(plan.origin).origin,rootDigest,fetch);
}
// Local fixtures only: no non-loopback URLs, no credentials.
export async function captureLocalRoutes(origin,rootDigest,transport=fetch){
 const u=exactOrigin(origin,{local:true});need(u.protocol==='http:'&&u.hostname==='localhost','local_probe_only');
 return capture(origin,rootDigest,transport);
}
