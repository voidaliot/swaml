// swa.ml 0.4 (issue #77, RST-R01, RST-D01): a state is left only by exit; or to S;. A state with nothing to look at (only
// on entry and on exit, or empty, at its own level and in every parent around it) rests: up to 3.2 it was a named step
// that the flow passed through. The information diagnostic SW2024 marks exactly these states, so a 3.2 source whose
// meaning 0.4 changed is never changed silently, and its quick fix writes the exit; that swaml migrate writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { parse } from './helpers.js';

const model = (run: string, entry = 'on start run();') => `package R {
  component def C {
    attribute x: uint = 0;
    operation run() {
${run}
    }
    schedule { ${entry} }
  }
  component c: C;
}`;
const infos = async (run: string, entry?: string, eol = '\n') => {
    const r = await parse(model(run, entry).replace(/\n/g, eol));
    assert.deepEqual(r.errors.map(e => e.message), [], run);
    return { r, infos: (r.doc.diagnostics ?? []).filter(d => d.code === 'SW2024') };
};
/** The source after applying every SW2024 quick fix. */
const fixed = async (run: string, entry?: string, eol = '\n') => {
    const { r, infos: found } = await infos(run, entry, eol);
    const edits = found.flatMap(d => (d.data as { suggestedEdits: { range: { start: { line: number; character: number }; end: { line: number; character: number } }; newText: string }[] }).suggestedEdits);
    return TextDocument.applyEdits(TextDocument.create('memory:///x.swaml', 'swaml', 1, r.doc.textDocument.getText()), edits.map(e => ({ range: e.range, newText: e.newText })));
};

test('SW2024 (RST-D01): information at the name of every state with nothing to look at, with its identity and an exit; quick fix', async () => {
    const { r, infos: found } = await infos('      state A { } x = 1; state B { on entry { x = 2; } } state C { on exit { x = 3; } } state D { on entry { x = 4; } on exit { x = 5; } }');
    assert.deepEqual(found.map(d => [d.severity, d.message]), ['A', 'B', 'C', 'D'].map(n => [3, `State ${n} rests here: nothing in it leaves it, so only a state, line or part that holds it can end it. 3.2 passed through such a state; write exit; in it to go on as 3.2 did.`]));
    const text = r.doc.textDocument.getText();
    assert.deepEqual(found.map(d => text.slice(r.doc.textDocument.offsetAt(d.range.start), r.doc.textDocument.offsetAt(d.range.end))), ['A', 'B', 'C', 'D']);
    assert.deepEqual(found.map(d => (d.data as { declaration: string }).declaration), ['A', 'B', 'C', 'D'].map(n => `R::C.run.${n}`));
    // Information is neither an error nor a warning: the source stays valid without warnings except SW2022 for what follows A.
    assert.deepEqual(r.warnings.map(w => w.code), ['SW2022']);
});

test('SW2024 is exactly the 3.2 named step: parents are counted, a parent with items, a parallel, an inner state or any item of the state itself makes it wait', async () => {
    const quiet = ['state A { exit; }', 'state A { after 1ms exit; }', 'state A { x = 1; }', 'state A { if (x > 0) exit; }', 'state P { after 1ms exit; state a { } }',
        'state S { parallel { x = 1; } { x = 2; } }', 'state P { state a { exit; } }'];
    for (const run of quiet)
        assert.deepEqual((await infos(`      ${run}`)).infos.map(d => d.message), [], run);
    // A parent with nothing to look at: its inner states with nothing to look at rest; the parent itself has an inner state.
    assert.deepEqual((await infos('      state P { on entry { x = 1; } state a { } state b { on exit { x = 2; } } }')).infos.map(d => String(d.message).split(' rests')[0]), ['State a', 'State b']);
    // A state in a part of a parallel: the parents counted end at the part.
    assert.deepEqual((await infos('      state S { after 5ms exit; parallel { state a { } } { x = 1; } }')).infos.map(d => String(d.message).split(' rests')[0]), ['State a']);
    // Periodic machines too.
    assert.deepEqual((await infos('      state A { on entry { x = 1; } }', 'on every 10ms run();')).infos.length, 1);
});

test('the SW2024 quick fix writes exit; as the last item: on one line inside one-line braces, on its own line indented like the items otherwise, and the result has no SW2024', async () => {
    const one = await fixed('      state A { } state B { on entry { x = 2; } }');
    assert.ok(one.includes('state A { exit; } state B { on entry { x = 2; } exit; }'), one);
    const lines = await fixed(['      state Done {', '        on entry { x = 1; }', '      }', '      state Bare {', '      }'].join('\n'));
    assert.ok(lines.includes(['      state Done {', '        on entry { x = 1; }', '        exit;', '      }', '      state Bare {', '        exit;', '      }'].join('\n')), lines);
    // A CRLF source keeps CRLF: the line exit; gets is ended like the source's lines (review B-1).
    const crlf = await fixed(['      state Done {', '        on entry { x = 1; }', '      }'].join('\n'), undefined, '\r\n');
    assert.ok(crlf.includes(['      state Done {', '        on entry { x = 1; }', '        exit;', '      }'].join('\r\n')), JSON.stringify(crlf));
    assert.equal(crlf.replace(/\r\n/g, '').includes('\n'), false, JSON.stringify(crlf));
    for (const text of [one, lines]) {
        const again = await parse(text);
        assert.deepEqual([again.errors.map(e => e.message), (again.doc.diagnostics ?? []).filter(d => d.code === 'SW2024').length], [[], 0], text);
    }
});

test('the CLI prints SW2024 as information and exits 0', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-sw2024-'));
    try {
        const file = join(dir, 'rest.swaml');
        writeFileSync(file, model('      state Fault { }'));
        const cli = spawnSync(process.execPath, [fileURLToPath(new URL('../../src/cli/main.js', import.meta.url)), file], { encoding: 'utf8' });
        assert.equal(cli.status, 0, cli.stdout + cli.stderr);
        assert.match(cli.stdout, /rest\.swaml:5:13 information SW2024: State Fault rests here: nothing in it leaves it, so only a state, line or part that holds it can end it\./u);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
