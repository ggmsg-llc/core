// SPDX-License-Identifier: AGPL-3.0-only
import { parseRole, queueConfigFromEnv, runsWorker } from './queue.config.js';

describe('queue config', () => {
  it('defaults ROLE to all and accepts api and worker', () => {
    expect(parseRole(undefined)).toBe('all');
    expect(parseRole(' ')).toBe('all');
    expect(parseRole('api')).toBe('api');
    expect(parseRole('worker')).toBe('worker');
  });

  it('rejects an unknown ROLE', () => {
    expect(() => parseRole('scheduler')).toThrow(/all, api, worker/);
  });

  it('runs handlers in all and worker, not in api', () => {
    expect(runsWorker('all')).toBe(true);
    expect(runsWorker('worker')).toBe(true);
    expect(runsWorker('api')).toBe(false);
  });

  it('disables the queue without DATABASE_URL, except for a worker', () => {
    expect(queueConfigFromEnv({})).toBeNull();
    expect(queueConfigFromEnv({ ROLE: 'api', DATABASE_URL: '' })).toBeNull();
    expect(() => queueConfigFromEnv({ ROLE: 'worker' })).toThrow(
      /DATABASE_URL/,
    );
    expect(
      queueConfigFromEnv({ ROLE: 'api', DATABASE_URL: 'postgres://db/x' }),
    ).toEqual({ role: 'api', databaseUrl: 'postgres://db/x' });
  });

  it('does not echo DATABASE_URL in its errors', () => {
    const url = new URL('postgres://db/x');
    url.username = 'u';
    url.password = 'pw-marker-7f3a';
    expect(() =>
      queueConfigFromEnv({ ROLE: 'bogus', DATABASE_URL: url.toString() }),
    ).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining(url.password),
      }),
    );
  });
});
