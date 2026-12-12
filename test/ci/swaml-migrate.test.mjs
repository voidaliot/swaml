import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../../out/src/cli/main.js', import.meta.url));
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
        writeFileSync(join(dir, name), from);
    }
    return dir;
};
const old = 'package Sw { import Swaml::Views; component Root {} view v: General of Root; }\n';

test('a view import keeps CRLF, and running again leaves the file alone', () => {
    const dir = workspace({ 'a.swaml': old.replace('\n', '\r\n') });
    const res = swaml(dir, '--write', 'a.swaml');
    assert.equal(res.status, 0, res.out);
    const text = readFileSync(join(dir, 'a.swaml'), 'utf8');
    assert.ok(text.endsWith('\r\n'));
    assert.doesNotMatch(text, /view v/);
    assert.equal(swaml(dir, '--write', 'a.swaml').status, 0);
    assert.equal(readFileSync(join(dir, 'a.swaml'), 'utf8'), text);
});
test('usage errors exit 2', () => {
    assert.equal(swaml(tmpdir()).status, 2);
    assert.equal(swaml(tmpdir(), '--force', 'x.swaml').status, 2);
    assert.equal(swaml(tmpdir(), 'does-not-exist.swaml').status, 2);
});

// ---------------------------------------------------------------- final-package review m7 to m10
test('m8: --write writes all files or none when a file cannot be written', () => {
    const dir = workspace({ 'a.swaml': old, 'b.swaml': old });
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
    const dir = workspace({ 'a.swaml': old });
    const r = swaml(dir, 'a.swaml', 'A.SWAML');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /1 file\(s\) and 1 side file\(s\) would change, 0 file\(s\) have nothing to migrate/);
});
