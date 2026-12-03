// SPDX-License-Identifier: AGPL-3.0-only
// ESLint rule: every source file starts with `// SPDX-License-Identifier: <license>` (VX-40).
// The license comes from the nearest package.json that has a `license` field, so a package's
// files follow the package and the workspace root (AGPL-3.0-only) covers everything else.
// `--fix` inserts or corrects the header.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PREFIX = '// SPDX-License-Identifier:';
const byDir = new Map();

/** License of the nearest package.json above `file` that declares one, or null. */
export function licenseFor(file) {
  const seen = [];
  let dir = dirname(file);
  let license = null;
  for (;;) {
    if (byDir.has(dir)) {
      license = byDir.get(dir);
      break;
    }
    seen.push(dir);
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest)) {
      const declared = JSON.parse(readFileSync(manifest, 'utf8')).license;
      if (typeof declared === 'string' && declared.trim()) {
        license = declared.trim();
        break;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  for (const d of seen) byDir.set(d, license);
  return license;
}

/** @type {import('eslint').Rule.RuleModule} */
export const spdxHeader = {
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    messages: {
      missing: 'The file must start with "{{expected}}".',
      wrong:
        'The SPDX header says "{{actual}}"; this package is licensed {{license}}.',
      noLicense: 'No package.json with a "license" field above this file.',
    },
  },
  create(context) {
    const source = context.sourceCode;
    return {
      Program(node) {
        const license = licenseFor(
          context.physicalFilename ?? context.filename,
        );
        if (!license) {
          context.report({ node, messageId: 'noLicense' });
          return;
        }
        const expected = `${PREFIX} ${license}`;
        const text = source.text;
        // A shebang stays the first line; the header goes right after it.
        let start = 0;
        if (text.startsWith('#!')) {
          const nl = text.indexOf('\n');
          start = nl === -1 ? text.length : nl + 1;
        }
        const nl = text.indexOf('\n', start);
        let end = nl === -1 ? text.length : nl;
        if (text[end - 1] === '\r') end -= 1;
        const first = text.slice(start, end);
        if (first === expected) return;
        const loc = {
          start: source.getLocFromIndex(start),
          end: source.getLocFromIndex(end),
        };
        if (first.startsWith(PREFIX)) {
          context.report({
            loc,
            messageId: 'wrong',
            data: { actual: first.slice(PREFIX.length).trim(), license },
            fix: (fixer) => fixer.replaceTextRange([start, end], expected),
          });
          return;
        }
        context.report({
          loc,
          messageId: 'missing',
          data: { expected },
          fix: (fixer) =>
            fixer.insertTextBeforeRange([start, start], `${expected}\n`),
        });
      },
    };
  },
};

export default { rules: { header: spdxHeader } };
