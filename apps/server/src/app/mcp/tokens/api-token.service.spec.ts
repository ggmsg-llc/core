// SPDX-License-Identifier: AGPL-3.0-only
import { parseToken } from './api-token.js';
import { ApiTokenService } from './api-token.service.js';
import { InMemoryApiTokenStore } from './api-token.store.js';

const base = {
  name: 'agent',
  scopes: ['mcp:read' as const],
  projectIds: ['demo'],
  ttlDays: 30,
};

function setup(start = new Date('2026-12-01T00:00:00Z')) {
  let now = start;
  const store = new InMemoryApiTokenStore();
  const service = new ApiTokenService(store, () => now);
  return {
    store,
    service,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
  };
}

describe('ApiTokenService', () => {
  it('issues a token that authenticates to its scopes and projects', async () => {
    const { service } = setup();
    const { token, record } = await service.issue(base);

    expect(token).toMatch(/^vx_[0-9a-f]{16}_[A-Za-z0-9_-]{43}$/);
    expect(await service.authenticate(token)).toEqual({
      tokenId: record.id,
      scopes: ['mcp:read'],
      projectIds: ['demo'],
    });
  });

  it('stores only a hash of the secret', async () => {
    const { service, store } = setup();
    const { token, record } = await service.issue(base);
    const secret = parseToken(token)?.secret as string;

    const stored = JSON.stringify(await store.list());
    expect(stored).not.toContain(secret);
    expect(record.secretHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects malformed, unknown and tampered tokens', async () => {
    const { service } = setup();
    const { token } = await service.issue(base);
    const tampered = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    const unknownId = token.replace(/^vx_[0-9a-f]{16}/, 'vx_0000000000000000');

    for (const bad of ['', 'Bearer x', 'vx_short', tampered, unknownId]) {
      expect(await service.authenticate(bad)).toBeNull();
    }
  });

  it('stops accepting a token once it is revoked, and revocation is idempotent', async () => {
    const { service, advance } = setup();
    const { token, record } = await service.issue(base);

    const first = await service.revoke(record.id);
    advance(1000);
    const second = await service.revoke(record.id);

    expect(await service.authenticate(token)).toBeNull();
    expect(second?.revokedAt).toBe(first?.revokedAt);
    expect(await service.revoke('ffffffffffffffff')).toBeUndefined();
  });

  it('expires a token after its TTL', async () => {
    const { service, advance } = setup();
    const short = await service.issue({ ...base, ttlDays: 1 });

    advance(24 * 60 * 60 * 1000 - 1);
    expect(await service.authenticate(short.token)).not.toBeNull();
    advance(1);
    expect(await service.authenticate(short.token)).toBeNull();
  });

  it('allows a TTL of up to 90 days and nothing longer or open-ended (VX-ADR-22)', async () => {
    const { service, advance } = setup();
    const longest = await service.issue({ ...base, ttlDays: 90 });

    expect(longest.record.expiresAt).toBe('2027-03-01T00:00:00.000Z');
    await expect(service.issue({ ...base, ttlDays: 91 })).rejects.toThrow(
      /at most 90 days/,
    );
    for (const ttlDays of [Number.POSITIVE_INFINITY, Number.NaN, null]) {
      await expect(
        service.issue({ ...base, ttlDays: ttlDays as number }),
      ).rejects.toThrow();
    }

    advance(90 * 24 * 60 * 60 * 1000);
    expect(await service.authenticate(longest.token)).toBeNull();
  });

  it('refuses tokens without a name, scope, project or with a bad TTL or unknown scope', async () => {
    const { service } = setup();
    await expect(service.issue({ ...base, name: ' ' })).rejects.toThrow();
    await expect(service.issue({ ...base, scopes: [] })).rejects.toThrow();
    await expect(service.issue({ ...base, projectIds: [] })).rejects.toThrow();
    await expect(service.issue({ ...base, ttlDays: 0 })).rejects.toThrow();
    await expect(
      service.issue({
        ...base,
        scopes: ['mcp:write' as unknown as 'mcp:read'],
      }),
    ).rejects.toThrow();
  });
});
