/**
 * One-off repair of operations.date values that carry a timestamp (#773).
 */
import {
  normalizeOperationDates, renameMotorcycleIcon, clearStoredLocations, clearSecondaryLabels,
  markAutomaticOperations,
} from '../../drizzle/dataRepairs';

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  deleteAsync: jest.fn(async () => {}),
}));

describe('normalizeOperationDates', () => {
  it('trims timestamped dates to their day and records completion', async () => {
    const db = { runAsync: jest.fn(async () => ({ changes: 1 })) };

    await normalizeOperationDates(db);

    const [updateSql] = db.runAsync.mock.calls[0];
    expect(updateSql).toContain('UPDATE operations SET date = substr(date, 1, 10)');
    expect(updateSql).toContain('length(date) > 10');
    expect(db.runAsync.mock.calls[1][0]).toContain('post_migration_normalizeOperationDates_completed');
  });

  it('leaves the completion flag unset when the update fails, so it is retried', async () => {
    const db = { runAsync: jest.fn(async () => { throw new Error('locked'); }) };
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await normalizeOperationDates(db);

    expect(db.runAsync).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it('is registered with a migration every install has', () => {
    // The setup file stubs the migrations module; this reads the real one.
    const migrations = jest.requireActual('../../drizzle/migrations').default;
    expect(migrations.postMigrationHandlers.normalizeOperationDates).toBe(normalizeOperationDates);
    const tag = migrations.postMigrationTags.normalizeOperationDates;
    expect(migrations.journal.entries.some(entry => entry.tag === tag)).toBe(true);
  });
});

// The icon picker offered "motorcycle", which MaterialCommunityIcons does not
// have; categories saved with it rendered the missing-glyph box everywhere.
describe('renameMotorcycleIcon', () => {
  it('moves categories to the glyph that exists and records completion', async () => {
    const db = { runAsync: jest.fn(async () => ({ changes: 1 })) };

    await renameMotorcycleIcon(db);

    expect(db.runAsync.mock.calls[0][0]).toBe("UPDATE categories SET icon = 'motorbike' WHERE icon = 'motorcycle'");
    expect(db.runAsync.mock.calls[1][0]).toContain('post_migration_renameMotorcycleIcon_completed');
  });

  it('leaves the completion flag unset when the update fails, so it is retried', async () => {
    const db = { runAsync: jest.fn(async () => { throw new Error('locked'); }) };
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await renameMotorcycleIcon(db);

    expect(db.runAsync).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it('is registered with a migration every install has', () => {
    const migrations = jest.requireActual('../../drizzle/migrations').default;
    expect(migrations.postMigrationHandlers.renameMotorcycleIcon).toBe(renameMotorcycleIcon);
    const tag = migrations.postMigrationTags.renameMotorcycleIcon;
    expect(migrations.journal.entries.some(entry => entry.tag === tag)).toBe(true);
  });

  it('writes the completion flag the runner looks up for its registration key', async () => {
    // The runner checks post_migration_<key>_completed; a flag spelled any other
    // way would re-run the repair on every launch.
    const migrations = jest.requireActual('../../drizzle/migrations').default;
    const [key] = Object.entries(migrations.postMigrationHandlers)
      .find(([, handler]) => handler === renameMotorcycleIcon);
    const db = { runAsync: jest.fn(async () => ({ changes: 0 })) };

    await renameMotorcycleIcon(db);

    expect(db.runAsync.mock.calls[1][0]).toContain(`'post_migration_${key}_completed'`);
  });
});

// The location feature is gone; the coordinates it stored can no longer be seen
// or deleted from the app, so they are cleared rather than left behind.
describe('clearStoredLocations', () => {
  const FileSystem = require('expo-file-system/legacy');

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('nulls every stored coordinate, drops the preference and records completion', async () => {
    const db = { runAsync: jest.fn(async () => ({ changes: 1 })) };

    await clearStoredLocations(db);

    const sql = db.runAsync.mock.calls.map(([statement]) => statement);
    expect(sql[0]).toContain('UPDATE operations SET latitude = NULL, longitude = NULL');
    expect(sql[1]).toContain('UPDATE pending_notifications SET latitude = NULL, longitude = NULL');
    expect(sql[2]).toBe("DELETE FROM app_metadata WHERE key = 'attach_location'");
    expect(sql[3]).toContain('post_migration_clearStoredLocations_completed');
  });

  it('deletes the heatmap tile cache', async () => {
    const db = { runAsync: jest.fn(async () => ({ changes: 0 })) };

    await clearStoredLocations(db);

    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
      `${FileSystem.cacheDirectory}map-tiles/`,
      { idempotent: true },
    );
  });

  it('still records completion when the tile cache cannot be deleted', async () => {
    FileSystem.deleteAsync.mockRejectedValueOnce(new Error('io'));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const db = { runAsync: jest.fn(async () => ({ changes: 0 })) };

    await clearStoredLocations(db);

    expect(db.runAsync.mock.calls[3][0]).toContain('post_migration_clearStoredLocations_completed');
    warnSpy.mockRestore();
  });

  it('leaves the completion flag unset when a statement fails, so it is retried', async () => {
    const db = { runAsync: jest.fn(async () => { throw new Error('locked'); }) };
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await clearStoredLocations(db);

    expect(db.runAsync).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it('is registered with a migration every install has, under the key its flag names', async () => {
    const migrations = jest.requireActual('../../drizzle/migrations').default;
    const [key] = Object.entries(migrations.postMigrationHandlers)
      .find(([, handler]) => handler === clearStoredLocations);
    const tag = migrations.postMigrationTags[key];
    expect(migrations.journal.entries.some(entry => entry.tag === tag)).toBe(true);

    const db = { runAsync: jest.fn(async () => ({ changes: 0 })) };
    await clearStoredLocations(db);
    expect(db.runAsync.mock.calls[3][0]).toContain(`'post_migration_${key}_completed'`);
  });
});

// Penny 0.312.0 stored a review card's secondary labels on the merchant rule.
// They belong to one operation now, so the stored ones are cleared, along with
// the rules 0.312.0 created for them alone.
describe('clearSecondaryLabels', () => {
  it('drops rules that held only secondary labels, empties the column and records completion', async () => {
    const db = { runAsync: jest.fn(async () => ({ changes: 1 })) };

    await clearSecondaryLabels(db);

    const sql = db.runAsync.mock.calls.map(([statement]) => statement.replace(/\s+/g, ' '));
    expect(sql[0]).toContain('DELETE FROM notification_merchant_rules WHERE secondary_labels IS NOT NULL');
    // Anything else the rule binds keeps it alive.
    expect(sql[0]).toContain("(label_override IS NULL OR label_override = '')");
    expect(sql[0]).toContain('category_id IS NULL');
    expect(sql[0]).toContain('(skip_category IS NULL OR skip_category = 0)');
    expect(sql[1]).toBe('UPDATE notification_merchant_rules SET secondary_labels = NULL WHERE secondary_labels IS NOT NULL');
    expect(sql[2]).toContain('post_migration_clearSecondaryLabels_completed');
  });

  it('leaves the completion flag unset when a statement fails, so it is retried', async () => {
    const db = { runAsync: jest.fn(async () => { throw new Error('locked'); }) };
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await clearSecondaryLabels(db);

    expect(db.runAsync).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it('is registered with the migration that added the column', () => {
    // The setup file stubs the migrations module; this reads the real one.
    const migrations = jest.requireActual('../../drizzle/migrations').default;
    expect(migrations.postMigrationHandlers.clearSecondaryLabels).toBe(clearSecondaryLabels);
    expect(migrations.postMigrationTags.clearSecondaryLabels).toBe('0032_merchant_rule_secondary_labels');
    expect(migrations.journal.entries.some(entry => entry.tag === '0032_merchant_rule_secondary_labels')).toBe(true);
  });
});

// What it does to the operations: __tests__/services/OperationsDB.fromNotification.test.js.
describe('markAutomaticOperations', () => {
  it('leaves the completion flag unset when a statement fails, so it is retried', async () => {
    const db = {
      getFirstAsync: jest.fn(async () => null),
      getAllAsync: jest.fn(async () => []),
      runAsync: jest.fn(async () => { throw new Error('locked'); }),
    };
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await markAutomaticOperations(db);

    expect(db.runAsync).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it('is registered with the migration that added the column', () => {
    // The setup file stubs the migrations module; this reads the real one.
    const migrations = jest.requireActual('../../drizzle/migrations').default;
    expect(migrations.postMigrationHandlers.markAutomaticOperations).toBe(markAutomaticOperations);
    expect(migrations.postMigrationTags.markAutomaticOperations).toBe('0034_operation_from_notification');
    expect(migrations.journal.entries.some(entry => entry.tag === '0034_operation_from_notification')).toBe(true);
  });
});
