// SPDX-License-Identifier: AGPL-3.0-only
import { lookup as dnsLookup } from 'node:dns/promises';
import http, {
  type IncomingHttpHeaders,
  type IncomingMessage,
} from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';

/**
 * Outbound HTTP pinned to the checked address (VX-ADR-30, VX-65). The SSRF check runs inside the
 * socket's `lookup` hook: the addresses the check saw are the only ones the connection may use, so
 * a DNS answer that changes between a check and the request (DNS rebinding) cannot redirect it.
 * Shared by the embeddings adapter and URL ingest; each brings its own `AddressCheck`.
 *
 * Requests use a fresh agent (`agent: false`): no proxy from the environment (NODE_USE_ENV_PROXY,
 * HTTP(S)_PROXY) — a proxy resolves the name itself, which defeats pinning — and no socket reuse
 * between callers whose policies differ.
 */

export interface ResolvedAddress {
  address: string;
  family: number;
}

/** Every address of a name; injectable for tests. */
export type Resolve = (hostname: string) => Promise<ResolvedAddress[]>;

export const systemResolve: Resolve = (hostname) =>
  dnsLookup(hostname, { all: true, order: 'verbatim' });

/**
 * The caller's policy: gets every address a host resolved to (or the literal IP) and throws to
 * refuse the request. One denied address refuses the whole host: the connection could pick it.
 */
export type AddressCheck = (
  hostname: string,
  addresses: readonly string[],
) => void;

/** The name did not resolve (or resolved to nothing): a network error, worth a retry. */
export class HostNotResolvedError extends Error {
  readonly hostname: string;

  // No parameter properties in this file: the proxy and TLS specs load it with Node's own type
  // stripping, which does not support them.
  constructor(hostname: string) {
    super(`Cannot resolve ${hostname}.`);
    this.name = 'HostNotResolvedError';
    this.hostname = hostname;
  }
}

/** The response body is larger than the caller's limit; the connection is closed. */
export class ResponseTooLargeError extends Error {
  readonly limit: number;

  constructor(limit: number) {
    super(`The response is larger than ${limit} bytes.`);
    this.name = 'ResponseTooLargeError';
    this.limit = limit;
  }
}

/** `dns.lookup` takes no signal: stop waiting for it when the signal fires. */
function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason as Error);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error as Error);
      },
    );
  });
}

/** A URL host without the IPv6 brackets. */
export function bareHost(url: URL): string {
  return url.hostname.replace(/^\[(.*)\]$/, '$1');
}

/**
 * Resolves a host and runs the check over all its addresses; a literal IP is checked as is.
 * Throws `HostNotResolvedError`, the check's own error, or the signal's reason.
 */
export async function resolveChecked(
  hostname: string,
  check: AddressCheck,
  resolve: Resolve = systemResolve,
  signal?: AbortSignal,
): Promise<ResolvedAddress[]> {
  const family = isIP(hostname);
  if (family !== 0) {
    check(hostname, [hostname]);
    return [{ address: hostname, family }];
  }
  signal?.throwIfAborted();
  let addresses: ResolvedAddress[];
  try {
    addresses = await abortable(resolve(hostname), signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new HostNotResolvedError(hostname);
  }
  if (addresses.length === 0) throw new HostNotResolvedError(hostname);
  check(
    hostname,
    addresses.map((a) => a.address),
  );
  return addresses;
}

/**
 * A `lookup` for `net.connect` / `http.request`: resolves, checks, and hands the socket exactly the
 * checked addresses. Node calls it for every new connection to a host *name*, but never for a
 * literal IP: that is why it is not exported, and `pinnedRequest`, which checks literal IPs
 * itself, is the only way to use it.
 */
function pinnedLookup(
  check: AddressCheck,
  resolve: Resolve = systemResolve,
): LookupFunction {
  return (hostname, options, callback) => {
    resolveChecked(hostname, check, resolve).then(
      (all) => {
        const wanted =
          options.family === 4 || options.family === 6
            ? all.filter((a) => a.family === options.family)
            : all;
        const [first] = wanted;
        if (!first) {
          callback(
            new HostNotResolvedError(hostname) as NodeJS.ErrnoException,
            '',
          );
        } else if (options.all) {
          callback(null, wanted);
        } else {
          callback(null, first.address, first.family);
        }
      },
      (error: unknown) => callback(error as NodeJS.ErrnoException, ''),
    );
  };
}

export interface PinnedRequestInit {
  method: string;
  headers?: Record<string, string>;
  body?: string;
  check: AddressCheck;
  resolve?: Resolve;
  signal?: AbortSignal;
}

export interface PinnedResponse {
  status: number;
  headers: IncomingHttpHeaders;
  /** Reads the whole body, or throws `ResponseTooLargeError` past `limit` bytes. */
  readBody(limit: number): Promise<Buffer>;
  /** Drops the body and closes the connection (redirects, refused responses). */
  discard(): void;
}

function wrap(response: IncomingMessage): PinnedResponse {
  return {
    status: response.statusCode ?? 0,
    headers: response.headers,
    async readBody(limit) {
      if (Number(response.headers['content-length']) > limit) {
        response.destroy();
        throw new ResponseTooLargeError(limit);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of response) {
        const buffer = chunk as Buffer;
        size += buffer.byteLength;
        if (size > limit) {
          response.destroy();
          throw new ResponseTooLargeError(limit);
        }
        chunks.push(buffer);
      }
      return Buffer.concat(chunks);
    },
    discard() {
      response.destroy();
    },
  };
}

/**
 * One HTTP(S) request over a connection to a checked address. Redirects are never followed (the
 * caller sees 3xx and decides, checking the new URL again). TLS verifies the certificate against
 * the URL's host name, not the pinned IP. Throws `TypeError` for a request that cannot be built
 * (scheme, credentials in the URL, invalid header): a configuration error, not worth a retry.
 */
export async function pinnedRequest(
  url: URL,
  init: PinnedRequestInit,
): Promise<PinnedResponse> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TypeError(
      `Only http and https are supported, not ${url.protocol}`,
    );
  }
  // `http.request` would send user:password as a Basic Authorization header.
  if (url.username || url.password) {
    throw new TypeError('The URL must not carry credentials.');
  }
  init.signal?.throwIfAborted();
  // `net.connect` skips `lookup` for a literal IP: check it here.
  const host = bareHost(url);
  if (isIP(host)) init.check(host, [host]);

  const transport = url.protocol === 'https:' ? https : http;
  const headers = { ...init.headers };
  if (init.body !== undefined) {
    headers['content-length'] = String(Buffer.byteLength(init.body));
  }
  return new Promise<PinnedResponse>((resolve, reject) => {
    const request = transport.request(
      url,
      {
        method: init.method,
        headers,
        agent: false,
        lookup: pinnedLookup(init.check, init.resolve),
        signal: init.signal,
      },
      (response) => resolve(wrap(response)),
    );
    request.on('error', reject);
    request.end(init.body);
  });
}
