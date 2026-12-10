import { assessUsage, validatePlan } from '../operations/config.mjs';
import { digest, int, keys, need, text, uuid } from '../operations/core.mjs';
import { beginOwnerEnrollment, revokeCredential } from '../operations/owner.mjs';
import { prepareDisposableRestore, transientTables, verifyRestoredState } from '../operations/recovery.mjs';
import { isCurrentVerifiedSubject } from './ceremony.mjs';

const issuer = 'https://accounts.google.com';
const tables = ['accounts', 'memberships', 'membership_ops', 'admin_roles', 'staging_audience', 'staging_policy', ...transientTables];
const snapshotColumns = {
  accounts: 'id,issuer,subject,email,disabled,created_at',
  memberships: 'account_id,status,paid_through,revision',
  membership_ops: 'operation_id,preview_id,actor,target,action,term,payment_reference,reason,previous_revision,new_revision,previous_status,new_status,previous_expiry,new_expiry,committed_at',
};

async function readJson(r) {
  need(r.ok && !r.redirected && r.headers.get('content-type')?.includes('application/json'), 'd1_response');
  const reader = r.body?.getReader();
  need(reader, 'd1_response');
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1024 * 1024) {
        await reader.cancel();
        throw Error('d1_response');
      }
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } finally {
    reader.releaseLock();
  }
}

// REST parameters are strings. Only our fixed statements and the validated
// restore planner reach this function. A null becomes SQL NULL in a fixed
// placeholder position; strings, including the word NULL, always stay bound.
function parameterized(sql, args) {
  const params = [];
  let position = 0;
  const statement = sql.replace(/\?/g, () => {
    const value = args[position++];
    if (value === null) return 'NULL';
    need(typeof value === 'string' || Number.isSafeInteger(value), 'd1_parameter');
    params.push(String(value));
    return '?';
  });
  need(position === args.length, 'd1_parameter_count');
  return { sql: statement, params };
}

function checkOwner(identity, plan, subject) {
  keys(identity, ['issuer', 'subject', 'origin'], 'owner_subject_shape');
  need(identity.issuer === issuer && identity.origin === plan.origin && text(subject, 1, 255) && identity.subject === subject,
    'owner_subject_mismatch');
}

