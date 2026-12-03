// SPDX-License-Identifier: AGPL-3.0-only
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

  it('makes pg_dump as strict about TLS as node-pg (verify-full unless libpq semantics are asked for)', () => {
    const mode = (url: string, inherited = {}) => pgEnvFromUrl(url, inherited);
    for (const q of [
      'ssl=true',
      'ssl=1',
      'sslmode=prefer',
      'sslmode=require',
      'sslmode=verify-ca',
      'sslmode=verify-full',
    ]) {
      expect(mode(`postgres://h/db?${q}`)).toMatchObject({
        PGSSLMODE: 'verify-full',
        PGSSLROOTCERT: 'system',
      });
    }
    expect(
      mode('postgres://h/db?sslmode=require&sslrootcert=/ca.pem'),
    ).toMatchObject({ PGSSLMODE: 'verify-full', PGSSLROOTCERT: '/ca.pem' });
    expect(mode('postgres://h/db?sslmode=no-verify')['PGSSLMODE']).toBe(
      'require',
    );
    expect(mode('postgres://h/db?sslmode=disable')['PGSSLMODE']).toBe(
      'disable',
    );
    expect(mode('postgres://h/db?sslmode=require&uselibpqcompat=true')).toEqual(
      expect.objectContaining({ PGSSLMODE: 'require' }),
    );
    expect(mode('postgres://h/db?sslmode=allow')['PGSSLMODE']).toBe(
      'verify-full',
    );
    expect(
      mode('postgres://h/db?sslmode=prefer&uselibpqcompat=true')['PGSSLMODE'],
    ).toBe('require');
    expect(
      mode('postgres://h/db?sslmode=allow&uselibpqcompat=true')['PGSSLMODE'],
    ).toBe('require');
    expect(
      mode('postgres://h/db?sslmode=verify-ca&uselibpqcompat=true')[
        'PGSSLMODE'
      ],
    ).toBe('verify-ca');
    expect(mode('postgres://h/db', { PGSSLMODE: 'allow' })['PGSSLMODE']).toBe(
      'allow',
    );
    expect(mode('postgres://h/db')['PGSSLMODE']).toBeUndefined();
    expect(() => mode('postgres://h/db?sslmode=bogus')).toThrow(
      'unsupported sslmode',
    );
  });

  it('applies the same mapping to inherited PGSSLMODE; the URL wins', () => {
    expect(
      pgEnvFromUrl('postgres://h/db', { PGSSLMODE: 'prefer' }),
    ).toMatchObject({ PGSSLMODE: 'verify-full', PGSSLROOTCERT: 'system' });
    expect(
      pgEnvFromUrl('postgres://h/db', {
        PGSSLMODE: 'require',
        PGSSLROOTCERT: '/certs/ca.pem',
      }),
    ).toMatchObject({
      PGSSLMODE: 'verify-full',
      PGSSLROOTCERT: '/certs/ca.pem',
    });
    expect(
      pgEnvFromUrl('postgres://h/db', { PGSSLMODE: 'no-verify' })['PGSSLMODE'],
    ).toBe('require');
    expect(
      pgEnvFromUrl('postgres://h/db?sslmode=disable', { PGSSLMODE: 'require' })[
        'PGSSLMODE'
      ],
    ).toBe('disable');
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
