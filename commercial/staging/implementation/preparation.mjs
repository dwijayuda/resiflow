import { randomBytes } from 'node:crypto';
import { readFile, readdir, lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { validateActiveConfig, validatePlan } from '../operations/config.mjs';
import { hash, digest, keys, need, sha, text } from '../operations/core.mjs';
import { inventoryCommercial } from '../operations/provenance.mjs';

const migrationDigests = Object.freeze({
  '0001_commercial.sql': 'd365575c5dfc530e158851b84a9618c3b84a8518f29edecc53b007909126fce7',
  '0002_oidc.sql': '8155e8805757c1cddb7a55f53e1c675bd330d3c02c2dfad05221687e2ed3b817',
  '0003_staging_security.sql': 'fbd5f2fe9ffa1d9def80aaf1fbfc118fbca5b94f01a890a12b12a4136853b74d',
});
const wranglerVersion = '4.172.1';
const commercialVersion = '82b1d63a804aee39100f7847f90365ed67afc79398df388b1c24da027626230a';
const secretNames = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'CSRF_KEY', 'PKCE_KEY', 'AUTH_GENERATION'];

function free(plan) {
  validatePlan(plan);
  need(plan.budget.plan === 'free', 'owner_free_only');
}

export function reviewFreeConfiguration(plan, config, inert) {
  free(plan);
  return validateActiveConfig(config, plan, inert);
}

export async function migrationPreparation(root, plan, target) {
  free(plan);
  need(target === 'staging' || target === 'disposable', 'migration_target');
  const commercial = join(root, 'commercial');
  const dir = join(commercial, 'migrations');
  const files = (await readdir(dir)).sort();
  need(files.length === Object.keys(migrationDigests).length && files.every(f => Object.hasOwn(migrationDigests, f)), 'migration_inventory');
  for (const name of files) {
    const file = join(dir, name);
    need((await lstat(file)).isFile() && hash(await readFile(file)) === migrationDigests[name], 'migration_bytes');
  }
  await requirePinnedWrangler(commercial);
  const database = target === 'staging' ? { name: plan.database, id: plan.databaseId } : { name: plan.restoreDatabase, id: plan.restoreDatabaseId };
  // Put this configuration in a private copy of commercial/ if later
  // authorized. It has no Worker entry, route, assets, or extra D1 binding.
  return {
    config: {
      name: plan.worker, account_id: plan.accountId, compatibility_date: '2026-12-07',
      send_metrics: false, workers_dev: false, preview_urls: false,
      d1_databases: [{ binding: 'DB', database_name: database.name, database_id: database.id, migrations_dir: 'migrations', remote: false }],
    },
    target,
    migrations: { ...migrationDigests },
  };
}

function validateGoogle(clientId, clientSecret) {
  need(typeof clientId === 'string' && /^[A-Za-z0-9._-]{1,255}\.apps\.googleusercontent\.com$/.test(clientId) &&
    text(clientSecret, 16, 1024) && !/\s/.test(clientSecret), 'private_google_client_invalid');
}

// Invoke once in the separate, private secret-provisioning operation. Return
// values stay with the owner; this function has no file, log or network side effects.
export function newStageBindings(clientId, clientSecret) {
  validateGoogle(clientId, clientSecret);
  const bindings = {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    CSRF_KEY: randomBytes(32).toString('hex'),
    PKCE_KEY: randomBytes(32).toString('hex'),
    AUTH_GENERATION: randomBytes(32).toString('base64url'),
  };
  validateStageBindings(bindings);
  return bindings;
}

export function validateStageBindings(bindings) {
  keys(bindings, secretNames, 'private_stage_bindings_shape');
  validateGoogle(bindings.GOOGLE_CLIENT_ID, bindings.GOOGLE_CLIENT_SECRET);
  for (const value of [bindings.CSRF_KEY, bindings.PKCE_KEY]) {
    need(typeof value === 'string' && /^[0-9a-f]{64}$/.test(value), 'private_stage_key_invalid');
  }
  need(bindings.CSRF_KEY !== bindings.PKCE_KEY && typeof bindings.AUTH_GENERATION === 'string' &&
    /^[A-Za-z0-9_-]{16,128}$/.test(bindings.AUTH_GENERATION) &&
    ![bindings.CSRF_KEY, bindings.PKCE_KEY, bindings.GOOGLE_CLIENT_SECRET].includes(bindings.AUTH_GENERATION), 'private_stage_generation_invalid');
}

async function requirePinnedWrangler(commercial) {
  const metadata = JSON.parse(await readFile(join(commercial, 'node_modules/wrangler/package.json'), 'utf8'));
  need(metadata.name === 'wrangler' && metadata.version === wranglerVersion, 'wrangler_pin');
}

export function packagingArguments(configPath, outDir) {
  need(isAbsolute(configPath) && isAbsolute(outDir), 'wrangler_packaging_paths');
  return ['versions', 'upload', '--dry-run', '--config', configPath, '--outdir', outDir];
}

export async function inspectWranglerPackaging(root, outDir, { plan, config, inert, sourceCommit }) {
  const review = reviewFreeConfiguration(plan, config, inert);
  need(typeof sourceCommit === 'string' && /^[0-9a-f]{40}$/.test(sourceCommit), 'wrangler_packaging_source');
  await requirePinnedWrangler(join(root, 'commercial'));
  const commercial = await inventoryCommercial(root);
  need(commercial.offlineVersion === commercialVersion, 'wrangler_packaging_assets');
  const files = [];
  async function visit(path = '') {
    const directory = join(outDir, path);
    need((await lstat(directory)).isDirectory(), 'wrangler_packaging_directory');
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      need(/^[A-Za-z0-9_.-]+$/.test(entry.name) && !entry.name.startsWith('.'), 'wrangler_packaging_path');
      const name = path ? `${path}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await visit(name);
      else {
        need(entry.isFile(), 'wrangler_packaging_nonregular');
        // Wrangler writes a timestamped operator README, outside Worker bytes.
        if (name === 'README.md') continue;
        need(files.length < 30 && (await lstat(join(outDir, name))).size <= 32 * 1024 * 1024, 'wrangler_packaging_size');
        const bytes = await readFile(join(outDir, name));
        if (/\.m?js$/.test(name)) {
          const source = bytes.toString('utf8');
          need(!['synthetic-fixture-only', 'synthetic-secret-only', '/__r7_test/', '/__r7_provider/', 'owner-capture', '_r7c/owner'].some(marker => source.includes(marker)), 'wrangler_packaging_fixture');
        }
        files.push({ path: name, bytes: bytes.length, sha256: hash(bytes) });
      }
    }
  }
  await visit();
  need(files.some(f => f.bytes > 0 && f.path === 'security.js'), 'wrangler_packaging_modules');
  const manifest = { kind: 'wrangler-dry-run-local-output', sourceCommit, wranglerVersion, configSha256: review.configSha256,
    assetDigest: commercial.offlineVersion, files: files.sort((a, b) => a.path < b.path ? -1 : 1) };
  need(sha(manifest.configSha256), 'wrangler_packaging_config');
  return { manifest, sha256: digest(manifest) };
}