// This library has no CLI, default targets or token discovery. invoke only
// from a trusted, separately authorized operator process, never the Worker.
// Approval and readControl evidence are independently reviewed inputs.
export function createFreeStageOperator(planInput, { token, readControl, transport = fetch, clock = Date.now }) {
  const plan = structuredClone(planInput);
  const origin = validatePlan(plan);
  need(plan.budget.plan === 'free' && text(token, 20, 2048) && typeof readControl === 'function', 'operator_configuration');
  const planSha256 = digest(plan);
  let inUse = false;

  async function action(kind, review, operation) {
    need(!inUse, 'operator_busy');
    inUse = true;
    try {
      const a = structuredClone(review);
      const isRestore = kind === 'restore-disposable';
      const target = isRestore ? { id: plan.restoreDatabaseId, name: plan.restoreDatabase } : { id: plan.databaseId, name: plan.database };
      const base = `https://api.cloudflare.com/client/v4/accounts/${plan.accountId}/d1/database/${target.id}`;
      keys(a, ['action', 'targetId', 'planSha256', 'ownerSubject', 'reviewRef', 'issuedAt', 'expiresAt'], 'operator_review');
      need(a.action === kind && a.targetId === target.id && a.planSha256 === planSha256 &&
        text(a.ownerSubject, 1, 255) && text(a.reviewRef, 8, 120) && a.reviewRef !== plan.approvalRef, 'operator_review');

      function checkTime() {
        const now = clock();
        need(Number.isSafeInteger(now) && int(a.issuedAt, 0, now) &&
          int(a.expiresAt, now + 1, a.issuedAt + 15 * 60 * 1000), 'operator_review_expired');
        return now;
      }

      async function checkControl() {
        checkTime();
        const observed = await readControl({ action: kind, targetId: target.id, reviewRef: a.reviewRef });
        const now = checkTime();
        need(observed?.accountId === plan.accountId && observed.targetId === target.id &&
          observed.targetName === target.name && observed.origin === plan.origin &&
          observed.schemaVerified === true && observed.isolated === true && observed.replicationDisabled === true && observed.plan === 'free' &&
          int(observed.observedAt, Math.max(0, now - 15 * 60 * 1000), now), 'operator_control_unverified');
        if (kind === 'initialize-owner' || isRestore) need(observed.detached === true, 'operator_target_attached');
        if (isRestore) need(observed.sourceQuiesced === true, 'operator_source_live');
        if (kind !== 'pause-owner' && kind !== 'revoke-owner') {
          need(assessUsage(plan, observed.usage, now).decision === 'within-reviewed-observation', 'operator_budget_stop');
        }
      }

      async function api(suffix, body) {
        checkTime();
        try {
          const r = await transport(base + suffix, {
            method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
            headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
            ...(body && { body: JSON.stringify(body) }),
          });
          const payload = await readJson(r);
          need(payload.success === true && Array.isArray(payload.errors) && payload.errors.length === 0, 'd1_response');
          return payload.result;
        } catch {
          // A failed write response may follow a completed mutation. Reconcile
          // privately before a new attempt. Never print provider/body details.
          throw Error('d1_result_unknown_reconcile');
        }
      }

      await checkControl();
      const info = await api('');
      need(info?.uuid === target.id && info.name === target.name && info.version === 'production' &&
        info.read_replication?.mode !== 'auto', 'd1_target_mismatch');
      async function rows(sql, args = []) {
        const result = await api('/query', parameterized(sql, args));
        need(Array.isArray(result) && result.length === 1 && result[0]?.success === true &&
          Array.isArray(result[0].results) && result[0].meta?.served_by_primary !== false, 'd1_query_unverified');
        return result[0].results;
      }

      async function write(sql, args, expected) {
        await checkControl();
        const result = await rows(sql, args);
        need(result.length === 1 && result[0].confirmed === expected, 'd1_write_not_reconciled');
      }

      return await operation({ rows, write, ownerSubject: a.ownerSubject, reviewRef: a.reviewRef });
    } finally {
      inUse = false;
    }
  }

  const ownerPredicate = 'a.id=? AND a.issuer=? AND a.subject=? AND a.disabled=0 AND q.enabled=1 AND p.id=1 AND p.origin=? AND p.rp_id=? AND (SELECT count(*) FROM staging_audience WHERE enabled=1)=1';
  const scope = (id, sub) => [id, issuer, sub, plan.origin, origin.hostname];
  const policyArgs = [plan.origin, origin.hostname];

  async function counts(rows) {
    const [result] = await rows(`SELECT ${tables.map(t => `(SELECT count(*) FROM ${t}) AS ${t}`).join(',')}`);
    need(result && tables.every(t => int(result[t], 0, Number.MAX_SAFE_INTEGER)), 'd1_counts');
    return result;
  }

  async function readOwner(rows, id, sub) {
    const result = await rows(`SELECT a.id FROM accounts a JOIN staging_audience q ON q.subject=a.subject JOIN staging_policy p WHERE ${ownerPredicate}`, scope(id, sub));
    need(result.length === 1 && result[0].id === id, 'owner_account_mismatch');
  }

  return {
    planSha256,

    initializeOwner(review, identity) {
      return action('initialize-owner', review, async ({ rows, write, ownerSubject }) => {
        checkOwner(identity, plan, ownerSubject);
        need(isCurrentVerifiedSubject(identity, clock()), 'owner_subject_not_verified');
        const observed = await counts(rows);
        need(tables.every(t => ['staging_policy', 'staging_audience'].includes(t) || observed[t] === 0), 'd1_stage_not_empty');
        if (observed.staging_policy === 0) {
          need(observed.staging_audience === 0, 'd1_stage_audience_exists');
          const empty = tables.map(t => `NOT EXISTS(SELECT 1 FROM ${t})`).join(' AND ');
          await write(`INSERT INTO staging_policy(id,origin,rp_id) SELECT 1,?,? WHERE ${empty} RETURNING id AS confirmed`, policyArgs, 1);
        } else {
          const existing = await rows('SELECT id FROM staging_policy WHERE id=1 AND origin=? AND rp_id=?', policyArgs);
          need(existing.length === 1 && observed.staging_policy === 1, 'd1_stage_policy_mismatch');
        }
        if (observed.staging_audience === 0) {
          await write('INSERT INTO staging_audience(subject,enabled) SELECT ?,1 WHERE NOT EXISTS(SELECT 1 FROM staging_audience) AND NOT EXISTS(SELECT 1 FROM accounts) AND EXISTS(SELECT 1 FROM staging_policy WHERE id=1 AND origin=? AND rp_id=?) RETURNING subject AS confirmed', [ownerSubject, ...policyArgs], ownerSubject);
        } else {
          const existing = await rows('SELECT subject FROM staging_audience WHERE subject=? AND enabled=1', [ownerSubject]);
          need(existing.length === 1 && observed.staging_audience === 1, 'd1_stage_audience_mismatch');
        }
        return { initialized: true };
      });
    },

    grantOwner(review, accountId) {
      need(uuid(accountId), 'owner_account_invalid');
      return action('grant-owner', review, async ({ write, ownerSubject }) => {
        await write(`INSERT INTO admin_roles(account_id,active) SELECT a.id,1 FROM accounts a JOIN staging_audience q ON q.subject=a.subject JOIN staging_policy p WHERE ${ownerPredicate} AND NOT EXISTS(SELECT 1 FROM admin_roles WHERE active=1 AND account_id<>a.id) ON CONFLICT(account_id) DO UPDATE SET active=1 WHERE admin_roles.active=0 RETURNING account_id AS confirmed`, scope(accountId, ownerSubject), accountId);
        return { ownerGranted: true };
      });
    },

    enrollOwner(review, accountId, readRetiredLedger, captureRegistration) {
      need(uuid(accountId) && typeof readRetiredLedger === 'function' && typeof captureRegistration === 'function', 'owner_enrollment_inputs');
      return action('enroll-owner', review, async ({ rows, write, ownerSubject, reviewRef }) => {
        async function readAuthority() {
          await readOwner(rows, accountId, ownerSubject);
          const role = await rows('SELECT account_id FROM admin_roles WHERE active=1');
          need(role.length === 1 && role[0].account_id === accountId, 'owner_role_mismatch');
          const known = await rows('SELECT id, active FROM staging_credentials WHERE account_id=? ORDER BY id LIMIT 1001', [accountId]);
          const ledger = await readRetiredLedger();
          need(Array.isArray(ledger) && known.every(c => c.active === 1 || ledger.includes(c.id)), 'owner_ledger_unreconciled');
          const retired = [...ledger].sort();
          return { origin: plan.origin, accountId, subject: ownerSubject, roleActive: true, audienceEnabled: true,
            accountEnabled: true, ownerReviewRef: reviewRef, revision: digest({ known, retired }),
            knownCredentialIds: known.map(c => c.id), retiredCredentialIds: retired };
        }
        const lease = Math.floor((clock() + 120000) / 1000);
        const ceremony = await beginOwnerEnrollment(readAuthority, { clock });
        const result = await ceremony.finish(await captureRegistration({ origin: plan.origin, options: ceremony.options }));
        await write(`${result.sql} AND unixepoch()<CAST(? AS INTEGER) AND a.issuer='https://accounts.google.com' AND (SELECT count(*) FROM staging_audience WHERE enabled=1)=1 AND (SELECT count(*) FROM admin_roles WHERE active=1)=1 RETURNING id AS confirmed`, [...result.params, lease], result.credentialId);
        return { enrolled: true, credentialId: result.credentialId };
      });
    },

    revokeOwner(review, accountId, credentialId, backupId) {
      const revocation = revokeCredential(accountId, credentialId);
      need(typeof backupId === 'string' && /^[A-Za-z0-9_-]{16,512}$/.test(backupId) && backupId !== credentialId, 'owner_backup_required');
      return action('revoke-owner', review, async ({ write, ownerSubject }) => {
        await write(`${revocation.sql} AND EXISTS(SELECT 1 FROM accounts a JOIN staging_audience q ON q.subject=a.subject JOIN staging_policy p WHERE ${ownerPredicate}) AND EXISTS(SELECT 1 FROM staging_credentials backup WHERE backup.id=? AND backup.account_id=? AND backup.active=1 AND backup.origin=? AND backup.rp_id=?) RETURNING id AS confirmed`, [...revocation.params, ...scope(accountId, ownerSubject), backupId, accountId, ...policyArgs], credentialId);
        return { revoked: true };
      });
    },

    pauseOwner(review) {
      return action('pause-owner', review, async ({ write, ownerSubject }) => {
        await write('UPDATE staging_audience SET enabled=0 WHERE subject=? AND enabled=1 AND EXISTS(SELECT 1 FROM staging_policy WHERE id=1 AND origin=? AND rp_id=?) AND (SELECT count(*) FROM staging_audience WHERE enabled=1)=1 RETURNING subject AS confirmed', [ownerSubject, ...policyArgs], ownerSubject);
        return { audiencePaused: true, staticRouteDetached: false };
      });
    },

    restoreDisposable(review, snapshot, authority, approval) {
      return action('restore-disposable', review, async ({ rows, write, ownerSubject }) => {
        const prepared = prepareDisposableRestore(plan, snapshot, authority, approval);
        need(prepared.statements.length <= 64 && authority.audience.filter(a => a.enabled).length === 1 &&
          authority.audience.some(a => a.enabled === 1 && a.subject === ownerSubject), 'restore_owner_scope');
        const observed = await counts(rows);
        need(tables.every(t => observed[t] === 0), 'd1_disposable_not_empty');
        for (const { sql, params } of prepared.statements) {
          await write(`${sql} RETURNING 1 AS confirmed`, params, 1);
        }
        const restored = {};
        for (const [table, columns] of Object.entries(snapshotColumns)) restored[table] = await rows(`SELECT ${columns} FROM ${table}`);
        return verifyRestoredState(plan, prepared, snapshot, authority, {
          snapshot: restored,
          audience: await rows('SELECT subject,enabled FROM staging_audience'),
          roles: await rows('SELECT account_id,active FROM admin_roles'),
          policy: await rows('SELECT id,origin,rp_id FROM staging_policy'),
          counts: await counts(rows),
        });
      });
    },
  };
}
