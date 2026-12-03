// SPDX-License-Identifier: AGPL-3.0-only
import { getMigrationPlans } from 'pg-boss';
import { splitMigrationPlan } from './queue.migrations.js';

describe('splitMigrationPlan', () => {
  it('separates the transaction from the CONCURRENTLY index builds of a real plan', () => {
    const plan = splitMigrationPlan(getMigrationPlans('pgboss', 45));
    expect(plan.transaction.trim().startsWith('BEGIN;')).toBe(true);
    expect(plan.transaction.trim().endsWith('COMMIT;')).toBe(true);
    expect(plan.transaction).not.toContain('CONCURRENTLY');
    expect(plan.concurrent.length).toBeGreaterThanOrEqual(3);
    for (const statement of plan.concurrent) {
      expect(statement).toMatch(/CREATE INDEX CONCURRENTLY IF NOT EXISTS/);
      expect(statement.trim().endsWith(';')).toBe(false);
      expect(statement.match(/CREATE /g)).toHaveLength(1);
    }
  });

  it('fans index builds out to partitioned queue tables', () => {
    const plain = splitMigrationPlan(getMigrationPlans('pgboss', 45));
    const partitioned = splitMigrationPlan(
      getMigrationPlans('pgboss', 45, {
        partitionTables: [
          { tableName: 'j0123456789abcdef', policy: 'standard' },
        ],
      }),
    );
    expect(partitioned.concurrent.length).toBeGreaterThan(
      plain.concurrent.length,
    );
    expect(partitioned.concurrent.join('\n')).toContain('j0123456789abcdef');
  });

  it('refuses anything unexpected after COMMIT', () => {
    expect(() =>
      splitMigrationPlan('BEGIN; SELECT 1; COMMIT;\nDROP TABLE x;'),
    ).toThrow('unexpected statement');
    expect(() => splitMigrationPlan('SELECT 1;')).toThrow('no COMMIT');
    expect(splitMigrationPlan('BEGIN; COMMIT;').concurrent).toEqual([]);
  });
});
