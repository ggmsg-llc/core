// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod';

/**
 * Scopes an API token can carry. `mcp:read` allows the read tools of the MCP endpoint (spec §7);
 * write scopes come with the controlled write tools.
 */
export const ApiTokenScope = z.enum(['mcp:read']);

export type ApiTokenScope = z.infer<typeof ApiTokenScope>;
