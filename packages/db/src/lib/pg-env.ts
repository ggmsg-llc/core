// SPDX-License-Identifier: AGPL-3.0-only
/** libpq URL parameters passed on to pg_dump (the rest of the query string is ignored). */
const SSL_PARAMS = {
  sslrootcert: 'PGSSLROOTCERT',
  sslcert: 'PGSSLCERT',
  sslkey: 'PGSSLKEY',
} as const;

/** TLS settings the server process inherits from its environment and node-pg honours. */
export interface InheritedTls {
  PGSSLMODE?: string;
  PGSSLROOTCERT?: string;
}

/**
 * libpq environment for client tools (pg_dump) from a `postgres://` URL. The password travels in
 * `PGPASSWORD` of the child process only, never as a command-line argument (AGENTS.md).
 * `inherited`: TLS variables of the server process, used when the URL sets none.
 */
export function pgEnvFromUrl(
  databaseUrl: string,
  inherited: InheritedTls = {},
): Record<string, string> {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    // The URL may hold a password: never echo it.
    throw new Error('DATABASE_URL is not a valid URL');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error(
      'DATABASE_URL must start with postgres:// or postgresql://',
    );
  }
  const env: Record<string, string> = {};
  const host = url.searchParams.get('host') ?? decodeURIComponent(url.hostname);
  if (host) env['PGHOST'] = host.replace(/^\[(.*)\]$/, '$1');
  if (url.port) env['PGPORT'] = url.port;
  if (url.username) env['PGUSER'] = decodeURIComponent(url.username);
  if (url.password) env['PGPASSWORD'] = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (database) env['PGDATABASE'] = database;
  for (const [param, name] of Object.entries(SSL_PARAMS)) {
    const value = url.searchParams.get(param);
    if (value) env[name] = value;
  }
  if (!env['PGSSLROOTCERT'] && inherited.PGSSLROOTCERT) {
    env['PGSSLROOTCERT'] = inherited.PGSSLROOTCERT;
  }
  const sslmode = sslModeForLibpq(url.searchParams, inherited.PGSSLMODE);
  if (sslmode) env['PGSSLMODE'] = sslmode;
  // node-pg verifies against the public CAs when no CA is given; libpq's equivalent is "system".
  if (sslmode === 'verify-full' && !env['PGSSLROOTCERT']) {
    env['PGSSLROOTCERT'] = 'system';
  }
  return env;
}

/**
 * pg_dump must be as strict about TLS as the app's own connection, or an attacker on the path could
 * read the dump the app would refuse to send (OWASP A02). By default node-pg treats `prefer`,
 * `require`, `verify-ca` and `ssl=true` as TLS with full certificate verification, and libpq does
 * not: they become `verify-full`. `no-verify` (encrypted, unverified in node-pg) becomes `require`.
 * With `uselibpqcompat=true` node-pg follows libpq, except that it never falls back to plaintext:
 * `prefer` and `allow` become `require`. `allow` in the URL means verified TLS to node-pg, but an
 * inherited `PGSSLMODE=allow` means plaintext to it, so only the URL one is upgraded. Unknown modes
 * fail closed.
 */
function sslModeForLibpq(
  params: URLSearchParams,
  inheritedMode: string | undefined,
): string | undefined {
  const libpqCompat = params.get('uselibpqcompat') === 'true';
  const ssl = params.get('ssl');
  const fromUrl =
    params.get('sslmode') ??
    (ssl === 'true' || ssl === '1' ? 'require' : undefined);
  const mode = fromUrl ?? (inheritedMode || undefined);
  if (!mode) return undefined;
  if (mode === 'no-verify') return 'require';
  if (!LIBPQ_SSLMODES.has(mode)) {
    throw new Error(`DATABASE_URL has an unsupported sslmode "${mode}"`);
  }
  if (mode === 'disable') return mode;
  if (libpqCompat) {
    return mode === 'prefer' || mode === 'allow' ? 'require' : mode;
  }
  if (mode === 'allow' && fromUrl === undefined) return mode;
  return 'verify-full';
}

const LIBPQ_SSLMODES = new Set([
  'disable',
  'allow',
  'prefer',
  'require',
  'verify-ca',
  'verify-full',
]);
