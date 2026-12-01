import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ApiTokenScope } from '@vectora-os/contracts';

/**
 * Stored API token (spec §5 `api_token`). Only the SHA-256 of the secret is kept:
 * the secret has 256 bits of entropy, so a slow password hash adds nothing.
 */
export interface ApiTokenRecord {
  id: string;
  name: string;
  secretHash: string;
  scopes: ApiTokenScope[];
  /** Projects the token may read; `['*']` means every project of the instance. */
  projectIds: string[];
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

/** Who is calling, after a successful Bearer check. Never carries the token itself. */
export interface ApiTokenPrincipal {
  tokenId: string;
  scopes: ApiTokenScope[];
  projectIds: string[];
}

const TOKEN_PATTERN = /^vx_([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/;

export function generateToken(): { id: string; secret: string; token: string } {
  const id = randomBytes(8).toString('hex');
  const secret = randomBytes(32).toString('base64url');
  return { id, secret, token: `vx_${id}_${secret}` };
}

export function parseToken(
  token: string,
): { id: string; secret: string } | null {
  const match = TOKEN_PATTERN.exec(token);
  return match ? { id: match[1] as string, secret: match[2] as string } : null;
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function secretMatches(secret: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashSecret(secret), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function canReadProject(
  principal: ApiTokenPrincipal,
  projectId: string,
): boolean {
  return (
    principal.projectIds.includes('*') ||
    principal.projectIds.includes(projectId)
  );
}
