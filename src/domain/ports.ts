// R1 contracts only. No Firebase, browser persistence, archive or network implementation.
import type {Batch,Envelope,Result,Document,Output} from './reference';
export type LocalBlob={sha256:string;bytes:Uint8Array};
export type Snapshot={workspaceId:string;revision:number;batches:Batch[]};
export type CommitReceipt={workspaceId:string;revision:number;durability:'browser-transaction'};
export interface LocalRepository {
 read(workspaceId:string):Promise<Snapshot>;
 // Must validate expected revision, all references, actual hashes, and transaction completion.
 // Failure leaves prior state and blobs unchanged. No network I/O.
 commit(workspaceId:string,expectedRevision:number,next:Snapshot,puts:readonly LocalBlob[]):Promise<CommitReceipt>;
}
export interface WorkspaceFilePort {
 // R2 must validate archive fully, with bounded parsing, before any local commit.
 inspect(bytes:Uint8Array):Promise<{snapshot:Snapshot;blobs:LocalBlob[];warnings:string[]}>;
 save(snapshot:Snapshot,blobs:readonly LocalBlob[]):Promise<{revision:number;durability:'file-checkpoint'|'download-offered'}>;
}
export interface DocumentPort { inspect(source:LocalBlob):Promise<Document> }
export interface PrintPort {
 // Output proof must be produced by validating actual artifact bytes, not supplied by UI.
 generate(snapshot:Batch,jobId:string):Promise<{blob:LocalBlob;outputs:Output[]}>;
}
export interface DomainPort { apply(snapshot:Batch,envelope:Envelope):Result }
// Separate commercial boundary: no shipping IDs, filenames, workspaces, logs, arbitrary metadata.
export type Account={uid:string;email:string};
export type Membership={uid:string;paidThroughUtcMs:number;status:'inactive'|'active'|'suspended';verifiedAtUtcMs:number};
export type ManualApproval={uid:string;duration:'30-days'|'12-calendar-months';paymentReference:string;operationId:string;reason:string};
export interface MembershipPort {
 signIn():Promise<Account>; signOut():Promise<void>; refreshOwn():Promise<Membership>;
}
export interface AdminMembershipPort {
 approve(request:ManualApproval):Promise<Membership>;
 setSuspended(uid:string,suspended:boolean,operationId:string,reason:string):Promise<Membership>;
}
