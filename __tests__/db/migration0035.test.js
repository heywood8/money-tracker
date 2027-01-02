import sql0035 from '../../drizzle/0035_pending_notification_detail_payee';

// jest.setup.js replaces drizzle/migrations with a stub for every other suite; the
// point here is that the real registration is complete.
const migrations = jest.requireActual('../../drizzle/migrations').default;

/** The column itself reaching an existing install is db.upgrade.test.js's job. */
describe('Migration 0035 — the payee a queued charge got from its details', () => {
  it('adds a nullable column and touches no data', () => {
    expect(sql0035).toContain('ALTER TABLE `pending_notifications` ADD COLUMN `detail_payee` text');
    expect(sql0035).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|NOT NULL)\b/i);
  });

  it('is registered under the tag of its file', () => {
    expect(migrations.migrations.m0035).toBe(sql0035);
    expect(migrations.journal.entries.find(e => e.idx === 35)?.tag).toBe('0035_pending_notification_detail_payee');
  });
});
