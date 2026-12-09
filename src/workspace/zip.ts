// Deliberately narrow ZIP32 STORE profile. No extraction to filesystem.
export const MAX_ARCHIVE=200*1024*1024,MAX_ENTRY=50*1024*1024,MAX_META=8*1024*1024,MAX_ENTRIES=1024;
export type FileEntry={name:string;bytes:Uint8Array};
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
function check(x:unknown,m:string):asserts x {if(!x)throw Error(m);}
const pathOK=(s:string)=>s==='manifest.json'||/^pdf\/[a-f0-9]{64}\.pdf$/.test(s);
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);return n>>>0;});
export function crc32(b:Uint8Array){let c=0xffffffff;for(const n of b)c=(c>>>8)^table[(c^n)&255];return (c^0xffffffff)>>>0;}
const limit=(name:string)=>name==='manifest.json'?MAX_META:MAX_ENTRY;
export function pack(files:FileEntry[]):Uint8Array{
 check(files.length>0&&files.length<=MAX_ENTRIES&&new Set(files.map(f=>f.name)).size===files.length,'ZIP entry count/duplicate');
 const rows=files.map(f=>{check(pathOK(f.name)&&f.bytes instanceof Uint8Array&&f.bytes.length>0&&f.bytes.length<=limit(f.name),'ZIP entry bounds/path');return {...f,n:enc.encode(f.name),crc:crc32(f.bytes),offset:0};});
 const local=rows.reduce((n,f)=>n+30+f.n.length+f.bytes.length,0),central=rows.reduce((n,f)=>n+46+f.n.length,0);
 check(local+central+22<=MAX_ARCHIVE,'ZIP size');
 const out=new Uint8Array(local+central+22),v=new DataView(out.buffer);let p=0;
 const u16=(i:number,n:number)=>v.setUint16(i,n,true),u32=(i:number,n:number)=>v.setUint32(i,n,true);
 for(const f of rows){f.offset=p;u32(p,0x04034b50);u16(p+4,20);u16(p+12,33);u32(p+14,f.crc);u32(p+18,f.bytes.length);u32(p+22,f.bytes.length);u16(p+26,f.n.length);out.set(f.n,p+30);out.set(f.bytes,p+30+f.n.length);p+=30+f.n.length+f.bytes.length;}
 for(const f of rows){u32(p,0x02014b50);u16(p+4,20);u16(p+6,20);u16(p+14,33);u32(p+16,f.crc);u32(p+20,f.bytes.length);u32(p+24,f.bytes.length);u16(p+28,f.n.length);u32(p+42,f.offset);out.set(f.n,p+46);p+=46+f.n.length;}
 u32(p,0x06054b50);u16(p+8,rows.length);u16(p+10,rows.length);u32(p+12,central);u32(p+16,local);return out;
}
export function unpack(bytes:Uint8Array):Map<string,Uint8Array>{
 check(bytes instanceof Uint8Array&&bytes.length>=22&&bytes.length<=MAX_ARCHIVE,'ZIP size');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=(p:number)=>v.getUint16(p,true),u32=(p:number)=>v.getUint32(p,true),end=bytes.length-22;
 check(u32(end)===0x06054b50&&u16(end+4)===0&&u16(end+6)===0&&u16(end+20)===0,'ZIP footer');
 const n=u16(end+10),cd=u32(end+16);
 check(n>0&&n<=MAX_ENTRIES&&u16(end+8)===n&&cd<=end&&cd+u32(end+12)===end,'ZIP directory bounds');
 let p=cd,local=0;const files=new Map<string,Uint8Array>();
 for(let i=0;i<n;i++){
  check(p+46<=end&&u32(p)===0x02014b50,'ZIP central header');
  const size=u32(p+24),len=u16(p+28),crc=u32(p+16);
  check(u16(p+4)===20&&u16(p+6)===20&&u16(p+8)===0&&u16(p+10)===0&&u32(p+20)===size&&len>0&&len<=80&&u16(p+30)===0&&u16(p+32)===0&&u16(p+34)===0&&u16(p+36)===0&&u32(p+38)===0&&u32(p+42)===local&&p+46+len<=end,'ZIP unsupported profile');
  const name=dec.decode(bytes.subarray(p+46,p+46+len));
  check(pathOK(name)&&!files.has(name)&&size>0&&size<=limit(name),'ZIP path/duplicate/size');
  check(local+30+len+size<=cd&&u32(local)===0x04034b50,'ZIP local bounds');
  check(u16(local+4)===20&&u16(local+6)===0&&u16(local+8)===0&&u32(local+14)===crc&&u32(local+18)===size&&u32(local+22)===size&&u16(local+26)===len&&u16(local+28)===0&&dec.decode(bytes.subarray(local+30,local+30+len))===name,'ZIP header mismatch');
  const data=bytes.subarray(local+30+len,local+30+len+size);
  check(crc32(data)===crc,'ZIP CRC mismatch');files.set(name,data);local+=30+len+size;p+=46+len;
 }
 check(p===end&&local===cd,'ZIP gap or trailing bytes');return files;
}
