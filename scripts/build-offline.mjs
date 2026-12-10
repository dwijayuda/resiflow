// Build-only asset inventory. No shipping data, arbitrary runtime URL, or account response is cached.
import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {join} from 'node:path';
const mode=process.argv[2];if(mode!==undefined&&mode!=='commercial')throw Error('Unknown build mode');
const root=new URL(mode==='commercial'?'../dist-commercial/':'../dist/',import.meta.url);
const digest=b=>createHash('sha256').update(b).digest('base64');
function crc32(b){let c=0xffffffff;for(const v of b){c^=v;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return (c^0xffffffff)>>>0;}
function chunk(type,data){const tag=Buffer.from(type),head=Buffer.alloc(8),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tag.copy(head,4);tail.writeUInt32BE(crc32(Buffer.concat([tag,data])));return Buffer.concat([head,data,tail]);}
function icon(size){const raw=Buffer.alloc((size*3+1)*size),h=Buffer.alloc(13);h.writeUInt32BE(size);h.writeUInt32BE(size,4);h[8]=8;h[9]=2;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const u=x/size,v=y/size,white=u>.22&&u<.78&&v>.22&&v<.78,bar=white&&v>.37&&v<.63&&u>.29&&u<.71&&[0,2,3,6,8,11,12,15].includes(Math.floor((u-.29)/.42*16)),rgb=bar?[23,76,62]:white?[248,250,244]:[23,76,62];const i=y*(size*3+1)+1+x*3;raw.set(rgb,i);}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}
await mkdir(new URL('icons/',root),{recursive:true});for(const n of [192,512])await writeFile(new URL('icons/rf-'+n+'.png',root),icon(n));
async function walk(dir){const entries=await readdir(new URL(dir+'/',root),{withFileTypes:true}),out=[];for(const e of entries){const p=join(dir,e.name).replaceAll('\\','/');if(e.isDirectory())out.push(...await walk(p));else if(e.isFile())out.push('/'+p);else throw Error('Unexpected build asset: '+p);}return out;}
const paths=['/index.html','/manifest.webmanifest',...await walk('assets'),...await walk('pdf-assets'),...await walk('icons')].sort();
if(new Set(paths).size!==paths.length||paths.some(p=>!/^\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(p)||p.split('/').includes('..')))throw Error('Unexpected asset path');
const entries=await Promise.all(paths.map(async p=>[p,'sha256-'+digest(await readFile(new URL(p.slice(1),root)))]));
const version=createHash('sha256').update(JSON.stringify(entries)).update(await readFile(new URL(import.meta.url))).digest('hex');
const worker=`// Generated from exact build bytes. No runtime cache discovery.
const VERSION=${JSON.stringify(version)},NAME='resiflow-app:'+VERSION,ASSETS=new Map(${JSON.stringify(entries)});
async function verified(path){const integrity=ASSETS.get(path);if(!integrity)throw Error('Asset not allowed');const r=await fetch(new Request(new URL(path==='/index.html'?'/':path,self.location.origin),{credentials:'omit',cache:'no-store',redirect:'error',integrity}));if(!r.ok||r.redirected||r.type==='opaque')throw Error('Asset unavailable');return r;}
async function intact(path,response){if(!response.ok||response.redirected||response.type==='opaque')return false;try{const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer()));return ASSETS.get(path)==='sha256-'+btoa(String.fromCharCode(...hash));}catch{return false;}}
self.addEventListener('install',event=>{event.waitUntil((async()=>{const cache=await caches.open(NAME),paths=[...ASSETS.keys()];try{for(let i=0;i<paths.length;i+=8){const settled=await Promise.allSettled(paths.slice(i,i+8).map(async path=>{await cache.put(path,await verified(path));}));if(settled.some(r=>r.status==='rejected'))throw Error('Incomplete application build');}}catch(e){await caches.delete(NAME);throw e;}})());});
// Deliberately no skipWaiting, clients.claim, automatic reload, or mutation of workspace storage.
self.addEventListener('activate',event=>{event.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith('resiflow-app:')&&name!==NAME)await caches.delete(name);})());});
self.addEventListener('fetch',event=>{const r=event.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin||u.search||r.headers.has('range'))return;
 const path=u.pathname==='/'&&r.mode==='navigate'?'/index.html':u.pathname;if(!ASSETS.has(path))return;
 event.respondWith((async()=>{const c=await caches.open(NAME),hit=await c.match(path);if(hit&&await intact(path,hit))return hit;if(hit)await c.delete(path);try{const response=await verified(path);await c.put(path,response.clone());return response;}catch{return new Response('Aset aplikasi tidak tersedia. Sambungkan kembali untuk pemulihan.',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}});}})());});
`;
await writeFile(new URL('sw.js',root),worker);console.log('Offline build '+version+' ('+entries.length+' verified assets)');
