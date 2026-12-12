// Editor help for keywords (spec/keyword-help.json, merged into spec/keywords.json): every keyword has its own
// reader sentence and an example that the swaml CLI validates inside the entry's minimal model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../../../', import.meta.url);
type Help = { summary: string; where?: string; example: string; model: string; warnings?: string[] };
type Entry = { keyword: string; meaning: string; summary?: string; where?: string; usage?: string };
const help = JSON.parse(readFileSync(new URL('spec/keyword-help.json', root), 'utf8')).entries as Record<string, Help>;
const keywords = JSON.parse(readFileSync(new URL('spec/keywords.json', root), 'utf8')).entries as Entry[];
// A keyword as a token: a duration unit may follow digits (250ms), every other neighbour is a non-name character.
const word = (keyword: string) => new RegExp(`(^|[^A-Za-z_'"])${keyword}($|[^A-Za-z0-9_'"])`);

test('every keyword has its own plain summary', () => {
    // 0.5 retires the seven view words view, include, recursive, where, name, kind and path (ADR 0030) and adds expect,
    // from and within (ADR 0033). The 0.7 draft adds duration.
    assert.equal(keywords.length, 77);
    const seen = new Map<string, string>();
    for (const entry of keywords) {
        const summary = entry.summary ?? '';
        assert.ok(summary.length > 0, `${entry.keyword} has no summary`);
        assert.equal(summary, help[entry.keyword].summary, `${entry.keyword}: stale spec/keywords.json`);
        assert.doesNotMatch(summary, /grammar contexts|normative|see its/i, `${entry.keyword} has a placeholder summary`);
        assert.doesNotMatch(summary.replace(/"[^"]*"/g, ''), /[:;]/, `${entry.keyword}: no colon or semicolon constructions`);
        assert.match(summary, /^[A-Z][^]*\.$/, `${entry.keyword}: a sentence`);
        assert.doesNotMatch(summary.slice(0, -1), /[.!?](\s|$)/, `${entry.keyword}: one sentence`);
        assert.equal(entry.where, help[entry.keyword].where, `${entry.keyword}: stale spec/keywords.json`);
        assert.equal(seen.get(summary), undefined, `${entry.keyword} shares its summary with ${seen.get(summary)}`);
        seen.set(summary, entry.keyword);
        if (entry.where !== undefined) assert.doesNotMatch(entry.where.replace(/Swaml::\w+/g, ''), /[A-Z][a-z]+[A-Z]|::/, `${entry.keyword}: where names no grammar rule`);
    }
});

test('every keyword example is used and valid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-keyword-help-'));
    try {
        const files = new Map<string, string>();
        for (const entry of keywords) {
            const h = help[entry.keyword], usage = entry.usage ?? '';
            assert.equal(usage, h.example, `${entry.keyword}: stale spec/keywords.json`);
            assert.match(usage, word(entry.keyword === 'use' || entry.keyword === 'case' ? 'use case' : entry.keyword), `${entry.keyword} does not appear in its example`);
            assert.equal(h.model.split('$EXAMPLE').length, 2, `${entry.keyword}: the model holds $EXAMPLE once`);
            // One workspace for all models: each package gets its own name.
            const source = h.model.replace('$EXAMPLE', usage).replace(/^package (Example|Hello) \{/, `package 'Keyword ${entry.keyword}' {`);
            assert.notEqual(source, h.model.replace('$EXAMPLE', usage), `${entry.keyword}: the model starts with package Example`);
            const file = join(dir, `${entry.keyword}.swaml`);
            writeFileSync(file, source);
            files.set(file, entry.keyword);
        }
        const cli = spawnSync(process.execPath, [fileURLToPath(new URL('out/src/cli/main.js', root)), '--json', ...files.keys()], { encoding: 'utf8' });
        const report = JSON.parse(cli.stdout) as { errorCount: number; diagnostics: { uri: string; code: string; severity: number; message: string }[] };
        const byKeyword = new Map<string, string[]>();
        for (const d of report.diagnostics) {
            const keyword = [...files].find(([file]) => fileURLToPath(d.uri).toLowerCase() === file.toLowerCase())?.[1] ?? d.uri;
            byKeyword.set(keyword, [...byKeyword.get(keyword) ?? [], `${d.severity === 1 ? 'error' : d.severity === 2 ? 'warning' : 'information'} ${d.code}: ${d.message}`]);
        }
        for (const entry of keywords)
            assert.deepEqual(byKeyword.get(entry.keyword) ?? [], (help[entry.keyword].warnings ?? []).map(code => byKeyword.get(entry.keyword)?.find(m => m.startsWith(`warning ${code}:`)) ?? `warning ${code}`), `${entry.keyword} example`);
        assert.equal(report.errorCount, 0);
        assert.equal(byKeyword.size, keywords.filter(e => help[e.keyword].warnings).length);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
