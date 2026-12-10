import {assertInertTemplate} from '../contract.mjs';
import {canonical,need,keys,exactOrigin,uuid,int,text,unique,parentSha,digest} from './core.mjs';
// This validates consistency with an independently approved private resource inventory.
// A caller-supplied plan is NOT proof of permission or actual cloud isolation.
const name=v=>typeof v==='string'&&/^resiflow-r7c-[a-z0-9](?:[a-z0-9-]{0,31}[a-z0-9])?$/.test(v);
const id=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const planFields=['parent','approvalRef','accountId','origin','worker','database','databaseId','restoreDatabase','restoreDatabaseId','rateNamespace','perimeter','inventory','budget'];
export function validatePlan(p){
 keys(p,planFields,'plan_shape');
 need(p.parent===parentSha&&text(p.approvalRef,8,120),'plan_parent_or_review');
 const u=exactOrigin(p.origin);
 need(id(p.accountId)&&name(p.worker)&&name(p.database)&&name(p.restoreDatabase)&&uuid(p.databaseId)&&uuid(p.restoreDatabaseId),'resource_identity');
 unique([p.worker,p.database,p.restoreDatabase],'resource_names_overlap');
 unique([p.databaseId,p.restoreDatabaseId],'database_ids_overlap');
 need(typeof p.rateNamespace==='string'&&/^[1-9][0-9]{0,9}$/.test(p.rateNamespace),'rate_namespace');
 keys(p.inventory,['workers','databaseNames','databaseIds','origins','rateNamespaces','reviewed'],'inventory_shape');
 need(p.inventory.reviewed===true,'inventory_unreviewed');
 for(const field of ['workers','databaseNames','databaseIds','origins','rateNamespaces']){
  const a=p.inventory[field];need(Array.isArray(a)&&a.length<=10000&&a.every(x=>text(x,1,512)),'inventory_values');unique(a,'inventory_duplicate');
 }
 // Inventory is a manually checked list of ALL other existing/reserved resources,
 // not just production. Never derive the allowlist from the candidate itself.
 need(!p.inventory.workers.includes(p.worker)&&!p.inventory.databaseNames.includes(p.database)&&!p.inventory.databaseNames.includes(p.restoreDatabase)&&!p.inventory.databaseIds.includes(p.databaseId)&&!p.inventory.databaseIds.includes(p.restoreDatabaseId)&&!p.inventory.origins.includes(p.origin)&&!p.inventory.rateNamespaces.includes(p.rateNamespace),'resource_collision');
 keys(p.perimeter,['policy','shellApproved','accountEndpointsRestricted','alternateRoutesReviewed','automaticDeployDisabled'],'perimeter_shape');
 need(p.perimeter.policy==='public-nonpersonal-shell-app-allowlist'&&p.perimeter.shellApproved===true&&p.perimeter.accountEndpointsRestricted===true&&p.perimeter.alternateRoutesReviewed===true&&p.perimeter.automaticDeployDisabled===true,'perimeter_not_approved');
 // Full-origin Access is intentionally unsupported by this contract until a
 // separate credentialed precache and perimeter integration is approved.
 keys(p.budget,['plan','maxWorkerRequests','maxD1RowsRead','maxD1RowsWritten','maxD1StorageBytes','cpuMs','maxExtraSpendCents','workerSpendLimitCents','workerSpendLimitConfirmed','stopOperatorReady'],'budget_shape');
 const b=p.budget;need(['free','paid'].includes(b.plan)&&b.stopOperatorReady===true,'budget_plan');
 need(int(b.maxWorkerRequests,1,100000)&&int(b.maxD1RowsRead,1,5000000)&&int(b.maxD1RowsWritten,1,100000)&&int(b.maxD1StorageBytes,1,5000000000),'budget_daily_bounds');
 if(b.plan==='free')need(b.cpuMs===10&&b.maxExtraSpendCents===0&&b.workerSpendLimitCents===0&&b.workerSpendLimitConfirmed===false,'free_budget');
 else need(int(b.cpuMs,1,1000)&&int(b.maxExtraSpendCents,1,100000)&&int(b.workerSpendLimitCents,1,b.maxExtraSpendCents)&&b.workerSpendLimitConfirmed===true,'paid_budget_unconfirmed');
 return u;
}
export function validateActiveConfig(config,plan,inert){
 const u=validatePlan(plan);assertInertTemplate(inert);
 const expected=structuredClone(inert);
 Object.assign(expected,{name:plan.worker,account_id:plan.accountId});
 expected.routes[0].pattern=u.hostname;expected.vars.APP_ORIGIN=plan.origin;
 Object.assign(expected.d1_databases[0],{database_name:plan.database,database_id:plan.databaseId});
 expected.ratelimits[0].namespace_id=plan.rateNamespace;
 if(plan.budget.plan==='paid')expected.limits={cpu_ms:plan.budget.cpuMs,subrequests:50};
 need(canonical(config)===canonical(expected),'active_config_mismatch');
 return {configSha256:digest(config),planSha256:digest(plan),mode:'offline-consistency-only'};
}
// No provider actions here. Use verified aggregate ACCOUNT totals, including
// existing workloads. Daily observed counters, monthly extra charge estimate.
export function assessUsage(plan,observation,now=Date.now()){
 validatePlan(plan);keys(observation,['observedAt','requests','rowsRead','rowsWritten','storageBytes','cpuMaxMs','extraSpendCents','providerBlocked','authOrPrivacyFailure'],'usage_shape');
 const o=observation,b=plan.budget;
 need(int(now,0,Number.MAX_SAFE_INTEGER)&&int(o.observedAt,0,now)&&now-o.observedAt<=15*60000,'usage_stale');
 for(const key of ['requests','rowsRead','rowsWritten','storageBytes','cpuMaxMs','extraSpendCents'])need(int(o[key],0,Number.MAX_SAFE_INTEGER),'usage_invalid');
 need(typeof o.providerBlocked==='boolean'&&typeof o.authOrPrivacyFailure==='boolean','usage_invalid');
 const stop=[];if(o.providerBlocked)stop.push('provider-blocked');if(o.authOrPrivacyFailure)stop.push('security-failure');
 for(const [k,max] of [['requests',b.maxWorkerRequests],['rowsRead',b.maxD1RowsRead],['rowsWritten',b.maxD1RowsWritten],['storageBytes',b.maxD1StorageBytes]])if(o[k]>=Math.ceil(max*.8))stop.push(k);
 if(o.cpuMaxMs>b.cpuMs)stop.push('cpu');
 if(b.plan==='free'?o.extraSpendCents>0:o.extraSpendCents>=Math.ceil(b.maxExtraSpendCents*.8)||o.extraSpendCents>=Math.ceil(b.workerSpendLimitCents*.8))stop.push('spend');
 return {decision:stop.length?'STOP':'within-reviewed-observation',reasons:stop};
}
