// swa.ml 0.5 (issue #79, ADR 0030, VEW-*): views leave the language. A 0.4 view, view def or import of Swaml::Views is one
// SW2000 error naming swaml migrate; view, include, recursive, where, name, kind and path are ordinary names; a saved view
// of the editor's diagram side file (spec/saved-view.schema.json) is read and selected by the non-normative helper of the
// language package; swaml migrate moves the views of a 0.4 source into the side file of that source (VEW-M01 to VEW-M03).
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, valid } from './helpers.js';
import { isBasicName, formatName, reservedWords, RETIRED_IN_0_5, CONTEXTUAL_RETIRED_IN_0_5 } from '../../src/language/names.js';
import { REMOVED_FORM_HINT } from '../../src/language/swaml-document-builder.js';
import { parseViewFilter, readSavedViews, selectView, viewProblems, ViewFilterError, SAVED_VIEW_SCHEMA, type SavedView } from '../../src/language/presentation.js';
import { migrateFile, migrateTo0_5, sideFilePath, sideFileWithViews, SIDE_FILE_VERSION } from '../../src/migrate/index.js';
import { SIDE_FILE_FOLDER, SIDE_FILE_ROOT_MARKERS } from '../../src/migrate/side-file.js';
import { sideFileRoot } from '../../src/cli/migrate.js';
const test = (name: string, fn: () => unknown) => nodeTest(name, async () => { await fn(); });
const main = fileURLToPath(new URL('../../src/cli/main.js', import.meta.url));

const old04 = `package Door {
  import Swaml::Views;
  component def Lock { attribute locked: bool = false; operation lock() { locked = true; } }
  component Demo { component front: Lock; component 'rear door': Lock; }
  // The overview of the door.
  view overview: General of Demo;
  view locks: Flow {
    /** Every lock operation. */
    include Demo recursive where kind == "operation" and not (name == "unlock");
    include Demo.'rear door';
  }
}
`;

// ---------------------------------------------------------------- VEW-D01: 0.4 view forms are SW2000

test('VEW-D01: a 0.4 view, a view with include clauses and a view def are each one SW2000 naming swaml migrate', async () => {
    const r = await parse(old04.replace('  import Swaml::Views;\n', '') + 'package More { view def Custom; }');
    const removed = r.errors.filter(d => (d.data as { removedForm?: string } | undefined)?.removedForm);
    assert.deepEqual(removed.map(d => [d.code, (d.data as { removedForm: string }).removedForm, d.range.start.line + 1]), [['SW2000', 'view', 5], ['SW2000', 'view', 6], ['SW2000', 'view', 12]]);
    assert.ok(removed.every(d => String(d.message).startsWith('A view is 0.4 syntax: 0.5 keeps views in the editor\'s diagram side file') && String(d.message).endsWith(REMOVED_FORM_HINT)));
    // The removed-form errors replace the parser's own errors.
    assert.deepEqual(r.errors.filter(d => !(d.data as { removedForm?: string } | undefined)?.removedForm).map(d => d.message), []);
});
test('VEW-D01: import Swaml::Views alone is one SW2000 naming swaml migrate, in place of the unknown-package error', async () => {
    const r = await parse('package Door {\n  import Swaml::Views;\n  component Demo { }\n}');
    assert.deepEqual(r.errors.map(d => [d.code, (d.data as { removedForm?: string } | undefined)?.removedForm, d.range.start.line + 1, String(d.message)]),
        [['SW2000', 'viewImport', 2, 'import Swaml::Views is 0.4 syntax: 0.5 has no view definitions, since views are kept in the editor\'s diagram side file.' + REMOVED_FORM_HINT]]);
    // Any other unknown package keeps its own error.
    assert.deepEqual((await parse('package Door { import Swaml::Viewz; }')).errors.map(d => d.message), ['Unknown imported package Swaml::Viewz.']);
});
test('VEW-G01: view and the other view words are ordinary names in every position and never get the removed-form error', async () => {
    const r = await valid(`package view::include {
  enum kind { view, include, recursive, where, name, path }
  datatype where { view: int; name: string; kind: kind; path: int; }
  port def recursive { provides event view(include: int); }
  operation def path(view: int) returns int { var where: int = view; return where; }
  component def include {
    optional port view: recursive;
    attribute name: string = "view";
    attribute where: where = { view = 1; name = "n"; kind = kind.view; path = 2; };
    operation run() { var include: int = path(3); send view.view(include); }
    schedule { on start run(); }
  }
  component view { component kind: include; }
}
package view { component name { } }`);
    assert.deepEqual(r.errors, []);
    for (const word of [...RETIRED_IN_0_5, ...CONTEXTUAL_RETIRED_IN_0_5]) {
        assert.ok(isBasicName(word) && !reservedWords().has(word), word);
        assert.equal(formatName(word), word);
    }
    // In a 0.4 workspace include, recursive and where still need quotes.
    for (const word of RETIRED_IN_0_5)
        assert.equal(formatName(word, '0.4'), `'${word}'`);
});

