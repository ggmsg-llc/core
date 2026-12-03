// SPDX-License-Identifier: AGPL-3.0-only
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { classifyAddress } from './address.js';
import {
  HostNotResolvedError,
  ResponseTooLargeError,
  pinnedRequest,
  resolveChecked,
  type AddressCheck,
  type Resolve,
} from './pinned.js';

class Denied extends Error {}

/** The URL-ingest default (spec §6): public only. */
const publicOnly: AddressCheck = (host, addresses) => {
  if (addresses.some((a) => classifyAddress(a) !== 'public')) {
    throw new Denied(`${host} is not public`);
  }
};

/** The embeddings default: anything but denied (the admin's URL opens private networks). */
const notDenied: AddressCheck = (host, addresses) => {
  if (addresses.some((a) => classifyAddress(a) === 'denied')) {
    throw new Denied(`${host} is denied`);
  }
};

const family = (address: string) => (address.includes(':') ? 6 : 4);

/** A resolver that gives the next scripted answer on each call, like a rebinding DNS server. */
function scripted(...answers: string[][]): Resolve & { calls: string[] } {
  const calls: string[] = [];
  const resolve = async (hostname: string) => {
    calls.push(hostname);
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    return (answer ?? []).map((address) => ({
      address,
      family: family(address),
    }));
  };
  return Object.assign(resolve, { calls });
}

