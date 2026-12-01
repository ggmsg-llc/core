#!/usr/bin/env node
// Fails when a dependency's license is not allowed by tools/licenses/policy.json (VX-42).
// Usage: pnpm licenses:check   (docs/licenses.md)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkLicenses,
  flattenPnpmLicenses,
  licenseQueries,
  workspaceDependencies,
} from './licenses.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const policy = JSON.parse(readFileSync(join(here, 'policy.json'), 'utf8'));

function pnpm(args) {
  // Under `pnpm run`, npm_execpath is pnpm itself (a binary, or a .js/.cjs entry run by node).
  // No shell either way.
  const execPath = process.env.npm_execpath;
  const [command, prefix] = !execPath
    ? ['pnpm', []]
    : /\.[cm]?js$/.test(execPath)
      ? [process.execPath, [execPath]]
      : [execPath, []];
  try {
    const out = execFileSync(command, [...prefix, ...args], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return flattenPnpmLicenses(JSON.parse(out || '{}'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.error(
        'cannot start pnpm: run the check as `pnpm licenses:check`',
      );
      process.exit(1);
    }
    throw error;
  }
}

/** Workspace packages (the globs in pnpm-workspace.yaml: apps/*, packages/*). */
function readWorkspace() {
  const manifests = [];
  for (const dir of ['apps', 'packages']) {
    const base = join(root, dir);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      const file = join(base, name, 'package.json');
      if (existsSync(file)) {
        manifests.push(JSON.parse(readFileSync(file, 'utf8')));
      }
    }
  }
  const names = new Set(manifests.map((m) => m.name));
  return manifests.map((m) => ({
    name: m.name,
    license: m.license,
    dependencies: workspaceDependencies(m, names),
  }));
}

const workspace = readWorkspace();
const queries = licenseQueries(workspace);
const apache = Object.fromEntries(
  Object.entries(queries.apache).map(([name, args]) => [name, pnpm(args)]),
);

const { violations, unusedExceptions } = checkLicenses(
  { all: pnpm(queries.all), prod: pnpm(queries.prod), apache, workspace },
  policy,
);

for (const e of unusedExceptions) {
  console.warn(
    `warning: exception ${e} matches no installed package; remove it from tools/licenses/policy.json`,
  );
}
if (violations.length) {
  console.error(`License check failed (${violations.length}):`);
  for (const v of violations) {
    console.error(`  [${v.scope}] ${v.package}@${v.version}: ${v.reason}`);
    if (v.version !== 'workspace')
      console.error(`      where from: pnpm why ${v.package}`);
  }
  console.error(
    'Policy and exceptions: tools/licenses/policy.json, docs/licenses.md',
  );
  process.exit(1);
}
console.log(
  `licenses: ok (${Object.keys(apache).length} Apache-2.0 workspace package(s) checked, ${policy.exceptions.length} exception(s))`,
);
