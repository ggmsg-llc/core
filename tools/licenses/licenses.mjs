// Dependency license policy (VX-42): pure functions, no I/O. The CLI is check-licenses.mjs.

/**
 * Parses an SPDX license expression into a tree: { id } | { and: [..] } | { or: [..] }.
 * `X WITH Y` stays one id ("X WITH Y"), so an exception must be allowed as written.
 * Returns null for anything that is not a valid expression ("Unknown", "SEE LICENSE IN …").
 */
export function parseSpdx(expression) {
  if (typeof expression !== 'string' || !expression.trim()) return null;
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let pos = 0;
  const peek = () => tokens[pos];
  const isId = (t) =>
    t !== undefined &&
    /^[A-Za-z0-9][A-Za-z0-9.+-]*$/.test(t) &&
    !/^(AND|OR|WITH)$/i.test(t);

  function primary() {
    const t = tokens[pos++];
    if (t === '(') {
      const inner = or();
      if (tokens[pos++] !== ')') throw new Error('unbalanced');
      return inner;
    }
    if (!isId(t)) throw new Error(`unexpected ${t}`);
    if (peek()?.toUpperCase() === 'WITH') {
      pos++;
      const exception = tokens[pos++];
      if (!isId(exception)) throw new Error('bad WITH');
      return { id: `${t} WITH ${exception}` };
    }
    return { id: t };
  }
  function and() {
    const items = [primary()];
    while (peek()?.toUpperCase() === 'AND') {
      pos++;
      items.push(primary());
    }
    return items.length === 1 ? items[0] : { and: items };
  }
  function or() {
    const items = [and()];
    while (peek()?.toUpperCase() === 'OR') {
      pos++;
      items.push(and());
    }
    return items.length === 1 ? items[0] : { or: items };
  }

  try {
    const tree = or();
    return pos === tokens.length ? tree : null;
  } catch {
    return null;
  }
}

/** Whether the expression can be satisfied with the allowed ids: OR needs one branch, AND needs all. */
export function isAllowed(expression, allowed) {
  const tree = parseSpdx(expression);
  if (!tree) return false;
  // SPDX ids are case-insensitive ("mit" is MIT).
  const set = new Set(allowed.map((id) => id.toUpperCase()));
  const ok = (node) =>
    node.id !== undefined
      ? set.has(node.id.toUpperCase())
      : node.or
        ? node.or.some(ok)
        : node.and.every(ok);
  return ok(tree);
}

/**
 * The `pnpm licenses list` calls the check needs. `-r`: every workspace importer, not only the
 * root package.json. `--filter name...`: the package and the workspace packages it depends on.
 */
export function licenseQueries(workspace) {
  const base = ['licenses', 'list', '--json'];
  return {
    all: [...base, '-r'],
    prod: [...base, '--prod', '-r'],
    apache: Object.fromEntries(
      workspace
        .filter((w) => w.license === 'Apache-2.0')
        .map((w) => [w.name, [...base, '--prod', '--filter', `${w.name}...`]]),
    ),
  };
}

/** Workspace packages a manifest depends on in production (incl. peer and optional). */
export function workspaceDependencies(manifest, workspaceNames) {
  return Object.keys({
    ...manifest.dependencies,
    ...manifest.peerDependencies,
    ...manifest.optionalDependencies,
  }).filter((d) => workspaceNames.has(d));
}

/** Flattens `pnpm licenses list --json` into one entry per name@version. */
export function flattenPnpmLicenses(json) {
  const out = [];
  for (const [license, packages] of Object.entries(json ?? {})) {
    for (const pkg of packages) {
      for (const version of pkg.versions ?? []) {
        out.push({ name: pkg.name, version, license: pkg.license ?? license });
      }
    }
  }
  return out;
}

const key = (p) => `${p.name}@${p.version}`;

/**
 * Checks dependencies against the policy.
 * input.all: every installed package; input.prod: those reachable through production dependencies;
 * input.apache: { [workspacePackage]: its production tree } for Apache-2.0 workspace packages;
 * input.workspace: [{ name, license, dependencies: [workspace names] }].
 * Returns { violations: [{ scope, package, version, license, reason }], unusedExceptions: [...] }.
 */
export function checkLicenses(input, policy) {
  const exceptions = new Map(
    (policy.exceptions ?? []).map((e) => [`${e.package}@${e.version}`, e]),
  );
  const used = new Set();
  const effective = (p) => {
    const exception = exceptions.get(key(p));
    if (exception) {
      used.add(key(p));
      return exception.license;
    }
    return p.license;
  };
  const prodAllow = policy.allow.prod;
  const devAllow = [...policy.allow.prod, ...policy.allow.dev];
  const violations = [];
  const reasonFor = (license, scope) => {
    if (!parseSpdx(license) || /^unknown$/i.test(license)) {
      return `unknown license "${license ?? ''}": add an exception after checking its LICENSE file`;
    }
    if (/^UNLICENSED$/i.test(license))
      return 'UNLICENSED: proprietary, not allowed';
    return `${license} is not allowed in ${scope} dependencies`;
  };

  const prodKeys = new Set(input.prod.map(key));
  for (const p of input.prod) {
    const license = effective(p);
    if (!isAllowed(license, prodAllow)) {
      violations.push({
        scope: 'prod',
        package: p.name,
        version: p.version,
        license,
        reason: reasonFor(license, 'production'),
      });
    }
  }
  for (const p of input.all) {
    if (prodKeys.has(key(p))) continue;
    const license = effective(p);
    if (!isAllowed(license, devAllow)) {
      violations.push({
        scope: 'dev',
        package: p.name,
        version: p.version,
        license,
        reason: reasonFor(license, 'development'),
      });
    }
  }

  const workspace = new Map(input.workspace.map((w) => [w.name, w]));
  const licenseOf = (w) => w.license ?? policy.rootLicense;
  for (const [name, tree] of Object.entries(input.apache ?? {})) {
    const scope = `apache:${name}`;
    for (const p of tree) {
      const license = effective(p);
      if (!isAllowed(license, policy.allow.apache)) {
        violations.push({
          scope,
          package: p.name,
          version: p.version,
          license,
          reason: `${name} is Apache-2.0: ${reasonFor(license, 'its')}`,
        });
      }
    }
    // Workspace code it depends on, directly or not, must be permissive too.
    const seen = new Set();
    const walk = (pkgName) => {
      for (const dep of workspace.get(pkgName)?.dependencies ?? []) {
        if (seen.has(dep)) continue;
        seen.add(dep);
        const w = workspace.get(dep);
        const license = w ? licenseOf(w) : undefined;
        if (!isAllowed(license, policy.allow.apache)) {
          violations.push({
            scope,
            package: dep,
            version: 'workspace',
            license: license ?? 'unknown',
            reason: `${name} is Apache-2.0 and must not depend on ${dep} (${license ?? 'unknown'}${w?.license ? '' : ', the root license'})`,
          });
        }
        walk(dep);
      }
    };
    walk(name);
  }

  const unusedExceptions = [...exceptions.keys()].filter((k) => !used.has(k));
  return { violations, unusedExceptions };
}
