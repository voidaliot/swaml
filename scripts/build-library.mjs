import {readFile,writeFile} from 'node:fs/promises';
// Keep the two built-in documents, their source ranges and trace identities
// stable even when the names of the source files change (WP3-M01).
const foundation=await readFile(new URL('../libraries/foundation.swaml',import.meta.url),'utf8');
const runtime=await readFile(new URL('../libraries/runtime.swaml',import.meta.url),'utf8');
await writeFile(new URL('../src/language/standard-library.ts',import.meta.url),'// Generated from libraries/foundation.swaml and libraries/runtime.swaml. Do not edit.\nexport const STANDARD_LIBRARY = '+JSON.stringify(foundation)+';\nexport const STANDARD_LIBRARY_3_0 = '+JSON.stringify(runtime)+';\n');
// The kept 0.4 grammar that swaml migrate reads 0.4 sources with (src/migrate/edition-0-5.ts), the grammar of release 0.4.0
// (tag v0.4.0) byte for byte.
const grammar04=await readFile(new URL('../test/fixtures/compatibility-0-4/swaml-0.4.langium',import.meta.url),'utf8');
await writeFile(new URL('../src/migrate/grammar-0-4.ts',import.meta.url),'// Generated from test/fixtures/compatibility-0-4/swaml-0.4.langium. Do not edit.\nexport const GRAMMAR_0_4 = '+JSON.stringify(grammar04)+';\n');
