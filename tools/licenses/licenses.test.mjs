import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  checkLicenses,
  flattenPnpmLicenses,
  isAllowed,
  licenseQueries,
  parseSpdx,
  workspaceDependencies,
} from './licenses.mjs';

const policy = JSON.parse(
  readFileSync(new URL('./policy.json', import.meta.url), 'utf8'),
);
const pkg = (name, license, version = '1.0.0') => ({ name, version, license });
const run = (input, p = policy) =>
  checkLicenses({ all: [], prod: [], apache: {}, workspace: [], ...input }, p);

test('parses SPDX expressions, and rejects what is not one', () => {
  assert.deepEqual(parseSpdx('MIT'), { id: 'MIT' });
  assert.deepEqual(parseSpdx('(MIT OR Apache-2.0)'), {
    or: [{ id: 'MIT' }, { id: 'Apache-2.0' }],
  });
  assert.deepEqual(parseSpdx('MIT AND (ISC OR GPL-3.0-only)'), {
    and: [{ id: 'MIT' }, { or: [{ id: 'ISC' }, { id: 'GPL-3.0-only' }] }],
  });
  assert.deepEqual(parseSpdx('GPL-2.0-only WITH Classpath-exception-2.0'), {
    id: 'GPL-2.0-only WITH Classpath-exception-2.0',
  });
  for (const bad of [
    'Unknown',
    'SEE LICENSE IN LICENSE.md',
    '',
    undefined,
    '(MIT',
    'MIT OR',
    'MIT ISC',
  ]) {
    // "Unknown" parses as an id; it is simply never on an allowlist.
    if (bad === 'Unknown') continue;
    assert.equal(parseSpdx(bad), null, String(bad));
  }
});

test('OR needs one allowed branch, AND needs all', () => {
  const allow = ['MIT', 'ISC'];
  assert.equal(isAllowed('(MIT OR GPL-3.0-only)', allow), true);
  assert.equal(isAllowed('MIT AND GPL-3.0-only', allow), false);
  assert.equal(isAllowed('MIT AND ISC', allow), true);
  assert.equal(isAllowed('Unknown', allow), false);
  assert.equal(
    isAllowed('GPL-2.0-only WITH Classpath-exception-2.0', ['GPL-2.0-only']),
    false,
  );
});

test('flattens pnpm licenses output to name@version', () => {
  const flat = flattenPnpmLicenses({
    MIT: [{ name: 'a', versions: ['1.0.0', '2.0.0'], license: 'MIT' }],
    Unknown: [{ name: 'b', versions: ['0.1.0'] }],
  });
  assert.deepEqual(flat, [
    { name: 'a', version: '1.0.0', license: 'MIT' },
    { name: 'a', version: '2.0.0', license: 'MIT' },
    { name: 'b', version: '0.1.0', license: 'Unknown' },
  ]);
});

test('production dependencies: permissive passes, copyleft and source-available fail', () => {
  const ok = [
    pkg('a', 'MIT'),
    pkg('b', '(MIT OR CC0-1.0)'),
    pkg('c', 'BlueOak-1.0.0'),
  ];
  assert.deepEqual(run({ prod: ok, all: ok }).violations, []);
  for (const license of [
    'GPL-3.0-only',
    'AGPL-3.0-only',
    'MPL-2.0',
    'BUSL-1.1',
    'SSPL-1.0',
    'Elastic-2.0',
    'UNLICENSED',
  ]) {
    const bad = [pkg('x', license)];
    const { violations } = run({ prod: bad, all: bad });
    assert.equal(violations.length, 1, license);
    assert.equal(violations[0].scope, 'prod');
  }
});

test('development-only dependencies may use the dev additions, not more', () => {
  const dev = [
    pkg('lightningcss', 'MPL-2.0'),
    pkg('caniuse-lite', 'CC-BY-4.0'),
  ];
  assert.deepEqual(run({ all: dev }).violations, []);
  const { violations } = run({ all: [pkg('x', 'GPL-3.0-only')] });
  assert.equal(violations[0].scope, 'dev');
  // The same MPL package in production fails.
  assert.equal(run({ all: dev, prod: [dev[0]] }).violations.length, 1);
});

