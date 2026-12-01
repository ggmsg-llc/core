import { join, resolve } from 'node:path';

export const MCP_CONFIG = Symbol('McpConfig');

export interface McpConfig {
  /** Hostnames accepted in the `Host` header (DNS rebinding protection). */
  allowedHosts: string[];
  /** Hostnames accepted in the `Origin` header when a client sends one. */
  allowedOrigins: string[];
  /** File with API tokens (until the database lands). */
  tokensFile: string;
}

const LOCALHOST = ['localhost', '127.0.0.1', '[::1]'];

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

/** Data directory: `VECTORA_DATA_DIR` (the `/data` volume in the image), else `.vectora-data` in the cwd. */
export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env['VECTORA_DATA_DIR'] ?? '.vectora-data');
}

export function mcpConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): McpConfig {
  return {
    allowedHosts: [...LOCALHOST, ...list(env['VECTORA_ALLOWED_HOSTS'])],
    allowedOrigins: [...LOCALHOST, ...list(env['VECTORA_ALLOWED_ORIGINS'])],
    tokensFile: join(dataDir(env), 'api-tokens.json'),
  };
}
