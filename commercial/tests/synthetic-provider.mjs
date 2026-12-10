// Separate browser hostname; fixed test-only bridge to a second workerd service.
// Host-only app cookies cannot be sent to 127.0.0.2, even though both are loopback.
import {createServer} from 'node:http';
export const APP='http://127.0.0.1:8787',PROVIDER='http://127.0.0.2:8788',CLIENT='synthetic-client',SECRET='synthetic-secret-only';
export async function syntheticProvider(app=APP){
 if(![APP,'http://localhost:8787'].includes(app))throw Error('fixture origin only');
 let unexpectedCredentials=0;
 const forward=async path=>fetch(app+'/__r7_provider'+path,{headers:{'x-r7-provider-bridge':'local-synthetic-only'},redirect:'manual',signal:AbortSignal.timeout(10000)});
 const server=createServer(async(req,res)=>{
  try{
   if(req.headers.cookie||req.headers.authorization){unexpectedCredentials++;res.writeHead(400);res.end('Unexpected credentials');return;}
   const u=new URL(req.url,PROVIDER);
   if(req.method!=='GET'||u.origin!==PROVIDER||!['/authorize','/approve','/stats'].includes(u.pathname)){res.writeHead(404);res.end();return;}
   const r=await forward(u.pathname+u.search);
   const h={};for(const k of ['content-type','cache-control','referrer-policy','content-security-policy','location','x-content-type-options']){const v=r.headers.get(k);if(v)h[k]=v;}
   res.writeHead(r.status,h);res.end(Buffer.from(await r.arrayBuffer()));
  }catch{res.writeHead(503,{'Cache-Control':'no-store'});res.end('Synthetic provider unavailable');}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(8788,'127.0.0.2',resolve);});
 return {async stats(){const r=await forward('/stats');if(!r.ok)throw Error('provider stats unavailable');return {...await r.json(),unexpectedCredentials};},close:()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);})};
}
