// SPDX-License-Identifier: AGPL-3.0-only
import { authz } from './authz.js';

describe('authz', () => {
  it('should work', () => {
    expect(authz()).toEqual('authz');
  });
});
