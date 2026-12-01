import { pgEnvFromUrl } from './pg-env.js';

describe('pgEnvFromUrl', () => {
  it('maps a URL to libpq variables, decoding user and password', () => {
    expect(
      pgEnvFromUrl(
        'postgres://vec%40tora:p%3Ass%2Fw0rd@db.internal:6543/vectora?sslmode=verify-full&sslrootcert=/ca.pem&application_name=x',
      ),
    ).toEqual({
      PGHOST: 'db.internal',
      PGPORT: '6543',
      PGUSER: 'vec@tora',
      PGPASSWORD: 'p:ss/w0rd',
      PGDATABASE: 'vectora',
      PGSSLMODE: 'verify-full',
      PGSSLROOTCERT: '/ca.pem',
    });
  });

  it('handles IPv6 hosts, a socket host parameter and missing parts', () => {
    expect(pgEnvFromUrl('postgresql://[::1]/db')).toEqual({
      PGHOST: '::1',
      PGDATABASE: 'db',
    });
    expect(pgEnvFromUrl('postgres:///db?host=/var/run/postgresql')).toEqual({
      PGHOST: '/var/run/postgresql',
      PGDATABASE: 'db',
    });
  });

  it('maps node-pg TLS settings to libpq so pg_dump is never less protected', () => {
    expect(pgEnvFromUrl('postgres://h/db?ssl=true')['PGSSLMODE']).toBe(
      'require',
    );
    expect(pgEnvFromUrl('postgres://h/db?ssl=1')['PGSSLMODE']).toBe('require');
    expect(pgEnvFromUrl('postgres://h/db?sslmode=no-verify')['PGSSLMODE']).toBe(
      'require',
    );
    expect(
      pgEnvFromUrl('postgres://h/db?ssl=true&sslmode=verify-full')['PGSSLMODE'],
    ).toBe('verify-full');
    expect(pgEnvFromUrl('postgres://h/db')['PGSSLMODE']).toBeUndefined();
    expect(() => pgEnvFromUrl('postgres://h/db?sslmode=bogus')).toThrow(
      'unsupported sslmode',
    );
  });

  it('never echoes the URL (it may hold a password) when it is invalid', () => {
    expect(() => pgEnvFromUrl('not a url secret-pass')).toThrow(
      'DATABASE_URL is not a valid URL',
    );
    expect(() => pgEnvFromUrl('mysql://u:secret@h/db')).toThrow(
      /^DATABASE_URL must start with postgres/,
    );
    try {
      pgEnvFromUrl('mysql://u:secret@h/db');
    } catch (e) {
      expect((e as Error).message).not.toContain('secret');
    }
  });
});
