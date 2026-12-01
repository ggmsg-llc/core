import { authz } from './authz.js';

describe('authz', () => {
  it('should work', () => {
    expect(authz()).toEqual('authz');
  });
});
