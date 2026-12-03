// SPDX-License-Identifier: AGPL-3.0-only
import { ApiTokenScope } from '@vectora-os/contracts';
import {
  API_TOKEN_MAX_TTL_DAYS,
  type ApiTokenPrincipal,
  type ApiTokenRecord,
  DAY_MS,
  generateToken,
  hashSecret,
  parseToken,
  secretMatches,
} from './api-token.js';
import type { ApiTokenStore } from './api-token.store.js';

export interface IssueTokenInput {
  name: string;
  scopes: ApiTokenScope[];
  projectIds: string[];
  /** Lifetime in days: more than 0 and at most `API_TOKEN_MAX_TTL_DAYS` (VX-ADR-22). */
  ttlDays: number;
}

export class ApiTokenService {
  constructor(
    private readonly store: ApiTokenStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Creates a token. The plain token is returned once and never stored. */
  async issue(
    input: IssueTokenInput,
  ): Promise<{ token: string; record: ApiTokenRecord }> {
    if (!input.name.trim()) throw new Error('Token name is required');
    if (input.scopes.length === 0)
      throw new Error('At least one scope is required');
    if (input.projectIds.length === 0)
      throw new Error('At least one project (or "*") is required');
    for (const scope of input.scopes) ApiTokenScope.parse(scope);
    if (!(input.ttlDays > 0 && input.ttlDays <= API_TOKEN_MAX_TTL_DAYS))
      throw new Error(
        `TTL must be more than 0 and at most ${API_TOKEN_MAX_TTL_DAYS} days`,
      );

    const { id, secret, token } = generateToken();
    const createdAt = this.now();
    const record: ApiTokenRecord = {
      id,
      name: input.name.trim(),
      secretHash: hashSecret(secret),
      scopes: [...new Set(input.scopes)],
      projectIds: [...new Set(input.projectIds)],
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(
        createdAt.getTime() + input.ttlDays * DAY_MS,
      ).toISOString(),
      revokedAt: null,
    };
    await this.store.put(record);
    return { token, record };
  }

  /** Revokes a token; repeating it keeps the first revocation time. */
  async revoke(id: string): Promise<ApiTokenRecord | undefined> {
    const record = await this.store.get(id);
    if (!record) return undefined;
    if (record.revokedAt) return record;
    const revoked = { ...record, revokedAt: this.now().toISOString() };
    await this.store.put(revoked);
    return revoked;
  }

  list(): Promise<ApiTokenRecord[]> {
    return this.store.list();
  }

  /** Resolves a Bearer token to a principal, or `null` for any kind of invalid token. */
  async authenticate(token: string): Promise<ApiTokenPrincipal | null> {
    const parsed = parseToken(token);
    if (!parsed) return null;
    const record = await this.store.get(parsed.id);
    if (!record || !secretMatches(parsed.secret, record.secretHash))
      return null;
    if (record.revokedAt) return null;
    if (Date.parse(record.expiresAt) <= this.now().getTime()) return null;
    return {
      tokenId: record.id,
      scopes: record.scopes,
      projectIds: record.projectIds,
    };
  }
}
