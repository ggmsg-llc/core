// SPDX-License-Identifier: AGPL-3.0-only
import { Logger } from '@nestjs/common';
import { TestQueueService } from './queue.testing.js';

/** No database needed: PgBoss does not connect until start(). */
function service() {
  const url = new URL('postgres://db.invalid:5432/vectora');
  url.username = 'vectora';
  url.password = 'pw-marker-7f3a';
  return {
    queue: new TestQueueService({ role: 'all', databaseUrl: url.toString() }),
    password: url.password,
  };
}

describe('QueueService logging', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs only the message of a queue error: no job data, no connection string', () => {
    const logged: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((message) => {
      logged.push(String(message));
    });
    const { queue, password } = service();

    const error = Object.assign(new Error('fetch failed'), {
      data: { body: 'secret document body' },
      input: 'job payload',
      connectionString: `postgres://vectora:${password}@db.invalid/vectora`,
    });
    queue.pgBoss.emit('error', error);

    expect(logged).toEqual(['queue error: fetch failed']);
    const all = logged.join('\n');
    for (const leak of ['secret document body', 'job payload', password]) {
      expect(all).not.toContain(leak);
    }
  });
});
