/** libpq URL parameters passed on to pg_dump (the rest of the query string is ignored). */
const SSL_PARAMS = {
  sslmode: 'PGSSLMODE',
  sslrootcert: 'PGSSLROOTCERT',
  sslcert: 'PGSSLCERT',
  sslkey: 'PGSSLKEY',
} as const;

/**
 * libpq environment for client tools (pg_dump) from a `postgres://` URL. The password travels in
 * `PGPASSWORD` of the child process only, never as a command-line argument (AGENTS.md).
 */
export function pgEnvFromUrl(databaseUrl: string): Record<string, string> {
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
  return env;
}