describe('pinnedRequest', () => {
  let server: Server;
  let port: number;
  let hits: string[];
  let reply: (path: string) => {
    status: number;
    body?: string;
    location?: string;
  };

  beforeEach(async () => {
    hits = [];
    reply = () => ({ status: 200, body: 'ok' });
    server = createServer((req, res) => {
      hits.push(req.url ?? '');
      const { status, body, location } = reply(req.url ?? '');
      if (location) res.setHeader('location', location);
      res.writeHead(status).end(body);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('connects to the address the check saw, not to what the name means elsewhere', async () => {
    // "pinned.test" does not exist in real DNS: only the checked answer can lead to the server.
    const resolve = scripted(['127.0.0.1']);
    const response = await pinnedRequest(
      new URL(`http://pinned.test:${port}/x`),
      { method: 'GET', check: notDenied, resolve },
    );
    expect(response.status).toBe(200);
    expect((await response.readBody(100)).toString()).toBe('ok');
    expect(hits).toEqual(['/x']);
    // One resolution, used for both the check and the connection.
    expect(resolve.calls).toEqual(['pinned.test']);
  });

  it.each([['127.0.0.1'], ['169.254.169.254']])(
    'DNS rebinding: public at check time, %s at request time — no request reaches it',
    async (rebound) => {
      const resolve = scripted(['203.0.113.10'], [rebound]);
      const url = new URL(`http://rebind.test:${port}/`);
      // An earlier check (a settings form, the old check-then-fetch) saw a public address …
      await expect(
        resolveChecked('rebind.test', publicOnly, resolve),
      ).resolves.toHaveLength(1);
      // … and the request checks the answer its own connection would use.
      await expect(
        pinnedRequest(url, { method: 'GET', check: publicOnly, resolve }),
      ).rejects.toBeInstanceOf(Denied);
      expect(hits).toEqual([]);
    },
  );

  it('refuses the host when any of its addresses is refused', async () => {
    const resolve = scripted(['127.0.0.1', '169.254.169.254']);
    await expect(
      pinnedRequest(new URL(`http://mixed.test:${port}/`), {
        method: 'GET',
        check: notDenied,
        resolve,
      }),
    ).rejects.toBeInstanceOf(Denied);
    expect(hits).toEqual([]);
  });

  it('checks a literal IP, which never goes through DNS', async () => {
    await expect(
      pinnedRequest(new URL(`http://127.0.0.1:${port}/`), {
        method: 'GET',
        check: publicOnly,
      }),
    ).rejects.toBeInstanceOf(Denied);
    await expect(
      pinnedRequest(new URL(`http://[::ffff:169.254.169.254]:${port}/`), {
        method: 'GET',
        check: notDenied,
      }),
    ).rejects.toBeInstanceOf(Denied);
    expect(hits).toEqual([]);
  });

  it('reports a name that does not resolve as HostNotResolvedError', async () => {
    const failing: Resolve = async () => {
      throw new Error('ENOTFOUND');
    };
    const error = await pinnedRequest(new URL(`http://nowhere.test:${port}/`), {
      method: 'GET',
      check: notDenied,
      resolve: failing,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HostNotResolvedError);
    expect((error as HostNotResolvedError).hostname).toBe('nowhere.test');

    const empty = await pinnedRequest(new URL(`http://empty.test:${port}/`), {
      method: 'GET',
      check: notDenied,
      resolve: scripted([]),
    }).catch((e: unknown) => e);
    expect(empty).toBeInstanceOf(HostNotResolvedError);
  });

  it('does not follow a redirect: the caller gets the 3xx', async () => {
    reply = () => ({
      status: 302,
      location: 'http://169.254.169.254/latest/meta-data/',
    });
    const response = await pinnedRequest(new URL(`http://127.0.0.1:${port}/`), {
      method: 'GET',
      check: notDenied,
    });
    expect(response.status).toBe(302);
    expect(response.headers.location).toMatch(/169\.254/);
    response.discard();
    expect(hits).toEqual(['/']);
  });

  it('sends the body and stops reading past the limit', async () => {
    reply = () => ({ status: 200, body: 'x'.repeat(5_000) });
    const response = await pinnedRequest(new URL(`http://127.0.0.1:${port}/`), {
      method: 'POST',
      body: '{"a":1}',
      check: notDenied,
    });
    await expect(response.readBody(1_000)).rejects.toBeInstanceOf(
      ResponseTooLargeError,
    );
  });

  it('stops when the signal fires during a hanging lookup', async () => {
    const hanging: Resolve = () => new Promise(() => undefined);
    const started = Date.now();
    await expect(
      pinnedRequest(new URL(`http://slow.test:${port}/`), {
        method: 'GET',
        check: notDenied,
        resolve: hanging,
        signal: AbortSignal.timeout(100),
      }),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(hits).toEqual([]);
  });

  it('stops reading a body that stalls halfway when the signal fires', async () => {
    server.removeAllListeners('request');
    server.on('request', (_req, res) => {
      hits.push('stall');
      res.writeHead(200, { 'content-length': '1000' });
      res.write('x'.repeat(10)); // … and never the rest
    });
    const started = Date.now();
    const response = await pinnedRequest(new URL(`http://127.0.0.1:${port}/`), {
      method: 'GET',
      check: notDenied,
      signal: AbortSignal.timeout(200),
    });
    await expect(response.readBody(10_000)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
    server.closeAllConnections();
  });

  it('refuses credentials in the URL, which would become a Basic Authorization header', async () => {
    await expect(
      pinnedRequest(new URL(`http://user:secret@127.0.0.1:${port}/`), {
        method: 'GET',
        check: notDenied,
      }),
    ).rejects.toThrow(/must not carry credentials/);
    expect(hits).toEqual([]);
  });

  it('reports a request that cannot be built as a TypeError naming the header, not its value', async () => {
    const error = await pinnedRequest(new URL(`http://127.0.0.1:${port}/`), {
      method: 'GET',
      headers: { authorization: 'Bearer fake-SECRET\r\nX-Injected: 1' },
      check: notDenied,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).not.toContain('SECRET');
    expect(hits).toEqual([]);
  });

  it('refuses schemes other than http and https', async () => {
    await expect(
      pinnedRequest(new URL('file:///etc/passwd'), {
        method: 'GET',
        check: notDenied,
      }),
    ).rejects.toThrow(/Only http and https/);
  });
});
