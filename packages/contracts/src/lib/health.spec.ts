// SPDX-License-Identifier: Apache-2.0
import { HealthResponse } from './health.js';

describe('HealthResponse', () => {
  it('accepts a healthy response', () => {
    expect(HealthResponse.parse({ status: 'ok', version: '0.0.1' })).toEqual({
      status: 'ok',
      version: '0.0.1',
    });
  });

  it('rejects an unknown status', () => {
    expect(
      HealthResponse.safeParse({ status: 'down', version: '0.0.1' }).success,
    ).toBe(false);
  });
});
