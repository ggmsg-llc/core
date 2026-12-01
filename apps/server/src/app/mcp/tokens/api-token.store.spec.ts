import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
      ttlDays: null,
    });
    expect(await server.authenticate(token)).not.toBeNull();

    await cli.revoke(record.id);
    expect(await server.authenticate(token)).toBeNull();
    expect(await readFile(file, 'utf8')).not.toContain(token);
  });
});