// ---------------------------------------------------------------- the saved-view helper (non-normative, chapter 4.3)

test('VEW-H01: a where filter parses with or loosest, then and, then not, and string escapes; errors name their offset', () => {
    assert.deepEqual(parseViewFilter('kind == "a" or not name != "b\\"c" and path == "x\\\\y"'), { kind: 'or', left: { kind: 'compare', field: 'kind', operator: '==', value: 'a' },
        right: { kind: 'and', left: { kind: 'not', operand: { kind: 'compare', field: 'name', operator: '!=', value: 'b"c' } }, right: { kind: 'compare', field: 'path', operator: '==', value: 'x\\y' } } });
    for (const [text, offset] of [['kind = "a"', 5], ['name == ', 8], ['(kind == "a"', 12], ['size == "1"', 0], ['kind == "a" kind', 12], ['kind == "a', 8]] as const) {
        assert.throws(() => parseViewFilter(text), (e: unknown) => e instanceof ViewFilterError && e.offset === offset, text);
    }
});
test('VEW-H02: readSavedViews keeps the views of its schema and names every other entry without guessing', () => {
    const good = { schema: SAVED_VIEW_SCHEMA, package: 'P', name: 'v', kind: 'General', of: 'Demo' };
    const r = readSavedViews([good, { ...good, schema: 'swaml-saved-view/2' }, 3, { ...good, name: '' }, { ...good, extra: 1 }, { ...good, include: [{ path: 'A', recursive: 'yes' }] }]);
    assert.deepEqual(r.views, [good]);
    assert.deepEqual(r.problems, ['views[1] has schema "swaml-saved-view/2", not swaml-saved-view/1; it is left as it is.', 'views[2] is not a JSON object.', 'views[3] needs a package, a name and a kind.',
        'views[4] has properties that swaml-saved-view/1 does not define: extra.', 'views[5]: include is an array of selections, each a path with an optional recursive (true or false) and where (a filter text).']);
    assert.deepEqual(readSavedViews(undefined), { views: [], problems: [] });
    assert.deepEqual(readSavedViews({}).problems, ['The views of a diagram side file are a JSON array.']);
});
test('VEW-H03: a saved view selects through the package scope, its imports and package names; problems are sentences', async () => {
    const r = await valid('package Lib { component def Lock { operation lock() { } } component shared: Lock; } package Door { import Lib; component Demo { component front: Lib::Lock; } }');
    const view = (v: Partial<SavedView>): SavedView => ({ package: 'Door', name: 'v', kind: 'General', ...v });
    assert.deepEqual(selectView(view({ include: [{ path: 'shared' }, { path: 'Demo', recursive: true, where: 'kind == "operation"' }] }), [r.model]).map(s => s.path), ['Lib::shared', 'Door::Demo.front.lock']);
    assert.deepEqual(selectView(view({ of: 'Lib' }), [r.model]).map(s => s.path), ['Lib']);
    assert.deepEqual(viewProblems(view({ kind: 'Board' as SavedView['kind'], of: 'Demo' }), [r.model]), ['Unknown view kind Board: a view is one of General, Interconnect, Case, Sequence, Grid, Flow, Timing.']);
    assert.deepEqual(viewProblems(view({ package: 'Nope', of: 'Demo' }), [r.model]).slice(0, 1), ['Unknown package Nope.']);
    assert.deepEqual(viewProblems(view({}), [r.model]).slice(0, 1), ['A view needs one subject (of) or at least one include clause.']);
    assert.deepEqual(viewProblems(view({ of: 'Demo', include: [{ path: 'Demo' }] }), [r.model]), ['A view has either one subject (of) or include clauses, not both.']);
    assert.deepEqual(viewProblems(view({ include: [{ path: 'Demo', where: 'kind ==' }] }), [r.model]), ['The filter of Demo does not parse: Expected a string after the comparison in a filter.']);
});

