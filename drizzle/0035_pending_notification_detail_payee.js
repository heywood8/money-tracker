/**
 * Migration 0035: the payee a queued charge got from its details
 *
 * Adds pending_notifications.detail_payee. Some charges name nobody (a direct debit
 * through the bank's gateway), and a second notification says who was paid; that name
 * is kept here, next to `merchant`, which stays what the charge itself said. Set means
 * the charge was paired (see app/services/notifications/chargeDetails.js): the card
 * shows this payee and can bind a category to it.
 *
 * Nullable, no default: NULL for every charge that names its payee itself.
 *
 * Append-only: never edit or revert an existing migration. This migration is also
 * registered in app/services/db.js (isSchemaComplete + detectAppliedMigrations),
 * otherwise existing installs would skip migrate() and never gain the column.
 */

const sql = `ALTER TABLE \`pending_notifications\` ADD COLUMN \`detail_payee\` text;`;

export default sql;
