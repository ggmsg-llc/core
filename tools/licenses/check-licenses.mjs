#!/usr/bin/env node
// Fails when a dependency's license is not allowed by tools/licenses/policy.json (VX-42).
// Usage: pnpm licenses:check   (docs/licenses.md)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLicenses, flattenPnpmLicenses } from './licenses.mjs';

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
  const out = execFileSync(command, [...prefix, ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out || '{}');
}

const list = (extra = []) =>
  flattenPnpmLicenses(pnpm(['licenses', 'list', '--json', ...extra]));

/** Workspace packages (pnpm-workspace.yaml: apps/*, packages/*) with their production workspace deps. */
function readWorkspace() {
  const packages = [];
  for (const dir of ['apps', 'packages']) {
    const base = join(root, dir);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      const file = join(base, name, 'package.json');
      if (existsSync(file))
        packages.push(JSON.parse(readFileSync(file, 'utf8')));
    }
  }
  const names = new Set(packages.map((p) => p.name));
  return packages.map((p) => ({
    name: p.name,
    license: p.license,
    dependencies: Object.keys({
      ...p.dependencies,
      ...p.peerDependencies,
    }).filter((d) => names.has(d)),
  }));
}

const workspace = readWorkspace();
const apache = {};
for (const w of workspace) {
  if (w.license === 'Apache-2.0')
    apache[w.name] = list(['--prod', '--filter', w.name]);
}

const { violations, unusedExceptions } = checkLicenses(
  { all: list(), prod: list(['--prod']), apache, workspace },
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
