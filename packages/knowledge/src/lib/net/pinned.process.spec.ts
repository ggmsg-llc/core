// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Guarantees of VX-ADR-30 that depend on environment variables Node reads only at startup
 * (NODE_USE_ENV_PROXY, HTTP(S)_PROXY, NODE_EXTRA_CA_CERTS): each case runs `pinnedRequest` in a
 * child Node process, which loads `pinned.ts` with Node's own type stripping.
 */

const PINNED = new URL('./pinned.ts', import.meta.url).href;

/** Every name resolves to 127.0.0.1 and every address is allowed: only the transport is tested. */
const CHILD_PRELUDE = `
const { pinnedRequest } = await import(${JSON.stringify(PINNED)});
const resolve = async () => [{ address: '127.0.0.1', family: 4 }];
const check = () => {};
async function attempt(url) {
  try {
    const response = await pinnedRequest(new URL(url), { method: 'GET', check, resolve });
    return { status: response.status, body: (await response.readBody(10_000)).toString() };
  } catch (error) {
    return { error: error.code ?? error.message };
  }
}
`;

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'vectora-pinned-'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Runs an ES module in a fresh Node process; resolves with the JSON it prints. */
function runChild(
  body: string,
  env: Record<string, string>,
): Promise<Record<string, unknown>> {
  const file = join(dir, `child-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(file, `${CHILD_PRELUDE}\n${body}`);
  const childEnv: NodeJS.ProcessEnv = { ...process.env, ...env };
  // Only what this test sets: no inherited loaders, proxies or exceptions.
  for (const name of [
    'NODE_OPTIONS',
    'NO_PROXY',
    'no_proxy',
    'http_proxy',
    'https_proxy',
  ]) {
    if (!(name in env)) delete childEnv[name];
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file], { env: childEnv });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`child exited with ${code}: ${err}`));
        return;
      }
      try {
        resolve(JSON.parse(out) as Record<string, unknown>);
      } catch {
        reject(new Error(`child printed no JSON: ${out} ${err}`));
      }
    });
  });
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

async function close(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

/** A forward proxy that answers every request itself and records what reached it. */
function fakeProxy(): { server: Server; seen: string[] } {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.end('via proxy');
  });
  server.on('connect', (req, socket) => {
    seen.push(`CONNECT ${req.url}`);
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
  return { server, seen };
}

describe('pinnedRequest in a fresh process', () => {
  it('ignores a proxy from the environment, which would resolve the name itself', async () => {
    const proxy = fakeProxy();
    const hits: string[] = [];
    const target = createServer((req, res) => {
      hits.push(req.url ?? '');
      res.end('direct');
    });
    const proxyPort = await listen(proxy.server);
    const port = await listen(target);
    const proxyUrl = `http://127.0.0.1:${proxyPort}`;
    try {
      const result = await runChild(
        `
// Control: the environment does route requests through the proxy in this process.
const control = await fetch('http://control.invalid/').then((r) => r.text(), (e) => String(e));
const pinned = await attempt('http://pinned.test:${port}/direct');
console.log(JSON.stringify({ control, pinned }));
`,
        {
          NODE_USE_ENV_PROXY: '1',
          HTTP_PROXY: proxyUrl,
          HTTPS_PROXY: proxyUrl,
        },
      );
      expect(result['control']).toBe('via proxy');
      expect(result['pinned']).toEqual({ status: 200, body: 'direct' });
      expect(hits).toEqual(['/direct']);
      expect(proxy.seen).toEqual(['GET http://control.invalid/']);
    } finally {
      await close(proxy.server);
      await close(target);
    }
  }, 30_000);

  it('verifies the TLS certificate against the URL host, not the pinned IP', async () => {
    const key = join(dir, 'key.pem');
    const cert = join(dir, 'cert.pem');
    // Generated per run: a private key in the repository would (rightly) fail the secret scan.
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-keyout',
        key,
        '-out',
        cert,
        '-days',
        '1',
        '-subj',
        '/CN=good.test',
        '-addext',
        'subjectAltName=DNS:good.test',
      ],
      { stdio: 'ignore' },
    );
    const proxy = fakeProxy();
    const hits: string[] = [];
    const server = createTlsServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (req, res) => {
        hits.push(`${req.headers.host ?? ''}${req.url ?? ''}`);
        res.end('tls ok');
      },
    );
    const port = await listen(server);
    const proxyPort = await listen(proxy.server);
    const proxyUrl = `http://127.0.0.1:${proxyPort}`;
    try {
      const result = await runChild(
        `
const good = await attempt('https://good.test:${port}/good');
const evil = await attempt('https://evil.test:${port}/evil');
const ip = await attempt('https://127.0.0.1:${port}/ip');
console.log(JSON.stringify({ good, evil, ip }));
`,
        {
          NODE_EXTRA_CA_CERTS: cert,
          // An https proxy in the environment must not see a CONNECT either.
          NODE_USE_ENV_PROXY: '1',
          HTTPS_PROXY: proxyUrl,
        },
      );
      expect(result['good']).toEqual({ status: 200, body: 'tls ok' });
      expect(result['evil']).toEqual({ error: 'ERR_TLS_CERT_ALTNAME_INVALID' });
      expect(result['ip']).toEqual({ error: 'ERR_TLS_CERT_ALTNAME_INVALID' });
      expect(hits).toEqual([`good.test:${port}/good`]);
      expect(proxy.seen).toEqual([]);
    } finally {
      await close(server);
      await close(proxy.server);
    }
  }, 30_000);
});