// ---------------------------------------------------------------- VEW-M01: 0.4 to 0.5

test('VEW-M01 (review G2): a comment inside a where filter leaves the filter text, which selects what the filter without it selects', async () => {
    const lines = (filter: string) => old04.replace('where kind == "operation" and not (name == "unlock");', `where ${filter};`);
    const plain = await migrateTo0_5(lines('kind == "operation" or kind == "port"'));
    const line = await migrateTo0_5(lines('kind == "operation" // ops\n      or kind == "port"'));
    const block = await migrateTo0_5(lines('kind == /* the operations */ "operation" or /* and */\n kind == "port"'));
    const where = (m: typeof plain) => m.views[1].include![0].where;
    assert.equal(where(plain), 'kind == "operation" or kind == "port"');
    assert.equal(where(line), 'kind == "operation" or kind == "port"');
    assert.equal(where(block), 'kind == "operation" or kind == "port"');
    const r = await valid(plain.text);
    const selected = (m: typeof plain) => selectView(m.views[1], [r.model]).map(x => x.path);
    assert.ok(selected(plain).length > 0);
    assert.deepEqual(selected(line), selected(plain));
    assert.deepEqual(selected(block), selected(plain));
    const problems = viewProblems(plain.views[1], [r.model]);
    assert.ok(!problems.some(p => /filter|Unexpected/u.test(p)), problems.join('; '));
    assert.deepEqual([viewProblems(line.views[1], [r.model]), viewProblems(block.views[1], [r.model])], [problems, problems]);
    // Layout on one line is kept as written.
    assert.equal(where(await migrateTo0_5(lines('(kind  ==  "operation")'))), '(kind  ==  "operation")');
});
test('VEW-M01: migrateTo0_5 removes the views and the import, keeps comments and layout, and returns saved views', async () => {
    const m = await migrateTo0_5(old04);
    assert.equal(m.text, `package Door {
  component def Lock { attribute locked: bool = false; operation lock() { locked = true; } }
  component Demo { component front: Lock; component 'rear door': Lock; }
  // The overview of the door.
}
`);
    assert.deepEqual(m.views, [
        { schema: SAVED_VIEW_SCHEMA, package: 'Door', name: 'overview', kind: 'General', of: 'Demo' },
        { schema: SAVED_VIEW_SCHEMA, package: 'Door', name: 'locks', kind: 'Flow', include: [{ path: 'Demo', recursive: true, where: 'kind == "operation" and not (name == "unlock")' }, { path: 'Demo.rear door' }], documentation: 'Every lock operation.' }]);
    assert.deepEqual(m.removed.map(x => [x.kind, x.name ?? '']), [['import', ''], ['view', 'overview'], ['view', 'locks']]);
    // A view's own documentation leaves with it; a comment before it stays in the source.
    // An offset of the migrated text maps to the source; one at a removal maps to the text after the removed text.
    const at = m.text.indexOf('component Demo');
    assert.equal(m.toSource(at), old04.indexOf('component Demo'));
    assert.equal(m.toSource(m.text.indexOf('}\n', m.text.indexOf('door.'))), old04.lastIndexOf('}\n'));
    // The saved views select in 0.5 exactly what the views selected in 0.4.
    const r = await valid(m.text);
    assert.deepEqual(m.views.map(v => selectView(v, [r.model]).map(s => s.path)), [['Door::Demo'], ['Door::Demo.front.lock', 'Door::Demo.rear door.lock', 'Door::Demo.rear door']]);
});
test('VEW-M02: migrateFile reads 0.4 by default, 3.2 when the file parses only as 3.2, and refuses 3.2 with from 0.4', async () => {
    const current = await migrateFile('package P { component Demo { } }');
    assert.deepEqual([current.current, current.text], [true, undefined]);
    const v04 = await migrateFile(old04);
    assert.deepEqual([v04.edition, v04.views?.length, v04.removedViews?.map(x => [x.kind, x.line])], ['0.4', 2, [['import', 2], ['view', 6], ['view', 7]]]);
    // A 3.2 source with a view goes to 0.4 and then to 0.5 in one run.
    const old32 = 'package P {\n  import Swaml::Views;\n  component Demo { attribute r: R = record R { v = 1; }; }\n  datatype R { v: int; }\n  view o: General of Demo;\n}\n';
    const both = await migrateFile(old32);
    assert.deepEqual([both.edition, both.forms?.map(f => f.form), both.views?.map(v => v.name), both.text], ['3.2', ['record'], ['o'], 'package P {\n  component Demo { attribute r: R = { v = 1; }; }\n  datatype R { v: int; }\n}\n']);
    assert.deepEqual((await migrateFile(old32, [], '3.2')).views?.map(v => v.name), ['o']);
    const refused = await migrateFile(old32, [], '0.4');
    assert.match(refused.refused[0].reason, /^syntax error that the 0\.4 grammar reports: /u);
    assert.equal(refused.refused[0].line, 3);
    // A migrated text that does not validate is reported at positions of the file.
    const mapped = await migrateFile('package P {\n  import Swaml::Views;\n  component Demo { attribute n: int = 0; }\n  view o: General of Demo;\n}\n');
    assert.deepEqual([mapped.sourceAt!(2, 3), mapped.sourceAt!(3, 1)], [{ line: 3, column: 3 }, { line: 5, column: 1 }]);
});

