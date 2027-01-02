// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import journal from './meta/_journal.json';
import m0000 from './0000_ambitious_meltdown.js';
import m0001 from './0001_modern_lester.js';
import m0002 from './0002_illegal_apocalypse.js';
import m0003, { postMigration as m0003PostMigration } from './0003_slow_grandmaster.js';
import m0004 from './0004_remove_exclude_from_forecast.js';
import m0005 from './0005_planned_operations.js';
import m0006 from './0006_add_original_balance.js';
import m0007 from './0007_add_enum_check_constraints.js';
import m0008 from './0008_soft_delete_accounts.js';
import m0009 from './0009_add_operation_location.js';
import m0010 from './0010_bank_notifications.js';
import m0011 from './0011_merchant_label_override.js';
import m0012 from './0012_account_auto_txn_rounding.js';
import m0013 from './0013_operation_exclude_from_avg.js';
import m0014 from './0014_account_rounding_mode.js';
import m0015 from './0015_account_show_in_main_menu.js';
import m0016 from './0016_merchant_rule_last_matched.js';
import m0017 from './0017_add_pending_notification_location.js';
import m0018 from './0018_budget_plans.js';
import m0019, { postMigration as m0019PostMigration } from './0019_recurring_plan_lines.js';
import m0020, { postMigration as m0020PostMigration } from './0020_plan_line_templates.js';
import m0021 from './0021_plan_line_categories.js';
import m0022 from './0022_plan_line_groups.js';
import m0023 from './0023_operation_exclude_from_charts.js';
import m0024 from './0024_plan_line_accounts.js';
import m0025 from './0025_notification_templates.js';
import m0026 from './0026_plan_line_effective_range.js';
import m0027 from './0027_pending_notification_force_added.js';
import m0028 from './0028_plan_line_labels.js';
import m0029 from './0029_dismissed_notifications.js';
import m0030 from './0030_operations_transfer_indexes.js';
import m0031 from './0031_merchant_rule_skip_category.js';
import m0032 from './0032_merchant_rule_secondary_labels.js';
import m0033 from './0033_operations_type_date_index.js';
import m0034 from './0034_operation_from_notification.js';
import m0035 from './0035_pending_notification_detail_payee.js';
import {
  normalizeOperationDates, renameMotorcycleIcon, clearStoredLocations, clearSecondaryLabels,
  markAutomaticOperations,
} from './dataRepairs.js';

export default {
  journal,
  migrations: {
    m0000,
    m0001,
    m0002,
    m0003,
    m0004,
    m0005,
    m0006,
    m0007,
    m0008,
    m0009,
    m0010,
    m0011,
    m0012,
    m0013,
    m0014,
    m0015,
    m0016,
    m0017,
    m0018,
    m0019,
    m0020,
    m0021,
    m0022,
    m0023,
    m0024,
    m0025,
    m0026,
    m0027,
    m0028,
    m0029,
    m0030,
    m0031,
    m0032,
    m0033,
    m0034,
    m0035,
  },
  postMigrationHandlers: {
    m0003: m0003PostMigration,
    m0019: m0019PostMigration,
    m0020: m0020PostMigration,
    // A data repair, not a schema change: keyed to 0030, which every current
    // install has, so it runs once (see drizzle/dataRepairs.js).
    normalizeOperationDates,
    renameMotorcycleIcon,
    clearStoredLocations,
    // Keyed to 0032, the migration that added the column it clears, so it runs
    // only where that column exists.
    clearSecondaryLabels,
    // Keyed to 0034 for the same reason.
    markAutomaticOperations,
  },
  // Explicit tag mapping for post-migration handlers to avoid fragile substring matching
  postMigrationTags: {
    m0003: '0003_slow_grandmaster',
    m0019: '0019_recurring_plan_lines',
    m0020: '0020_plan_line_templates',
    normalizeOperationDates: '0030_operations_transfer_indexes',
    renameMotorcycleIcon: '0030_operations_transfer_indexes',
    clearStoredLocations: '0030_operations_transfer_indexes',
    clearSecondaryLabels: '0032_merchant_rule_secondary_labels',
    markAutomaticOperations: '0034_operation_from_notification',
  },
};
  