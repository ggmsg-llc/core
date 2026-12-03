// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { RuleTester } from 'eslint';
import { licenseFor, spdxHeader } from './spdx-header.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

// root (AGPL) → packages/apache (Apache-2.0) → packages/apache/nested (no license field);
// apps/plain has a package.json without a license and falls back to the root.
const root = mkdtempSync(join(tmpdir(), 'spdx-'));
const write = (path, content) => {
  mkdirSync(join(root, path, '..'), { recursive: true });
  writeFileSync(join(root, path), content);
};
write('package.json', JSON.stringify({ license: 'AGPL-3.0-only' }));
write(
  'packages/apache/package.json',
  JSON.stringify({ license: 'Apache-2.0' }),
);
write('packages/apache/nested/package.json', JSON.stringify({ name: 'x' }));
write('apps/plain/package.json', JSON.stringify({ name: 'plain' }));

const agpl = join(root, 'apps/plain/src/main.ts');
const apache = join(root, 'packages/apache/nested/src/index.ts');
const AGPL = '// SPDX-License-Identifier: AGPL-3.0-only';
const APACHE = '// SPDX-License-Identifier: Apache-2.0';

describe('licenseFor', () => {
  it('takes the nearest package.json that declares a license', () => {
    assert.equal(licenseFor(apache), 'Apache-2.0');
    assert.equal(licenseFor(agpl), 'AGPL-3.0-only');
    assert.equal(licenseFor(join(root, 'tools/x.mjs')), 'AGPL-3.0-only');
  });
});

new RuleTester().run('spdx/header', spdxHeader, {
  valid: [
    { filename: agpl, code: `${AGPL}\nexport const a = 1;\n` },
    { filename: apache, code: `${APACHE}\nexport const a = 1;\n` },
    { filename: agpl, code: `${AGPL}\r\nexport const a = 1;\r\n` },
    { filename: agpl, code: `#!/usr/bin/env node\n${AGPL}\nexport {};\n` },
  ],
  invalid: [
    {
      name: 'missing header is inserted',
      filename: agpl,
      code: `import x from 'x';\nexport default x;\n`,
      output: `${AGPL}\nimport x from 'x';\nexport default x;\n`,
      errors: [{ messageId: 'missing' }],
    },
    {
      name: 'empty file gets a header',
      filename: agpl,
      code: '',
      output: `${AGPL}\n`,
      errors: [{ messageId: 'missing' }],
    },
    {
      name: 'header goes after a shebang',
      filename: agpl,
      code: `#!/usr/bin/env node\nexport {};\n`,
      output: `#!/usr/bin/env node\n${AGPL}\nexport {};\n`,
      errors: [{ messageId: 'missing' }],
    },
    {
      name: 'wrong license is corrected',
      filename: apache,
      code: `${AGPL}\nexport {};\n`,
      output: `${APACHE}\nexport {};\n`,
      errors: [{ messageId: 'wrong' }],
    },
    {
      name: 'a header further down does not count',
      filename: agpl,
      code: `export {};\n${AGPL}\n`,
      output: `${AGPL}\nexport {};\n${AGPL}\n`,
      errors: [{ messageId: 'missing' }],
    },
  ],
});
