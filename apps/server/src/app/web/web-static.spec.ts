// SPDX-License-Identifier: AGPL-3.0-only
import { Module } from '@nestjs/common';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { configureApp } from '../configure-app.js';
import { HealthController } from '../health/health.controller.js';
import { serveWeb, webDir } from './web-static.js';

const INDEX = '<!doctype html><title>Vectora</title><app-root></app-root>';

@Module({ controllers: [HealthController] })
class TestModule {}

async function startApp(dir: string) {
  const moduleRef = await Test.createTestingModule({
    imports: [TestModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(
    new NodeAdapter(),
    { logger: false },
  );
  configureApp(app);
  const served = serveWeb(app, dir);
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as { port: number };
  return { app, served, base: `http://127.0.0.1:${port}` };
}

describe('webDir', () => {
  it('defaults to public/ next to main.js', () => {
    expect(webDir({}, '/app')).toBe(resolve('/app/public'));
  });

  it('takes VECTORA_WEB_DIR when set', () => {
    expect(webDir({ VECTORA_WEB_DIR: '/srv/web' }, '/app')).toBe(
      resolve('/srv/web'),
    );
  });
});

describe('serveWeb', () => {
  let dir: string;
  let app: NestNodeApplication;
  let base: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'vectora-web-'));
    await writeFile(join(dir, 'index.html'), INDEX);
    await writeFile(join(dir, 'main-ABCD1234.js'), 'console.log(1);');
    await writeFile(join(dir, 'favicon.ico'), 'ico');
    const started = await startApp(dir);
    expect(started.served).toBe(true);
    app = started.app;
    base = started.base;
  });

  afterAll(async () => {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('serves index.html at the root without caching', async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(await res.text()).toBe(INDEX);
  });

  it('answers client-side routes with index.html', async () => {
    const res = await fetch(`${base}/projects/42/issues?view=board`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(INDEX);
  });

  it('answers HEAD for a client-side route without a body', async () => {
    const res = await fetch(`${base}/settings`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe(String(INDEX.length));
    expect(await res.text()).toBe('');
  });

  it('serves hashed bundles as immutable and other files with revalidation', async () => {
    const bundle = await fetch(`${base}/main-ABCD1234.js`);
    expect(bundle.status).toBe(200);
    expect(bundle.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(await bundle.text()).toBe('console.log(1);');

    const icon = await fetch(`${base}/favicon.ico`);
    expect(icon.status).toBe(200);
    expect(icon.headers.get('cache-control')).toBe('no-cache');
  });

  it('returns 404 for a missing file instead of index.html', async () => {
    const res = await fetch(`${base}/main-MISSING0.js`);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('<app-root>');
  });

  it('leaves /api to the REST API', async () => {
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok' });

    const unknown = await fetch(`${base}/api/nope`);
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get('content-type')).toMatch(/json/);
  });

  it('leaves /mcp and its sub-paths to the server', async () => {
    for (const path of ['/mcp', '/mcp/x']) {
      const res = await fetch(`${base}${path}`);
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain('<app-root>');
    }
  });

  it('does not answer non-GET requests with index.html', async () => {
    const res = await fetch(`${base}/projects`, { method: 'POST' });
    expect(res.status).toBe(404);
  });

  it('does not serve files outside the web directory', async () => {
    const res = await fetch(`${base}/..%2f..%2fetc%2fpasswd`);
    expect(res.status).not.toBe(200);
  });
});

describe('serveWeb without a build', () => {
  it('registers nothing and reports it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vectora-noweb-'));
    const { app, served, base } = await startApp(dir);
    try {
      expect(served).toBe(false);
      expect((await fetch(`${base}/`)).status).toBe(404);
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
    } finally {
      await app.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