// ---------------------------------------------------------------- VEW-M03: the side file

test('VEW-M03: a new side file is version 13 with the editor\'s defaults; the path follows the source path', () => {
    const view: SavedView = { package: 'P', name: 'o', kind: 'General', of: 'Demo' };
    const made = sideFileWithViews(undefined, [view]);
    assert.ok(made.ok);
    assert.deepEqual(JSON.parse(made.text), { version: SIDE_FILE_VERSION, structuredDefaults: 'inherited', anchors: {}, views: [{ ...view, schema: SAVED_VIEW_SCHEMA }] });
    assert.ok(made.text.endsWith('}\n') && made.created);
    assert.equal(sideFilePath('examples\\door.swaml'), `${SIDE_FILE_FOLDER}/examples/door.swaml.json`);
});
test('VEW-M03: version 12 becomes 13, older or missing versions are kept, newer files and broken JSON are refused, other keys kept', () => {
    const view: SavedView = { package: 'P', name: 'o', kind: 'General', of: 'Demo' };
    const merge = (file: unknown) => sideFileWithViews(typeof file === 'string' ? file : JSON.stringify(file), [view]);
    const v12 = merge({ version: 12, anchors: { 'P::Demo': { gv: { zoom: 2 } } }, extra: [1] });
    assert.ok(v12.ok);
    assert.deepEqual(JSON.parse(v12.text), { version: 13, anchors: { 'P::Demo': { gv: { zoom: 2 } } }, extra: [1], views: [{ ...view, schema: SAVED_VIEW_SCHEMA }] });
    assert.deepEqual(v12.version, { before: 12, after: 13 });
    for (const old of [5, 11]) {
        const r = merge({ version: old, anchors: {} });
        assert.ok(r.ok && JSON.parse(r.text).version === old, String(old));
    }
    const none = merge({ anchors: {} });
    assert.ok(none.ok && !('version' in JSON.parse(none.text)));
    assert.deepEqual(merge({ version: 14, anchors: {} }), { ok: false, reason: 'it has version 14, written by a newer editor; this swaml writes version 13 and older files only' });
    assert.deepEqual(merge('{ "version": 12,'), { ok: false, reason: (merge('{ "version": 12,') as { reason: string }).reason });
    assert.match((merge('{ "version": 12,') as { reason: string }).reason, /^it is not valid JSON/u);
    assert.deepEqual(merge('[]'), { ok: false, reason: 'it is not a JSON object' });
    assert.deepEqual(merge({ version: 13, views: {} }), { ok: false, reason: 'its views member is not a JSON array' });
});
test('VEW-M03: a saved view with the same package and name is replaced in place; another schema version under it is refused', () => {
    const other = { schema: SAVED_VIEW_SCHEMA, package: 'P', name: 'keep', kind: 'Grid', of: 'Demo' };
    const old = { schema: SAVED_VIEW_SCHEMA, package: 'P', name: 'o', kind: 'Flow', of: 'Demo.run' };
    const r = sideFileWithViews(JSON.stringify({ version: 13, views: [old, other, { unknown: true }] }), [{ package: 'P', name: 'o', kind: 'General', of: 'Demo' }, { package: 'P', name: 'new', kind: 'Case', of: 'P' }]);
    assert.ok(r.ok);
    assert.deepEqual(JSON.parse(r.text).views.map((v: { name?: string; kind?: string }) => [v.name, v.kind]), [['o', 'General'], ['keep', 'Grid'], [undefined, undefined], ['new', 'Case']]);
    assert.deepEqual([r.added, r.replaced], [['P::new'], ['P::o']]);
    assert.deepEqual(sideFileWithViews(JSON.stringify({ version: 13, views: [{ ...old, schema: 'swaml-saved-view/2' }] }), [{ package: 'P', name: 'o', kind: 'General', of: 'Demo' }]),
        { ok: false, reason: 'it already holds view P::o with schema "swaml-saved-view/2", which this swaml does not write' });
});

