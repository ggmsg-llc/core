// SPDX-License-Identifier: AGPL-3.0-only
import { classifyAddress } from './address.js';

describe('classifyAddress', () => {
  it.each([
    // Cloud metadata and link-local: never.
    ['169.254.169.254', 'denied'],
    ['169.254.0.1', 'denied'],
    ['fe80::1', 'denied'],
    ['fd00:ec2::254', 'denied'],
    ['100.100.100.200', 'denied'],
    ['168.63.129.16', 'denied'],
    // IPv4 smuggled in IPv6.
    ['::ffff:169.254.169.254', 'denied'],
    ['::ffff:a9fe:a9fe', 'denied'],
    ['64:ff9b::169.254.169.254', 'denied'],
    ['::ffff:127.0.0.1', 'private'],
    // IPv4-compatible, SIIT, 6to4: decoded and judged as the IPv4 inside.
    ['::a9fe:a9fe', 'denied'],
    ['::169.254.169.254', 'denied'],
    ['::7f00:1', 'private'],
    ['::ffff:0:a9fe:a9fe', 'denied'],
    ['2002:a9fe:a9fe::', 'denied'],
    ['2002:a9fe:a9fe:1::5', 'denied'],
    ['2002:0808:0808::1', 'public'],
    // A private IPv4 behind 6to4 or NAT64 crosses a relay: https only.
    ['2002:0a00:0001::1', 'public'],
    ['64:ff9b::10.0.0.1', 'public'],
    // Teredo and local-use NAT64: the IPv4 behind them is not checkable.
    ['2001:0:4136:e378::1', 'denied'],
    ['64:ff9b:1::a9fe:a9fe', 'denied'],
    // Deprecated site-local; IETF protocol assignments (old Oracle Cloud metadata).
    ['fec0::1', 'denied'],
    ['192.0.0.192', 'denied'],
    // 2001:db8::/32 is documentation, not Teredo (2001::/32): public, so https only.
    ['2001:db8::1', 'public'],
    // Unspecified, multicast, reserved, broadcast.
    ['0.0.0.0', 'denied'],
    ['::', 'denied'],
    ['224.0.0.1', 'denied'],
    ['ff02::1', 'denied'],
    ['255.255.255.255', 'denied'],
    ['240.0.0.1', 'denied'],
    // Loopback and private: only by an explicit allowlist.
    ['127.0.0.1', 'private'],
    ['127.1.2.3', 'private'],
    ['::1', 'private'],
    ['10.0.0.5', 'private'],
    ['172.16.0.1', 'private'],
    ['172.31.255.255', 'private'],
    ['192.168.1.20', 'private'],
    ['100.64.0.1', 'private'],
    ['fd12:3456::1', 'private'],
    // Public.
    ['172.32.0.1', 'public'],
    ['8.8.8.8', 'public'],
    ['2001:4860:4860::8888', 'public'],
    // Not an address.
    ['not-an-ip', 'denied'],
  ])('%s → %s', (address, expected) => {
    expect(classifyAddress(address)).toBe(expected);
  });
});
