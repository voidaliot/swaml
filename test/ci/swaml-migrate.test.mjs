// swaml migrate (src/cli/migrate.ts): a dry run by default, --write, directories, release guards when -> if, refusals with
// their location, and the validation of the migrated workspace. Needs a build (out/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../../out/src/cli/main.js', import.meta.url));
const fixture = name => fileURLToPath(new URL(`../fixtures/migration/${name}`, import.meta.url));
const swaml = (cwd, ...args) => {
    try {
        return { status: 0, out: execFileSync(process.execPath, [cli, 'migrate', ...args], { cwd, encoding: 'utf8' }) };
    }
    catch (e) {
        return { status: e.status, out: String(e.stdout) + String(e.stderr) };
    }
};
const workspace = files => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-migrate-'));
    for (const [name, from] of Object.entries(files)) {
        mkdirSync(join(dir, name, '..'), { recursive: true });
        if (from.startsWith('package'))
            writeFileSync(join(dir, name), from);
        else
            copyFileSync(fixture(from), join(dir, name));
    }
    return dir;
};
const plain = 'package P {\n  component def C {\n    attribute n: uint = 0;\n    operation run() { n = 1; }\n    schedule { on start run(); }\n  }\n}\n';

test('a dry run prints the machines, their reports and the changed lines, writes nothing and exits 0', () => {
    const dir = workspace({ 'm.swaml': 'quoted-name.swaml22', 'plain.swaml': plain });
    const before = readFileSync(join(dir, 'm.swaml'), 'utf8');
    const r = swaml(dir, 'm.swaml', 'plain.swaml');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /m\.swaml: 1 state machine\(s\)/);
    assert.match(r.out, /10:7 Sw::M\.run: 2 state\(s\)/);
    assert.match(r.out, /renamed bindings: S0: c -> a/);
    assert.match(r.out, /-\s+initial S0;/);
    assert.match(r.out, /\+\s+} else if \(a > b\) \{/);
    assert.match(r.out, /Dry run: 1 file\(s\) would change, 1 file\(s\) have nothing to migrate; nothing written/);
    assert.equal(readFileSync(join(dir, 'm.swaml'), 'utf8'), before);
});

test('--write writes the migrated text, which checks without errors; a second run has nothing to migrate', () => {
    const dir = workspace({ 'm.swaml': 'quoted-name.swaml22' });
    const r = swaml(dir, '--write', 'm.swaml');
    assert.equal(r.status, 0, r.out);
    const text = readFileSync(join(dir, 'm.swaml'), 'utf8');
    assert.ok(!text.includes('initial S0;') && text.includes('state S0 {'), text);
    assert.doesNotThrow(() => execFileSync(process.execPath, [cli, join(dir, 'm.swaml')], { encoding: 'utf8' }));
    const again = swaml(dir, 'm.swaml');
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /0 file\(s\) would change, 1 file\(s\) have nothing to migrate/);
});

test('release guards written when (g) become if (g), every one of them, and the result is the current example 51', () => {
    const dir = workspace({ 'g.swaml': 'release-guards.swaml23' });
    const r = swaml(dir, '--write', 'g.swaml');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /63:45 release guard when \(…\) -> if \(…\)/);
    assert.match(r.out, /64:42 release guard when \(…\) -> if \(…\)/);
    assert.equal(readFileSync(join(dir, 'g.swaml'), 'utf8'), readFileSync(new URL('../../examples/51-com-main-release-guard.swaml', import.meta.url), 'utf8'));
});

test('a directory is walked for .swaml files; a refused machine is reported at its line and column, exit 1, nothing written', () => {
    const dir = workspace({ 'a/ok.swaml': 'quoted-name.swaml22', 'b/port.swaml': 'port-like-binding.swaml22', 'notes.txt': plain });
    const before = readFileSync(join(dir, 'a/ok.swaml'), 'utf8');
    const r = swaml(dir, '--write', '.');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /b[\\/]port\.swaml:\d+:\d+ refused: Sw::M\.run: the binding \w+ of S0 is written before '\.'/);
    assert.match(r.out, /No file written/);
    assert.equal(readFileSync(join(dir, 'a/ok.swaml'), 'utf8'), before, 'nothing is written when one file is refused');
    // The refusal alone fails the run (the two fixtures above also share a package name).
    const alone = swaml(dir, join('b', 'port.swaml'));
    assert.equal(alone.status, 1, alone.out);
    assert.match(alone.out, /refused: .*No file written/s);
});

