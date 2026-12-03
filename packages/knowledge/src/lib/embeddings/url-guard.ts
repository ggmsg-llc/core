// SPDX-License-Identifier: AGPL-3.0-only
import { classifyAddress } from '../net/address.js';
import {
  HostNotResolvedError,
  bareHost,
  resolveChecked,
  type AddressCheck,
  type Resolve,
} from '../net/pinned.js';
import { EmbeddingError, EmbeddingUrlDeniedError } from './errors.js';

/**
 * SSRF policy for the embeddings base URL (spec §6). The URL is set by an instance admin, so the
 * URL itself counts as the explicit allowlist that opens loopback and private networks (Ollama or
 * vLLM on the same host or in the LAN). Never allowed, whoever sets it: cloud metadata endpoints,
 * link-local, unspecified, multicast and reserved addresses. Public hosts need https, because the
 * texts and the API key travel to them.
 *
 * Requests are pinned to the checked address (`../net/pinned.ts`, VX-ADR-30): the check runs in
 * the socket's lookup, so DNS rebinding cannot move a request elsewhere. A proxy from the
 * environment is not used for these requests.
 */

/** Resolves every address of a name; injectable for tests. */
export type Lookup = Resolve;

/** The URL-level part of the policy, without DNS: scheme, credentials. */
export function parseBaseUrl(baseUrl: string): URL {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new EmbeddingUrlDeniedError('The embeddings base URL is not a URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new EmbeddingUrlDeniedError(
      `The embeddings base URL must use http or https, not ${url.protocol.replace(':', '')}.`,
    );
  }
  if (url.username || url.password) {
    throw new EmbeddingUrlDeniedError(
      'The embeddings base URL must not carry credentials: put the API key in VECTORA_EMBEDDINGS_API_KEY.',
    );
  }
  return url;
}

/** The address part of the policy for a parsed base URL. */
export function embeddingsAddressCheck(url: URL): AddressCheck {
  return (host, addresses) => {
    const classes = addresses.map(classifyAddress);
    if (classes.includes('denied')) {
      throw new EmbeddingUrlDeniedError(
        `The embeddings host ${host} resolves to a link-local, cloud metadata or reserved address, ` +
          'which is never allowed.',
      );
    }
    if (classes.includes('public') && url.protocol !== 'https:') {
      throw new EmbeddingUrlDeniedError(
        `The embeddings host ${host} is on a public network: use https. Plain http is allowed only ` +
          'for loopback and private networks.',
      );
    }
  };
}

/** A name that does not resolve: a network error the caller may retry, not a denial. */
export function unresolvedHostError(host: string): EmbeddingError {
  return new EmbeddingError(
    `Cannot resolve the embeddings host ${host}.`,
    'network',
  );
}

/**
 * Checks the base URL and every address its host resolves to now, e.g. to validate settings before
 * saving them. Requests do not rely on it: they check again on each connection. Returns the parsed
 * URL; throws `EmbeddingUrlDeniedError` with the reason. A name that does not resolve (or not
 * before `signal` fires) is a network error, which the caller may retry: in compose, a restarting
 * `ollama` container briefly has no DNS entry.
 */
export async function assertAllowedBaseUrl(
  baseUrl: string,
  lookup?: Lookup,
  signal?: AbortSignal,
): Promise<URL> {
  const url = parseBaseUrl(baseUrl);
  const host = bareHost(url);
  try {
    await resolveChecked(host, embeddingsAddressCheck(url), lookup, signal);
  } catch (error) {
    if (error instanceof HostNotResolvedError) throw unresolvedHostError(host);
    throw error;
  }
  return url;
}
