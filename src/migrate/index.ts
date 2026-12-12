/**
 * The migration of swa.ml 2.2, 3.2 and 0.4 sources to 0.5, as a package export (`@swaml/language/migrate`): migrateSource
 * rewrites the 2.2 state machines of one source with a given 2.2 parser, migrateFile does the whole migration of one file
 * as `swaml migrate` does (from 0.4 by default, from 3.2 with release guards, machines and refusals with locations),
 * migrationTools builds the kept 2.2 parser, migrateReleaseGuards rewrites when (g) release guards, migrateTo0_4 rewrites
 * one 3.2 source to 0.4 with the kept 3.2 parser (parser3_2), migrateTo0_5 moves the views of one 0.4 source out of it
 * as saved views with the kept 0.4 parser (parser0_4), sideFileWithViews merges saved views into the text of a diagram
 * side file, validateMigrated validates migrated texts as one workspace, preemptionNotes names the Cores where 0.5 can
 * preempt and 0.4 could not, spinningLoopNotes the loops of parallel parts that wait for a sibling part without letting it
 * run on a Task, and schedulingNotesOf gives both for texts read as one workspace (ADR 0031).
 */
export { migrateSource, type MachineReport, type MigrationResult, type Parse, type Identity } from './machines.js';
export { migrateTo0_4, parser3_2, type MigrationOptions, type Edition04Migration } from './edition-0-4.js';
export { migrateTo0_5, parser0_4, parse0_5, type Edition05Migration, type RemovedViewItem } from './edition-0-5.js';
export { sideFileWithViews, sideFilePath, SIDE_FILE_VERSION, type SideFileUpdate } from './side-file.js';
export { preemptionNotes, spinningLoopNotes, KEEP_0_4_ORDER, type PreemptionNote, type SpinningLoopNote } from './preemption.js';
export { lineEdits, migrateFile, migrateReleaseGuards, migrationTools, schedulingNotesOf, validateMigrated, type FileMigration, type MigrationEdit, type MigrationRefusal, type MigrationTools, type SourceEdition } from './tools.js';