test('a source that no grammar reads is refused at its first syntax error; a migrated file that does not validate is reported', () => {
    const dir = workspace({ 'broken.swaml': 'package Z { component def C { operation f() { x = ; } } }\n', 'dead.swaml': 'dead-only-publish.swaml22' });
    const r = swaml(dir, 'broken.swaml', 'dead.swaml');
    assert.equal(r.status, 1, r.out);
    // A file without 2.2 machine syntax: the current grammar's first error, with its whole message (review m7).
    assert.match(r.out, /broken\.swaml:1:51 refused: syntax error: Expecting: one of these possible Token sequences: 1\. .* but found: ';'/);
    assert.match(r.out, /dead\.swaml: the migrated text does not validate, nothing written/);
    assert.match(r.out, /needs an emitting operation/);
});

test('usage errors exit 2', () => {
    assert.equal(swaml(tmpdir()).status, 2);
    assert.equal(swaml(tmpdir(), '--force', 'x.swaml').status, 2);
    assert.equal(swaml(tmpdir(), 'does-not-exist.swaml').status, 2);
});

// ---------------------------------------------------------------- final-package review m7 to m10
test('m9: a CRLF file keeps its CRLF line ends', () => {
    const dir = workspace({ 'm.swaml': 'quoted-name.swaml22' });
    const file = join(dir, 'm.swaml');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/\r?\n/g, '\r\n'));
    const r = swaml(dir, '--write', 'm.swaml');
    assert.equal(r.status, 0, r.out);
    const text = readFileSync(file, 'utf8');
    assert.ok(text.includes('state S0 {'), text);
    assert.equal(text.split('\n').length - 1, text.split('\r\n').length - 1, 'every line end is CRLF');
    assert.ok(!/\r/.test(swaml(dir, 'm.swaml').out.replace(/\r\n/g, '\n')), 'the dry run prints no stray carriage return');
});

test('m8: --write writes all files or none when a file cannot be written', () => {
    const dir = workspace({ 'a.swaml': 'quoted-name.swaml22', 'b.swaml': 'quoted-name.swaml22' });
    writeFileSync(join(dir, 'b.swaml'), readFileSync(join(dir, 'b.swaml'), 'utf8').replace('package Sw', 'package Sw2'));
    const before = readFileSync(join(dir, 'a.swaml'), 'utf8');
    chmodSync(join(dir, 'b.swaml'), 0o444);
    try {
        const r = swaml(dir, '--write', 'a.swaml', 'b.swaml');
        if (r.status === 0 && process.platform !== 'win32' && process.getuid?.() === 0)
            return; // root ignores the read-only mode
        assert.equal(r.status, 2, r.out);
        assert.match(r.out, /No file written: E(PERM|ACCES)/);
        assert.equal(readFileSync(join(dir, 'a.swaml'), 'utf8'), before, 'a.swaml is not written when b.swaml cannot be');
    }
    finally {
        chmodSync(join(dir, 'b.swaml'), 0o644);
    }
});

test('m10: one file named in two spellings is migrated once', { skip: process.platform !== 'win32' && 'case-insensitive paths only on Windows' }, () => {
    const dir = workspace({ 'a.swaml': 'quoted-name.swaml22' });
    const r = swaml(dir, 'a.swaml', 'A.SWAML');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /1 file\(s\) would change, 0 file\(s\) have nothing to migrate/);
});

test('m7: a file with 2.2 machine syntax that the 2.2 grammar cannot read is refused at the 2.2 error, with its whole message', () => {
    const dir = workspace({ 'm.swaml': 'quoted-name.swaml22' });
    const file = join(dir, 'm.swaml');
    // An attribute named out is reserved in 2.2: the 2.2 grammar fails there, not at the machine.
    const text = readFileSync(file, 'utf8').replace('attribute r: int = 0;', 'attribute r: int = 0;\n    attribute out: int = 0;');
    writeFileSync(file, text);
    const r = swaml(dir, 'm.swaml');
    assert.equal(r.status, 1, r.out);
    const line = text.split('\n').findIndex(l => l.includes('attribute out')) + 1;
    assert.match(r.out, new RegExp(String.raw`m\.swaml:${line}:\d+ refused: syntax error that the 2\.2 grammar reports in a file with 2\.2 state-machine syntax: .*but found: 'out'`));
});

