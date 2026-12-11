/**
 * The migration of swa.ml 2.2 and 3.2 sources to 0.4, as a package export (`@swaml/language/migrate`): migrateSource rewrites the
 * 2.2 state machines of one source with a given 2.2 parser, migrateFile does the whole migration of one file as
 * `swaml migrate` does (release guards, machines, refusals with locations), migrationTools builds the kept 2.2 parser,
 * migrateReleaseGuards rewrites when (g) release guards, migrateTo0_4 rewrites one 3.2 source to 0.4 with the kept 3.2
 * parser (parser3_2), and validateMigrated validates migrated texts as one workspace.
 */
export { migrateSource, type MachineReport, type MigrationResult, type Parse, type Identity } from './machines.js';
export { migrateTo0_4, parser3_2, parse0_4, type MigrationOptions, type Edition04Migration } from './edition-0-4.js';
export { lineEdits, migrateFile, migrateReleaseGuards, migrationTools, validateMigrated, type FileMigration, type MigrationEdit, type MigrationRefusal, type MigrationTools } from './tools.js';
