import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { EmptyFileSystem } from 'langium';
import { createSwamlServices } from '../../src/language/swaml-module.js';

const root = new URL('../../../', import.meta.url);

test('parser construction and corpus parsing print no warning', async () => {
    const corpus = () => ['examples', 'libraries'].flatMap(dir =>
        readdirSync(new URL(dir + '/', root), {recursive: true, encoding: 'utf8'}).filter(f => f.endsWith('.swaml')).map(f => dir + '/' + f));
    const printed: string[] = [], original = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
    for (const level of Object.keys(original) as (keyof typeof original)[])
        console[level] = (...args: unknown[]) => { printed.push(`console.${level}: ${args.map(String).join(' ')}`); };
    let parsed = 0;
    try {
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        for (const path of corpus()) {
            Swaml.parser.LangiumParser.parse(readFileSync(new URL(path, root), 'utf8'));
            parsed++;
        }
    }
    finally {
        Object.assign(console, original);
    }
    assert.ok(parsed > 30, 'the corpus was parsed');
    assert.deepEqual(printed, [], printed.join('\n'));
});