test('m11: the migration is a package export, and --language-version 2.3 names 3.0, 0.5 and swaml migrate --from 3.2', async () => {
    const api = await import('@swaml/language/migrate');
    for (const name of ['migrateSource', 'migrateFile', 'migrateReleaseGuards', 'migrationTools', 'validateMigrated'])
        assert.equal(typeof api[name], 'function', name);
    const r = await api.migrateFile(readFileSync(fixture('quoted-name.swaml22'), 'utf8'));
    assert.deepEqual(r.refused, []);
    assert.ok(r.text.includes('state S0 {'));
    let out = '';
    try {
        execFileSync(process.execPath, [cli, '--language-version', '2.3', 'x.swaml'], { encoding: 'utf8', stdio: 'pipe' });
    }
    catch (e) {
        out = String(e.stderr);
    }
    assert.match(out, /The edition drafted as 2\.3 is swa\.ml 3\.0, and swa\.ml 0\.5 follows 0\.4 and 3\.2: rewrite its sources with swaml migrate --from 3\.2, then pass --language-version 0\.5\./);
});

// ---------------------------------------------------------------- swa.ml 0.4 (KWR-G01, RST-S01, docs/MIGRATION_0_4.md)
const v32 = `package K {
  datatype P { x: int; }
  port def Api { provides idempotent operation get(k: int) returns int; provides event tick(v: int); }
  component def Server {
    port api: Api;
    attribute p: P = record P { x = 1; };
    attribute n: int = 0;
    operation get(k: int) returns int { return k + p.x; }
    operation reset() returns void { p = record K::P { x = 0; }; }
    operation loop() {
      while (n < 10, 3 times) { n = n + 1; }
      publish api.tick(n);
      state Done { on entry { n = n + 10; } }
      n = n + 100;
    }
    schedule { on call api.get(key) get(key); on start loop(); }
  }
  component def Client {
    reversed port api: Api;
    attribute got: int = 0;
    attribute ticks: int = 0;
    operation go() { got = api.get(4); }
    operation tick(v: int) { ticks = v; }
    schedule { on start go(); on receive api.tick(v) tick(v); }
  }
  component Demo { component server: Server; component client: Client; connect (server.api, client.api); }
}
`;
const run04 = async (text, target) => {
    const { EmptyFileSystem } = await import('langium');
    const { parseHelper } = await import('langium/test');
    const { createSwamlServices } = await import('../../out/src/language/swaml-module.js');
    const { simulate } = await import('../../out/src/simulation/simulator.js');
    const doc = await parseHelper(createSwamlServices(EmptyFileSystem).Swaml)(text, { validation: true });
    assert.deepEqual((doc.diagnostics ?? []).filter(d => d.severity === 1).map(d => d.message), []);
    return simulate([doc.parseResult.value], target, { untilNs: 50e6 });
};

test('0.4: a dry run lists every 3.2 form rewritten and every state that gets exit;, with the changed lines', () => {
    const dir = workspace({ 'k.swaml': v32 });
    const r = swaml(dir, 'k.swaml');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /k\.swaml: 3\.2 forms rewritten \(idempotent x1, record x2, void x1, times x1, publish x1, call x1\) and exit; added to 1 state\(s\)/);
    assert.match(r.out, /13:13 K::Server\.loop: state Done gets exit; \(3\.2 passed through it, 0\.4 would rest there\)/);
    assert.match(r.out, /-\s+publish api\.tick\(n\);/);
    assert.match(r.out, /\+\s+send api\.tick\(n\);/);
    assert.equal(readFileSync(join(dir, 'k.swaml'), 'utf8'), v32);
});

