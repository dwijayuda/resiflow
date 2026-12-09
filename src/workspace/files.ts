import {assert,digest,MAX_ARCHIVE,type Bundle} from './format';
import type {WorkspaceStore} from './store';
import {encodeBundle} from './format';
export interface SaveHandle{
 name:string;
 getFile():Promise<File>;
 createWritable(options?:{mode:'exclusive'}):Promise<{write(data:Uint8Array):Promise<void>;close():Promise<void>;abort():Promise<void>}>;
}
type Picker=()=>Promise<SaveHandle>;
export function canPick(){return typeof (window as unknown as {showSaveFilePicker?:unknown}).showSaveFilePicker==='function';}
export function pickSave(name:string):Promise<SaveHandle>{
 const picker=(window as unknown as {showSaveFilePicker?: (o:unknown)=>Promise<SaveHandle>}).showSaveFilePicker;
 assert(picker,'File picker unavailable; use Download.');
 return picker.call(window,{suggestedName:name,types:[{description:'ResiFlow workspace',accept:{'application/zip':['.resiflow']}}]});
}
async function fingerprint(file:File){
 assert(file.size<=MAX_ARCHIVE,'Existing file too large to check');
 return digest(new Uint8Array(await file.arrayBuffer()));
}
// Caller must invoke picker before asynchronous processing to preserve user activation.
// Last fingerprint is bound to the particular handle; new handles need explicit overwrite consent.
export async function writeFile(handle:SaveHandle,bytes:Uint8Array,expected:string|null,allowOverwrite:(name:string)=>boolean){
 const previous=await handle.getFile(),before=await fingerprint(previous);
 if(expected!==null)assert(before===expected,'File changed outside ResiFlow. Use Save As.');
 else if(previous.size>0)assert(allowOverwrite(handle.name),'File overwrite cancelled');
 const writer=await handle.createWritable({mode:'exclusive'});
 try{
  assert(await fingerprint(await handle.getFile())===before,'File changed before write');
  await writer.write(bytes);await writer.close();
 }catch(e){try{await writer.abort();}catch{}throw e;}
 const hash=await digest(bytes);assert(await fingerprint(await handle.getFile())===hash,'File verification failed after close');
 return hash;
}
export async function saveDirect(store:WorkspaceStore,id:string,handle:SaveHandle,expected:string|null,allowOverwrite:(name:string)=>boolean){
 const {bundle}=await store.inspect(id),revision=bundle.workspace.snapshot.revision,bytes=await encodeBundle(bundle);
 const hash=await writeFile(handle,bytes,expected,allowOverwrite);
 // If concurrent change occurred, file contains the earlier revision; never mark current as saved.
 await store.checkpoint(id,revision,hash);return {revision,hash,durability:'file-checkpoint' as const};
}
export function filename(name:string){return (name.replace(/[^a-zA-Z0-9 _-]/g,'_').trim().slice(0,100)||'workspace')+'.resiflow';}
export async function offerDownload(bundle:Bundle){
 const bytes=await encodeBundle(bundle),url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/zip'})),a=document.createElement('a');a.href=url;a.download=filename(bundle.workspace.name);document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 return {revision:bundle.workspace.snapshot.revision,durability:'download-offered' as const};
}
