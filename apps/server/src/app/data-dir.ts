import { resolve } from 'node:path';

/** Data directory: `VECTORA_DATA_DIR` (the `/data` volume in the image), else `.vectora-data` in the cwd. */
export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env['VECTORA_DATA_DIR'] ?? '.vectora-data');
}
