// SPDX-License-Identifier: AGPL-3.0-only
import { agentProtocol } from './agent-protocol.js';

describe('agentProtocol', () => {
  it('should work', () => {
    expect(agentProtocol()).toEqual('agent-protocol');
  });
});