test('0.4: --write keeps the 3.2 meaning, the result checks without errors, and a second run has nothing to migrate', async () => {
    const dir = workspace({ 'k.swaml': v32 });
    const r = swaml(dir, '--write', 'k.swaml');
    assert.equal(r.status, 0, r.out);
    const text = readFileSync(join(dir, 'k.swaml'), 'utf8');
    for (const word of [/\brecord\b/, /\bvoid\b/, /\bpublish\b/, /\bon call\b/, /\btimes\b/, /\bidempotent\b/])
        assert.doesNotMatch(text, word, text);
    assert.match(text, /attribute p: P = \{ x = 1; \};/);
    assert.match(text, /while \(n < 10, 3\) \{/);
    assert.match(text, /on receive api\.get\(key\) get\(key\);/);
    assert.match(text, /state Done \{ on entry \{ n = n \+ 10; \} exit; \}/);
    // The 3.2 results: the loop stops at its limit 3, the tick carries 3, Done passes on and n ends at 113, get adds p.x.
    const result = await run04(text, 'K::Demo');
    assert.deepEqual(result.stores['Demo.server'].n, 113);
    assert.deepEqual(result.stores['Demo.client'], { got: 5, ticks: 3 });
    const again = swaml(dir, 'k.swaml');
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /k\.swaml: already swa\.ml 0\.5 \(it parses as 0\.5\), nothing to migrate/);
    // The API agrees: the migrated text is current and unchanged.
    const api = await import('@swaml/language/migrate');
    const twice = await api.migrateFile(text);
    assert.ok(twice.current && twice.text === undefined, JSON.stringify(twice));
});

const region = (work, schedule = 'on start work();', send = 'wait 2ms; publish out.stop(5);') => `package R {
  port def In { provides event stop(v: int); }
  component def Src { port out: In; operation go() { ${send} } schedule { on start go(); } }
  component def W {
    reversed port input: In;
    attribute last: int = 0;
    ${work}
    schedule { ${schedule} }
  }
  component Demo { component s: Src; component w: W; connect (s.out, w.input); }
}
`;

