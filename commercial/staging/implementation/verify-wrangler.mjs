// Synthetic fixtures only. Local migration databases and dry-run package bytes.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { active, inert, plan } from '../operations/fixtures.mjs';
import { inspectWranglerPackaging, migrationPreparation, packagingArguments, reviewFreeConfiguration } from './preparation.mjs';

const parent = resolve(tmpdir());
const temp = await mkdtemp(join(parent, 'r7c-staging-local-'));
assert.equal(dirname(temp), parent);
const configPath = resolve(`.r7c-check-${randomUUID()}.json`);
const bin = resolve('node_modules/wrangler/bin/wrangler.js');
const root = resolve('..');
const p = plan();
const env = {};
for (const name of ['PATH', 'SystemRoot', 'ComSpec', 'TEMP', 'TMP', 'LANG', 'LC_ALL']) {
  if (Object.hasOwn(process.env, name)) env[name] = process.env[name];
}
Object.assign(env, { CI: 'true', WRANGLER_SEND_METRICS: 'false', XDG_CONFIG_HOME: join(temp, 'config'),
  XDG_CACHE_HOME: join(temp, 'cache'), WRANGLER_LOG_PATH: join(temp, 'wrangler.log') });
const run = args => execFileSync(process.execPath, [bin, ...args], { env, encoding: 'utf8', timeout: 90000 });

try {
  for (const target of ['staging', 'disposable']) {
    const { config, migrations } = await migrationPreparation(root, p, target);
    const persist = join(temp, target);
    await writeFile(configPath, JSON.stringify(config));
    const db = ['DB', '--local', '--config', configPath, '--persist-to', persist];
    run(['d1', 'migrations', 'apply', ...db]);
    const result = JSON.parse(run(['d1', 'execute', ...db, '--json', '--command', 'SELECT name FROM d1_migrations ORDER BY id']));
    assert.deepEqual(result[0].results.map(row => row.name), Object.keys(migrations));
    console.log(`R7C_MIGRATIONS ${target} exact three migrations on synthetic local D1`);
  }
  const config = active(p);
  reviewFreeConfiguration(p, config, inert);
  await writeFile(configPath, JSON.stringify(config));
  const out = join(temp, 'packed');
  run(packagingArguments(configPath, out));
  const evidence = await inspectWranglerPackaging(root, out, { plan: p, config, inert, sourceCommit: process.env.EXPECTED_HEAD });
  console.log(`R7C_DRY_RUN ${evidence.sha256} ${evidence.manifest.files.length} local package files`);
  if (process.env.R7C_PACKAGE_EVIDENCE) {
    await writeFile(process.env.R7C_PACKAGE_EVIDENCE, JSON.stringify(evidence) + '\n');
  }
} finally {
  await rm(configPath, { force: true });
  await rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
