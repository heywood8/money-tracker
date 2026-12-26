/**
 * Migration 0034: which operations came from a bank notification
 *
 * Adds operations.from_notification: 1 when the operation was made from a bank
 * notification, whether the pipeline booked it on its own or the user confirmed
 * its review card. The lists mark such a row with a gold bolt on its icon
 * (NotificationBolt.js). Nothing else reads it: no total, chart or filter
 * depends on it.
 *
 * Nullable; existing rows default to 0.
 *
 * The second statement marks what was booked before the column existed. For its
 * duplicate check the pipeline keeps a list of the operations it booked, by id
 * (app_metadata, `bank_notifications_booked_ops`: the last 45 days, at most 500,
 * see duplicateOperations.js), so the bolts are there on the day of the update
 * and not only on what is booked after it. The ids are this database's own: a
 * restore, which renumbers operations, starts the list empty.
 *
 * A mark on a row is not worth a failed migration, which would roll the column
 * back too, so the UPDATE cannot fail whatever the preference holds: text that
 * is not JSON reads as an empty list, and an entry without an id as NULL.
 *
 * Append-only: never edit or revert an existing migration. This migration is also
 * registered in app/services/db.js (isSchemaComplete + detectAppliedMigrations),
 * otherwise existing installs would skip migrate() and never gain the column.
 */

const sql = `ALTER TABLE \`operations\` ADD COLUMN \`from_notification\` integer DEFAULT 0;--> statement-breakpoint
UPDATE \`operations\` SET \`from_notification\` = 1 WHERE \`id\` IN (
  SELECT json_extract(m.\`value\`, e.\`fullkey\` || '.id')
    FROM \`app_metadata\` m, json_each(CASE WHEN json_valid(m.\`value\`) THEN m.\`value\` ELSE '[]' END) e
    WHERE m.\`key\` = 'bank_notifications_booked_ops'
);`;

export default sql;
