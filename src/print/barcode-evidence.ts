// Evidence from two actual thermal-resolution renders is mandatory. The
// preview's different sampling grid is a corroboration and conflict veto,
// not a third required successful decode. Missing observations are not matches.
export function checkPreviewEvidence(e:{decoded:readonly string[];text:readonly string[];errors:readonly string[]},code:string,verifiedDpis:ReadonlySet<number>,side:string){
 if(!verifiedDpis.has(203)||!verifiedDpis.has(300))throw Error(side+': pemeriksaan DPI belum lengkap');
 if(e.errors.length)throw Error(side+': pemeriksaan pratinjau gagal');
 if(e.decoded.some(v=>v.trim().toUpperCase()!==code))throw Error(side+': barcode pratinjau bertentangan');
 if(e.text.some(v=>v!==code))throw Error(side+': teks identitas berbeda');
}
