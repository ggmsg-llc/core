// SPDX-License-Identifier: AGPL-3.0-only
import { fileURLToPath } from 'node:url';

export const PG_DUMP_SHIM_PATH = fileURLToPath(
  new URL('./pg-dump-shim.mjs', import.meta.url),
);
