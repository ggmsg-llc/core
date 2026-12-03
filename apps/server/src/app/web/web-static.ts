// SPDX-License-Identifier: AGPL-3.0-only
import type {
  NestNodeApplication,
  NodeRequest,
  NodeResponse,
} from '@nestjs/platform-node';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Paths the web app never answers: REST and MCP keep their own 404s (spec §7). */
const SERVER_PREFIXES = ['/api', '/mcp'];

/** Built Angular app: `VECTORA_WEB_DIR`, else `public/` next to `main.js` (the image layout). */
export function webDir(env: NodeJS.ProcessEnv, mainDir: string): string {
  return resolve(env['VECTORA_WEB_DIR'] || join(mainDir, 'public'));
}

function isServerPath(path: string): boolean {
  return SERVER_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

/**
 * Serves the web build and answers client-side routes (`/projects/1`) with `index.html`.
 * Requests for files that do not exist (`/missing.js`) and anything under /api or /mcp fall
 * through to Nest. Without a build (`nx serve`, where the web app runs on its own dev server)
 * nothing is registered. Returns whether the web app is served.
 */
export function serveWeb(app: NestNodeApplication, dir: string): boolean {
  const indexPath = join(dir, 'index.html');
  if (!existsSync(indexPath)) return false;
  const index = readFileSync(indexPath);

  app.useStaticAssets(dir, {
    index: false,
    setHeaders: (res, filePath) => {
      // Angular emits content-hashed file names (outputHashing: all); everything else revalidates.
      const hashed = /-[A-Z0-9]{8}\.(js|css)$/.test(filePath);
      res.setHeader(
        'Cache-Control',
        hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });

  app.use((req: NodeRequest, res: NodeResponse, next: () => void) => {
    // `req.path` is the path the router matches (decoded except for reserved characters).
    const path = req.path;
    const lastSegment = path.slice(path.lastIndexOf('/') + 1);
    if (
      (req.method !== 'GET' && req.method !== 'HEAD') ||
      isServerPath(path) ||
      lastSegment.includes('.')
    ) {
      next();
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Length', index.length);
    res.setHeader('Cache-Control', 'no-cache');
    res.end(req.method === 'HEAD' ? undefined : index);
  });
  return true;
}