test('an unknown license fails with a hint; an exception pinned to name@version fixes it', () => {
  const union = [pkg('union', 'Unknown', '0.5.0')];
  assert.deepEqual(run({ all: union }).violations, []); // policy.json has union@0.5.0
  const noException = { ...policy, exceptions: [] };
  const { violations } = run({ all: union }, noException);
  assert.match(violations[0].reason, /unknown license "Unknown"/);

  // A new version is not covered: the license must be checked again.
  const next = run({ all: [pkg('union', 'Unknown', '0.6.0')] });
  assert.equal(next.violations.length, 1);
  assert.deepEqual(next.unusedExceptions, ['union@0.5.0']);
});

test('Apache-2.0 workspace packages: permissive tree only, no AGPL workspace code', () => {
  const workspace = [
    {
      name: '@v/contracts',
      license: 'Apache-2.0',
      dependencies: ['@v/shared'],
    },
    { name: '@v/shared', license: 'MIT', dependencies: ['@v/core'] },
    { name: '@v/core', dependencies: [] }, // no license field: root AGPL
  ];
  const { violations } = run({
    workspace,
    apache: { '@v/contracts': [pkg('zod', 'MIT')] },
  });
  assert.equal(violations.length, 1);
  assert.equal(violations[0].package, '@v/core');
  assert.match(violations[0].reason, /AGPL-3.0-only, the root license/);

  const thirdParty = run({
    workspace: [
      { name: '@v/contracts', license: 'Apache-2.0', dependencies: [] },
    ],
    apache: { '@v/contracts': [pkg('lib', 'LGPL-3.0-only')] },
  });
  assert.equal(thirdParty.violations[0].scope, 'apache:@v/contracts');
});

test('queries every workspace importer, and Apache packages with their workspace dependencies', () => {
  const q = licenseQueries([
    { name: '@v/contracts', license: 'Apache-2.0', dependencies: [] },
    { name: '@v/server', dependencies: [] },
  ]);
  assert.deepEqual(q.all, ['licenses', 'list', '--json', '-r']);
  assert.deepEqual(q.prod, ['licenses', 'list', '--json', '--prod', '-r']);
  assert.deepEqual(q.apache, {
    '@v/contracts': [
      'licenses',
      'list',
      '--json',
      '--prod',
      '--filter',
      '@v/contracts...',
    ],
  });
});

test('workspace dependencies include peer and optional ones, not dev ones', () => {
  const names = new Set(['@v/a', '@v/b', '@v/c', '@v/d']);
  assert.deepEqual(
    workspaceDependencies(
      {
        dependencies: { '@v/a': 'workspace:*', zod: '^4' },
        peerDependencies: { '@v/b': '*' },
        optionalDependencies: { '@v/c': 'workspace:*' },
        devDependencies: { '@v/d': 'workspace:*' },
      },
      names,
    ),
    ['@v/a', '@v/b', '@v/c'],
  );
});

test('SPDX ids match case-insensitively', () => {
  assert.equal(isAllowed('mit', ['MIT']), true);
  assert.equal(isAllowed('(apache-2.0 OR gpl-3.0-only)', ['Apache-2.0']), true);
});

test('a permissive workspace package that pulls in copyleft fails the Apache scope', () => {
  // `--filter contracts...` lists the third-party tree of contracts and of its workspace deps.
  const { violations } = run({
    workspace: [
      {
        name: '@v/contracts',
        license: 'Apache-2.0',
        dependencies: ['@v/sdk-core'],
      },
      { name: '@v/sdk-core', license: 'MIT', dependencies: [] },
    ],
    apache: {
      '@v/contracts': [pkg('zod', 'MIT'), pkg('copyleft-lib', 'LGPL-3.0-only')],
    },
  });
  assert.equal(violations.length, 1);
  assert.equal(violations[0].package, 'copyleft-lib');
});
