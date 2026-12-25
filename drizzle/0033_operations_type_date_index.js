/**
 * Migration 0033: Index operations by (type, date), in place of type alone
 *
 * Nearly every aggregate over the ledger asks for one type inside a date window:
 * the actuals of each budget line, the month's donuts, the income of a month, the
 * categories used lately. With `type` and `date` indexed separately the planner
 * took `idx_operations_type`, so a query about one month read every expense ever
 * booked. A budget month runs about thirty of those.
 *
 * `idx_operations_type` goes: it is a prefix of the new index, which answers
 * everything the old one did.
 *
 * Only indexes change, no data is touched, and re-running is a no-op.
 *
 * Append-only: never edit or revert an existing migration. This migration is also
 * registered in app/services/db.js (isSchemaComplete + detectAppliedMigrations),
 * otherwise existing installs would skip migrate() and never gain the index.
 */

const sql = `CREATE INDEX IF NOT EXISTS \`idx_operations_type_date\` ON \`operations\` (\`type\`,\`date\`);--> statement-breakpoint
DROP INDEX IF EXISTS \`idx_operations_type\``;

export default sql;
