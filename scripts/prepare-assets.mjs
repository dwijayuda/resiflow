import {cp,mkdir,rm} from 'node:fs/promises';
const target=new URL('../public/pdf-assets/',import.meta.url);
await rm(target,{recursive:true,force:true});await mkdir(target,{recursive:true});
for(const dir of ['standard_fonts','cmaps'])await cp(new URL('../node_modules/pdfjs-dist/'+dir+'/',import.meta.url),new URL(dir+'/',target),{recursive:true});
