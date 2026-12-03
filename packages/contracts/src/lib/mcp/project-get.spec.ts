// SPDX-License-Identifier: Apache-2.0
import { ProjectGetInput, ProjectGetOutput } from './project-get.js';
import { ApiTokenScope } from './scopes.js';

describe('project_get contract', () => {
  it('accepts a project id and rejects an empty or oversized one', () => {
    expect(ProjectGetInput.safeParse({ projectId: 'demo' }).success).toBe(true);
    expect(ProjectGetInput.safeParse({ projectId: '' }).success).toBe(false);
    expect(
      ProjectGetInput.safeParse({ projectId: 'x'.repeat(65) }).success,
    ).toBe(false);
    expect(ProjectGetInput.safeParse({}).success).toBe(false);
  });

  it('requires an ISO timestamp and a non-negative version in the output', () => {
    const project = {
      id: 'demo',
      key: 'DEMO',
      name: 'Demo',
      description: '',
      version: 1,
      updatedAt: '2026-12-01T00:00:00Z',
    };
    expect(ProjectGetOutput.safeParse({ project }).success).toBe(true);
    expect(
      ProjectGetOutput.safeParse({ project: { ...project, version: -1 } })
        .success,
    ).toBe(false);
    expect(
      ProjectGetOutput.safeParse({
        project: { ...project, updatedAt: 'yesterday' },
      }).success,
    ).toBe(false);
  });

  it('knows only the scopes the server implements', () => {
    expect(ApiTokenScope.safeParse('mcp:read').success).toBe(true);
    expect(ApiTokenScope.safeParse('mcp:write').success).toBe(false);
  });
});
