import {readFile,writeFile} from 'node:fs/promises';
// The versioned library sources, each loaded as its own built-in document (WP3-M01): swaml-2.0.swaml keeps
// its bytes and document URI, so 2.2 references, traces and sources are unchanged; the 3.0 packages are a
// separate document.
const source=await readFile(new URL('../libraries/swaml-2.0.swaml',import.meta.url),'utf8');
const source23=await readFile(new URL('../libraries/swaml-3.0.swaml',import.meta.url),'utf8');
await writeFile(new URL('../src/language/standard-library.ts',import.meta.url),'// Generated from libraries/swaml-2.0.swaml and libraries/swaml-3.0.swaml. Do not edit.\nexport const STANDARD_LIBRARY = '+JSON.stringify(source)+';\nexport const STANDARD_LIBRARY_3_0 = '+JSON.stringify(source23)+';\n');
// The kept 0.4 grammar that swaml migrate reads 0.4 sources with (src/migrate/edition-0-5.ts), the grammar of release 0.4.0
// (tag v0.4.0) byte for byte.
const grammar04=await readFile(new URL('../test/fixtures/compatibility-0-4/swaml-0.4.langium',import.meta.url),'utf8');
await writeFile(new URL('../src/migrate/grammar-0-4.ts',import.meta.url),'// Generated from test/fixtures/compatibility-0-4/swaml-0.4.langium. Do not edit.\nexport const GRAMMAR_0_4 = '+JSON.stringify(grammar04)+';\n');