test('0.4: an interruptible region becomes a state whose event line cancels the wait: the 3.2 results during and after it, and the one difference before it reported (review P7)', async () => {
    const work = 'operation work() { last = 1; interruptible { wait 8ms; last = 99; } on receive input.stop(v) { last = v; } last = last + 1000; }';
    // The 3.2 results, from the v0.3.3 build: a message during the wait runs the handler (1005), one after the region is
    // discarded (1099), and one sent at the instant work is released, by an activation that runs first, is discarded
    // (1099: no region was armed yet). 0.4 keeps that one for the state (SIF-R06), and migrate says so in a note.
    for (const [send, expected, v032] of [['wait 2ms; publish out.stop(5);', 1005, 1005], ['wait 12ms; publish out.stop(5);', 1099, 1099], ['publish out.stop(7);', 1007, 1099]]) {
        const dir = workspace({ 'r.swaml': region(work, undefined, send) });
        const blocked = swaml(dir, '--write', 'r.swaml');
        assert.equal(blocked.status, 1);
        assert.match(blocked.out, /--allow-timer-ties/);
        const r = swaml(dir, '--write', '--allow-timer-ties', 'r.swaml');
        assert.equal(r.status, 0, r.out);
        assert.match(r.out, /R::W\.work: interruptible region -> state Region1\n\s+note: a message on input\.stop that arrives at the instant work is released, before it reaches the region, was discarded by 3\.2 and now reaches state Region1 \(SIF-R06\)/);
        const text = readFileSync(join(dir, 'r.swaml'), 'utf8');
        assert.match(text, /state Region1 \{/);
        const last = (await run04(text, 'R::Demo')).stores['Demo.w'].last;
        assert.equal(last, expected, send);
        assert.equal(last === v032, expected === v032, send);
    }
});

test('0.4: a region that cannot keep its 3.2 meaning is refused at interruptible, with the reason, and nothing is written', () => {
    const body = 'interruptible { wait 8ms; last = 99; } on receive input.stop(v) { last = v; }';
    for (const [work, schedule, reason] of [
        [`operation work(k: int) { ${body} }`, 'on start work(1);', /work has parameters or a result, and an operation with states has neither \(SIF-S01\)/],
        [`operation work() { ${body} }`, 'on every 10ms work();', /work is not released by exactly one on start entry of its component/],
        [`operation work() { wait 1ms; ${body} }`, undefined, /work waits outside the region, where 3\.2 discarded the region's message/],
        [`operation work() { interruptible { interruptible { wait 8ms; } on receive input.stop(v) { last = 1; } } on receive input.stop(v) { last = v; } }`, undefined, /the region holds another interruptible region/],
        [`operation work() { interruptible { wait 8ms; return; } on receive input.stop(v) { last = v; } }`, undefined, /the region returns, and return does not stand in a state \(SIF-S04\)/],
        [`operation work() { if (last == 0) { ${body} } }`, undefined, /the region stands inside another statement/],
    ]) {
        const dir = workspace({ 'r.swaml': region(work, schedule) });
        const before = readFileSync(join(dir, 'r.swaml'), 'utf8');
        const r = swaml(dir, '--write', 'r.swaml');
        assert.equal(r.status, 1, r.out);
        assert.match(r.out, /r\.swaml:7:\d+ refused: /);
        assert.match(r.out, reason);
        assert.match(r.out, /docs\/MIGRATION_0_4\.md/);
        assert.match(r.out, /No file written/);
        assert.equal(readFileSync(join(dir, 'r.swaml'), 'utf8'), before);
    }
});

// Review E-3: migrate rewrites a region only when nothing its operation calls, before, in or after the region, can be
// shown to wait, from the files it was given. The reviewer's sources, with their 3.2 and would-be 0.4 results: a usage
// with its own waiting body called before the region (3.2 1099, states 1005) or in it (1006 and 1056), and an operation
// that a part redefines with a waiting body, in the same file (1100 and 1006) or in another file of the run.
const usage = (work, { base = '', part = '', members = 'operation pause: Delay { wait 4ms; }' } = {}) => `package R {
  port def In { provides event stop(v: int); }
  operation def Delay() { }
  component def Src { port out: In; operation go() { wait 2ms; publish out.stop(5); } schedule { on start go(); } }
  component def W${base ? ' specializes Base' : ''} {
    reversed port input: In;
    attribute last: int = 0;
    ${members}
    ${work}
    schedule { on start work(); }
  }
  component Demo { component s: Src; component w: W${part ? ` { ${part} }` : ';'} connect (s.out, w.input); }
}
`;
const refused = (files, run, line, reason) => {
    const dir = workspace(files), before = Object.fromEntries(Object.keys(files).map(f => [f, readFileSync(join(dir, f), 'utf8')]));
    const r = swaml(dir, '--write', ...run);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, new RegExp(`r\\.swaml:${line}:\\d+ refused: `));
    assert.match(r.out, reason);
    assert.match(r.out, /No file written/);
    for (const f of Object.keys(files))
        assert.equal(readFileSync(join(dir, f), 'utf8'), before[f]);
};

test('0.4: a region whose operation calls something that may wait, through a usage, a redefinition or another file, is refused (review E-3)', () => {
    const region = 'interruptible { wait 8ms; last = 99; } on receive input.stop(v) { last = v; }';
    for (const [work, options, reason] of [
        [`operation work() { last = 1; pause(); ${region} last = last + 1000; }`, {},
            /R::W\.work: work calls pause outside the region, an operation of a component, which a part or a specialization, in any file, may redefine so that it waits/],
        ['operation work() { last = 1; interruptible { pause(); last = last + 50; wait 8ms; last = 99; } on receive input.stop(v) { last = last + v; } last = last + 1000; }', {},
            /R::W\.work: the region or its handler calls pause, an operation of a component/],
        ['operation work() { last = 1; interruptible { wait 8ms; last = 99; } on receive input.stop(v) { pause(); last = v; } }', {},
            /R::W\.work: the region or its handler calls pause, an operation of a component/],
        ['operation work() { last = 1; interruptible { wait (later()); last = 99; } on receive input.stop(v) { last = v; } } operation later() returns uint { return 8000000; }', {},
            /R::W\.work: the region or its handler calls later, an operation of a component/],
        // A part redefines a pause that does not wait with one that does.
        [`operation work() { last = 1; pause(); ${region} last = last + 1000; }`, { members: 'operation pause() { }', part: 'redefines operation pause: Delay { wait 4ms; }' },
            /R::W\.work: work calls pause outside the region, an operation of a component/],
    ])
        refused({ 'r.swaml': usage(work, options) }, ['r.swaml'], 9, reason);
    // Another file of the run: an operation inherited from a definition there, and a part there that redefines pause.
    const base = 'package R {\n  component def Base {\n    operation hold() { wait 4ms; }\n  }\n}\n';
    const inherited = usage(`operation work() { last = 1; hold(); ${region} }`, { base: 'Base', members: '' });
    refused({ 'base.swaml': base, 'r.swaml': inherited }, ['base.swaml', 'r.swaml'], 9, /R::W\.work: work calls hold outside the region, an operation of a component/);
    const redefined = 'package R {\n  component Other { component w: W { redefines operation pause() { wait 4ms; } } }\n}\n';
    refused({ 'r.swaml': usage(`operation work() { last = 1; pause(); ${region} }`, { members: 'operation pause() { }' }), 'b.swaml': redefined }, ['r.swaml', 'b.swaml'], 9,
        /R::W\.work: work calls pause outside the region, an operation of a component/);
    // A base definition outside the run: a name no file declares may be an operation inherited from it.
    refused({ 'r.swaml': inherited }, ['r.swaml'], 9, /R::W\.work: work calls hold outside the region, which no file of the run declares, so migrate cannot tell whether it waits/);
    // The control: a nested operation and a package operation run their own bodies, which do not wait, so the region is rewritten.
    const plain = workspace({ 'r.swaml': usage(`operation work() { operation twice(x: int) returns int { return x * 2; } last = twice(1); ${region} last = last + 1000; }`, { members: '' }) });
    const ok = swaml(plain, '--write', '--allow-timer-ties', 'r.swaml');
    assert.equal(ok.status, 0, ok.out);
    assert.match(ok.out, /R::W\.work: interruptible region -> state Region1/);
});

test('0.4: a region in an operation usage is refused with its own reason (review E-3)', () => {
    refused({ 'r.swaml': usage(`operation work: Delay { interruptible { wait 8ms; last = 99; } on receive input.stop(v) { last = v; } }`) }, ['r.swaml'], 9,
        /R::W\.work: the region stands in the operation usage work, which migrate does not rewrite/);
});

test('0.4: errors of a migrated text that does not validate are given at positions of the file (review E-2), and the refusal says every file or none (E-1)', () => {
    const dir = workspace({ 'e2.swaml': 'package T {\n  datatype P { a: int; }\n  component Demo { attribute r: P = record P { a = 1; }; attribute x: int = true; }\n}\n' });
    const r = swaml(dir, '--write', 'e2.swaml');
    assert.equal(r.status, 1, r.out);
    // true is at column 77 of the file; the migrated text has it 9 columns earlier, after { a = 1; }.
    assert.match(r.out, /e2\.swaml: the migrated text does not validate, nothing written \(positions of the file\)\n {2}3:77 SW2002 Expected int, received bool\./);
    assert.match(r.out, /No file written: swaml migrate writes every file given or none\..*migrated one at a time/s);
    assert.match(readFileSync(join(dir, 'e2.swaml'), 'utf8'), /record P/);
});

test('0.4: a migrated array of values in braces is formatted canonically, [{ … }] (review C-1)', () => {
    const dir = workspace({ 'c1.swaml': 'package T {\n  datatype P {\n    a: int;\n  }\n  component Demo {\n    attribute r: P[2] = [record P {\n      a = 1;\n    }, record P {\n      a = 2;\n    }];\n  }\n}\n' });
    assert.equal(swaml(dir, '--write', 'c1.swaml').status, 0);
    assert.match(readFileSync(join(dir, 'c1.swaml'), 'utf8'), /attribute r: P\[2\] = \[\{\n {6}a = 1;\n {4}\}, \{/);
    const check = (() => { try { return { status: 0, out: execFileSync(process.execPath, [cli, '--check-format', 'c1.swaml'], { cwd: dir, encoding: 'utf8' }) }; } catch (e) { return { status: e.status, out: String(e.stdout) + String(e.stderr) }; } })();
    assert.equal(check.status, 0, check.out);
});
