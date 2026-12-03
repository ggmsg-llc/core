// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiTokenService } from './api-token.service.js';
import { FileApiTokenStore } from './api-token.store.js';

describe('FileApiTokenStore', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vectora-tokens-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('ignores corrupted records, so their tokens stop authenticating', async () => {
    const file = join(dir, 'api-tokens.json');
    const service = new ApiTokenService(new FileApiTokenStore(file));
    const { token, record } = await service.issue({
      name: 'agent',
      scopes: ['mcp:read'],
      projectIds: ['demo'],
      ttlDays: 1,
    });
    const broken = [
      { ...record, expiresAt: 'soon' },
      // VX-ADR-22: no expiry, longer than 90 days, or not after creation.
      { ...record, expiresAt: null },
      {
        ...record,
        expiresAt: new Date(
          Date.parse(record.createdAt) + 91 * 24 * 60 * 60 * 1000,
        ).toISOString(),
      },
      { ...record, expiresAt: record.createdAt },
      { ...record, id: 'x' },
      { ...record, scopes: ['mcp:admin'] },
      { ...record, projectIds: [] },
      null,
    ];

    for (const entry of broken) {
      await writeFile(file, JSON.stringify([entry]));
      expect(await service.authenticate(token)).toBeNull();
    }
    await writeFile(file, JSON.stringify([record]));
    expect(await service.authenticate(token)).not.toBeNull();
  });

  it('returns no tokens when the file does not exist yet', async () => {
    expect(
      await new FileApiTokenStore(
        join(dir, 'missing', 'api-tokens.json'),
      ).list(),
    ).toEqual([]);
  });

  it('sees a revocation made by another process on the next lookup', async () => {
    const file = join(dir, 'nested', 'api-tokens.json');
    const server = new ApiTokenService(new FileApiTokenStore(file));
    const cli = new ApiTokenService(new FileApiTokenStore(file));

    const { token, record } = await cli.issue({
      name: 'agent',
      scopes: ['mcp:read'],
      projectIds: ['*'],
      ttlDays: 90,
    });
    expect(await server.authenticate(token)).not.toBeNull();

    await cli.revoke(record.id);
    expect(await server.authenticate(token)).toBeNull();
    expect(await readFile(file, 'utf8')).not.toContain(token);
  });
});
