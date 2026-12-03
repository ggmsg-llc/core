// SPDX-License-Identifier: AGPL-3.0-only
import { EmbeddingError, EmbeddingUrlDeniedError } from './errors.js';
import type { Resolve } from '../net/pinned.js';
import { assertAllowedBaseUrl } from './url-guard.js';

const resolvesTo =
  (...addresses: string[]): Resolve =>
  async () =>
    addresses.map((address) => ({
      address,
      family: address.includes(':') ? 6 : 4,
    }));

describe('assertAllowedBaseUrl', () => {
  it.each([
    'http://127.0.0.1:11434',
    'http://[::1]:11434',
    'http://192.168.1.10:8000/v1',
    'http://10.1.2.3/v1',
    'https://api.example.com/v1',
  ])('allows %s', async (url) => {
    await expect(
      assertAllowedBaseUrl(url, resolvesTo('203.0.113.10')),
    ).resolves.toBeInstanceOf(URL);
  });

  it('allows http to a name that resolves to a private address (ollama in compose)', async () => {
    await expect(
      assertAllowedBaseUrl('http://ollama:11434', resolvesTo('172.18.0.3')),
    ).resolves.toBeInstanceOf(URL);
  });

  it.each([
    ['http://169.254.169.254/latest', /never allowed/],
    ['http://[fd00:ec2::254]/', /never allowed/],
    // The WHATWG parser normalizes decimal, octal and hex IPv4 forms.
    ['http://2852039166/', /never allowed/],
    ['http://0251.0376.0251.0376/', /never allowed/],
    ['http://0xa9fea9fe/', /never allowed/],
    ['http://[::ffff:169.254.169.254]/', /never allowed/],
    ['https://[::169.254.169.254]/', /never allowed/],
    ['https://[2002:a9fe:a9fe::]/', /never allowed/],
    ['http://0.0.0.0:11434', /never allowed/],
    ['http://8.8.8.8/v1', /use https/],
    ['ftp://127.0.0.1/', /http or https/],
    ['file:///etc/passwd', /http or https/],
    ['gopher://127.0.0.1:6379/', /http or https/],
    ['http://user:secret@127.0.0.1/', /must not carry credentials/],
    ['not a url', /not a URL/],
  ])('denies %s', async (url, message) => {
    const error = await assertAllowedBaseUrl(url, resolvesTo('8.8.8.8')).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EmbeddingUrlDeniedError);
    expect((error as Error).message).toMatch(message);
    expect((error as Error).message).not.toContain('secret');
  });

  it('denies a name that resolves to metadata, even over https', async () => {
    await expect(
      assertAllowedBaseUrl(
        'https://metadata.example.internal',
        resolvesTo('169.254.169.254'),
      ),
    ).rejects.toThrow(/never allowed/);
  });

  it('denies a name when any of its addresses is denied', async () => {
    await expect(
      assertAllowedBaseUrl(
        'https://mixed.example.com',
        resolvesTo('203.0.113.10', 'fe80::1'),
      ),
    ).rejects.toThrow(/never allowed/);
  });

  it('requires https when any address of a name is public', async () => {
    await expect(
      assertAllowedBaseUrl(
        'http://split.example.com',
        resolvesTo('10.0.0.1', '203.0.113.10'),
      ),
    ).rejects.toThrow(/use https/);
  });

  it('reports a name that does not resolve as a network error (retryable), not as denied', async () => {
    const failing: Resolve = async () => {
      throw new Error('ENOTFOUND');
    };
    const error = await assertAllowedBaseUrl(
      'http://nowhere.invalid',
      failing,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EmbeddingError);
    expect(error).not.toBeInstanceOf(EmbeddingUrlDeniedError);
    expect((error as EmbeddingError).code).toBe('network');
    expect((error as Error).message).toMatch(/Cannot resolve/);
  });

  it('stops waiting for a hanging lookup when the signal fires', async () => {
    const hanging: Resolve = () => new Promise(() => undefined);
    const started = Date.now();
    await expect(
      assertAllowedBaseUrl(
        'http://slow.example',
        hanging,
        AbortSignal.timeout(100),
      ),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('resolves localhost with the real resolver to loopback', async () => {
    await expect(
      assertAllowedBaseUrl('http://localhost:11434'),
    ).resolves.toBeInstanceOf(URL);
  });
});