// ---------------------------------------------------------------- swaml migrate: one edition per run, side files

const tree = () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-views-'));
    mkdirSync(join(dir, 'repo', '.git'), { recursive: true });
    mkdirSync(join(dir, 'repo', 'models'), { recursive: true });
    return dir;
};
const cli = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [main, 'migrate', ...args], { cwd, encoding: 'utf8', timeout: 60000 });

test('VEW-M03: the side-file root is the nearest editor swaml folder up to the repository root, never above it', () => {
    const dir = tree();
    try {
        const source = join(dir, 'repo', 'models', 'door.swaml');
        assert.deepEqual(SIDE_FILE_ROOT_MARKERS, [SIDE_FILE_FOLDER.split('/').slice(0, 2).join('/')]);
        assert.deepEqual(sideFileRoot(source), { root: join(dir, 'repo'), reason: 'repository' });
        const marker = join(dir, 'repo', 'models', ...SIDE_FILE_ROOT_MARKERS[0].split('/'));
        mkdirSync(marker, { recursive: true });
        assert.deepEqual(sideFileRoot(source), { root: join(dir, 'repo', 'models'), reason: 'marker' });
        // The editor folder alone, without its swaml folder, is no marker (review G3).
        rmSync(marker, { recursive: true });
        mkdirSync(join(dir, 'repo', 'models', SIDE_FILE_FOLDER.split('/')[0]), { recursive: true });
        assert.deepEqual(sideFileRoot(source), { root: join(dir, 'repo'), reason: 'repository' });
        // An editor folder above the repository root is never used, nor is the folder given when it is in the repository.
        mkdirSync(join(dir, ...SIDE_FILE_ROOT_MARKERS[0].split('/')), { recursive: true });
        assert.deepEqual(sideFileRoot(source), { root: join(dir, 'repo'), reason: 'repository' });
        assert.deepEqual(sideFileRoot(source, join(dir, 'repo', 'models')), { root: join(dir, 'repo'), reason: 'repository' });
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('VEW-M03 (approver ruling on G3): outside a repository the search stops at the folder given; --side-file-root names the root', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-views-'));
    try {
        const source = join(dir, 'work', 'models', 'door.swaml');
        mkdirSync(dirname(source), { recursive: true });
        // A temporary folder is in no repository (a .git above it would make this test meaningless).
        for (let d = dir; dirname(d) !== d; d = dirname(d))
            assert.ok(!existsSync(join(d, '.git')), `${d} is in a repository`);
        assert.deepEqual(sideFileRoot(source, join(dir, 'work')), { root: join(dir, 'work'), reason: 'given' });
        assert.deepEqual(sideFileRoot(source, join(dir, 'work', 'models')), { root: join(dir, 'work', 'models'), reason: 'given' });
        // The folder of the source when no folder is given (a file named on the command line).
        assert.deepEqual(sideFileRoot(source), { root: join(dir, 'work', 'models'), reason: 'given' });
        // A marker up to the folder given is used; one above it is not.
        mkdirSync(join(dir, ...SIDE_FILE_ROOT_MARKERS[0].split('/')), { recursive: true });
        assert.deepEqual(sideFileRoot(source, join(dir, 'work')), { root: join(dir, 'work'), reason: 'given' });
        mkdirSync(join(dir, 'work', ...SIDE_FILE_ROOT_MARKERS[0].split('/')), { recursive: true });
        assert.deepEqual(sideFileRoot(source, join(dir, 'work', 'models')), { root: join(dir, 'work', 'models'), reason: 'given' });
        assert.deepEqual(sideFileRoot(source, join(dir, 'work')), { root: join(dir, 'work'), reason: 'marker' });
        // --side-file-root wins over every marker and repository, and the source must be below it.
        assert.deepEqual(sideFileRoot(source, join(dir, 'work'), dir), { root: dir, reason: 'option' });
        assert.deepEqual(sideFileRoot(source, join(dir, 'work'), join(dir, 'work', 'models')), { root: join(dir, 'work', 'models'), reason: 'option' });
        assert.deepEqual(sideFileRoot(source, undefined, join(dir, 'other')), { problem: `it is not below the side-file root ${join(dir, 'other')} (--side-file-root)` });

        // The command prints each root with why it was chosen.
        writeFileSync(source, old04);
        const r = cli(dir, 'work');
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.ok(r.stdout.includes(`Side-file root ${join(dir, 'work')}: the nearest folder of work/models/door.swaml that holds the editor's swaml folder (${SIDE_FILE_ROOT_MARKERS[0]}). The editor reads these side files when this folder is the workspace folder it opens.`), r.stdout);
        assert.ok(r.stdout.includes(`work/${sideFilePath('models/door.swaml')}: would write 2 saved view(s)`), r.stdout);
        const named = cli(dir, 'work/models/door.swaml');
        assert.ok(named.stdout.includes(`Side-file root ${join(dir, 'work', 'models')}: work/models/door.swaml is in no git repository, so the folder it was given with.`), named.stdout);
        const option = cli(dir, '--side-file-root', '.', 'work/models');
        assert.equal(option.status, 0, option.stdout + option.stderr);
        assert.ok(option.stdout.includes(`: named with --side-file-root. The editor reads`), option.stdout);
        assert.ok(option.stdout.includes(`${sideFilePath('work/models/door.swaml')}: would write 2 saved view(s)`), option.stdout);
        const elsewhere = join(dir, 'elsewhere');
        mkdirSync(elsewhere);
        const refused = cli(dir, '--write', '--side-file-root', 'elsewhere', join(dir, 'work'));
        assert.equal(refused.status, 1, refused.stdout + refused.stderr);
        assert.ok(refused.stdout.includes(`work/models/door.swaml: its views have no side file: it is not below the side-file root ${elsewhere} (--side-file-root); nothing written`), refused.stdout);
        assert.equal(readFileSync(source, 'utf8'), old04);
        const written = cli(dir, '--write', '--side-file-root=work/models', 'work');
        assert.equal(written.status, 0, written.stdout + written.stderr);
        assert.deepEqual(JSON.parse(readFileSync(join(dir, 'work', 'models', ...sideFilePath('door.swaml').split('/')), 'utf8')).views.map((v: SavedView) => v.name), ['overview', 'locks']);
        for (const [args, message] of [[['--side-file-root', 'missing', 'work'], '--side-file-root takes an existing directory, not missing'], [['--side-file-root', 'work/models/door.swaml', 'work'], '--side-file-root takes an existing directory'], [['--side-file-root=.', '--side-file-root=.', 'work'], 'only once'], [['work', '--side-file-root'], 'not (missing)']] as const) {
            const bad = cli(dir, ...args);
            assert.equal(bad.status, 2, bad.stdout + bad.stderr);
            assert.ok(bad.stderr.includes(message), bad.stderr);
        }
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('VEW-M02 VEW-M03: swaml migrate prints the edition it reads, every side file it writes, and writes sources and side files together', () => {
    const dir = tree();
    try {
        const source = join(dir, 'repo', 'models', 'door.swaml'), side = join(dir, 'repo', ...sideFilePath('models/door.swaml').split('/'));
        writeFileSync(source, old04);
        const dry = cli(dir, 'repo/models');
        assert.equal(dry.status, 0, dry.stdout + dry.stderr);
        assert.match(dry.stdout, /^Reading the files as swa\.ml 0\.4 \(the default; pass --from 3\.2 for the sources of release 0\.3\.3 and older\)\.$/mu);
        assert.ok(dry.stdout.includes(`repo/${sideFilePath('models/door.swaml')}: would write 2 saved view(s) of repo/models/door.swaml (a new file, version 13)`), dry.stdout);
        assert.ok(!existsSync(side) && readFileSync(source, 'utf8') === old04);
        const written = cli(dir, '--write', 'repo/models/door.swaml');
        assert.equal(written.status, 0, written.stdout + written.stderr);
        assert.match(written.stdout, /Migrated 1 file\(s\) and wrote 1 side file\(s\)/u);
        assert.deepEqual(JSON.parse(readFileSync(side, 'utf8')).views.map((v: SavedView) => v.name), ['overview', 'locks']);
        assert.doesNotMatch(readFileSync(source, 'utf8'), /^\s*(view|import Swaml::Views)/mu);
        const again = cli(dir, 'repo/models');
        assert.match(again.stdout, /already swa\.ml 0\.5/u);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('VEW-M03 (review G1): a new side file that git ignores gets the warning, also when its folders do not exist yet', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-views-'));
    try {
        const repo = join(dir, 'repo');
        mkdirSync(join(repo, 'models'), { recursive: true });
        assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
        writeFileSync(join(repo, '.gitignore'), SIDE_FILE_FOLDER.split('/')[0] + '/\n');
        writeFileSync(join(repo, 'models', 'door.swaml'), old04);
        const side = `repo/${sideFilePath('models/door.swaml')}`;
        for (const args of [['repo/models'], ['--write', 'repo/models']]) {
            const r = cli(dir, ...args);
            assert.equal(r.status, 0, r.stdout + r.stderr);
            assert.ok(r.stdout.includes(`  warning: git ignores ${side}; commit it (git add -f), or the views of repo/models/door.swaml are lost to everyone else`), r.stdout);
        }
        // Without the ignore rule there is no warning.
        writeFileSync(join(repo, '.gitignore'), '');
        writeFileSync(join(repo, 'models', 'more.swaml'), old04.replace('package Door', 'package More'));
        assert.doesNotMatch(cli(dir, 'repo/models/more.swaml').stdout, /warning: git ignores/u);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('VEW-M03 (review G4): a run that fails while writing removes the folders it made for new side files', () => {
    const dir = tree();
    try {
        // a.swaml's side file goes below repo (no folder yet); b.swaml's below repo/x, whose swaml folder exists and holds a
        // folder where the temporary file of b's side file would go, so that write fails after the first folders were made.
        mkdirSync(join(dir, 'repo', 'x', ...SIDE_FILE_ROOT_MARKERS[0].split('/')), { recursive: true });
        writeFileSync(join(dir, 'repo', 'models', 'a.swaml'), old04);
        writeFileSync(join(dir, 'repo', 'x', 'b.swaml'), old04.replace('package Door', 'package B'));
        mkdirSync(join(dir, 'repo', 'x', ...sideFilePath('b.swaml').split('/')) + '.swaml-migrate.tmp', { recursive: true });
        const r = cli(dir, '--write', 'repo/models', 'repo/x/b.swaml');
        assert.equal(r.status, 2, r.stdout + r.stderr);
        assert.match(r.stdout, /No file written/u);
        assert.ok(!existsSync(join(dir, 'repo', SIDE_FILE_FOLDER.split('/')[0])), 'the folder made for a.swaml is removed');
        assert.equal(readFileSync(join(dir, 'repo', 'models', 'a.swaml'), 'utf8'), old04);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('VEW-M03: a side file that cannot take the views stops the whole run; nothing is written', () => {
    const dir = tree();
    try {
        const source = join(dir, 'repo', 'models', 'door.swaml'), side = join(dir, 'repo', ...sideFilePath('models/door.swaml').split('/'));
        writeFileSync(source, old04);
        mkdirSync(join(side, '..'), { recursive: true });
        writeFileSync(side, '{"version": 14}');
        const r = cli(dir, '--write', 'repo/models');
        assert.equal(r.status, 1);
        assert.match(r.stdout, /cannot take its views: it has version 14, written by a newer editor/u);
        assert.equal(readFileSync(source, 'utf8'), old04);
        assert.equal(readFileSync(side, 'utf8'), '{"version": 14}');
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('VEW-M02: with no --from, files that parse only as 3.2 beside files that also parse as 3.2 and 0.4 are refused; --from decides', () => {
    const dir = tree();
    try {
        // 3.2 only (record), and ambiguous (a state with nothing to look at: 3.2 passes through it, 0.4 rests there).
        writeFileSync(join(dir, 'repo', 'models', 'a.swaml'), 'package A { datatype R { v: int; } component Demo { attribute r: R = record R { v = 1; }; } }\n');
        writeFileSync(join(dir, 'repo', 'models', 'b.swaml'), 'package B { component Demo { attribute n: int = 0; operation run() { state S { on entry { n = 1; } } n = 2; } schedule { on start run(); } } }\n');
        const mixed = cli(dir, 'repo/models');
        assert.equal(mixed.status, 1);
        assert.match(mixed.stdout, /no single edition\. 1 file\(s\) parse only as swa\.ml 3\.2 or 2\.2 \(repo\/models\/a\.swaml\), while 1 file\(s\) also parse as 0\.4 or 0\.5 \(repo\/models\/b\.swaml\)/u);
        assert.match(mixed.stdout, /Pass --from 3\.2 when the files are sources of release 0\.3\.3 or older/u);
        // A file that both readings migrate alike is no reason to refuse: a 3.2-only file beside it migrates as 3.2.
        const alike = tree();
        try {
            writeFileSync(join(alike, 'repo', 'models', 'a.swaml'), 'package A { datatype R { v: int; } component Demo { attribute r: R = record R { v = 1; }; } }\n');
            writeFileSync(join(alike, 'repo', 'models', 'plain.swaml'), 'package P { component Demo { attribute n: int = 0; } }\n');
            const r = cli(alike, 'repo/models');
            assert.equal(r.status, 0, r.stdout);
            assert.doesNotMatch(r.stdout, /no single edition/u);
        }
        finally {
            rmSync(alike, { recursive: true, force: true });
        }
        const old = cli(dir, '--from', '3.2', 'repo/models');
        assert.equal(old.status, 0, old.stdout);
        assert.match(old.stdout, /^Reading the files as swa\.ml 3\.2 \(--from 3\.2/mu);
        assert.match(old.stdout, /b\.swaml: exit; added to 1 state\(s\)/u);
        const as04 = cli(dir, '--from', '0.4', 'repo/models');
        assert.equal(as04.status, 1);
        assert.match(as04.stdout, /a\.swaml:1:\d+ refused: syntax error that the 0\.4 grammar reports/u);
        assert.equal(cli(dir, '--from', '2.2', 'repo/models').status, 2);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
