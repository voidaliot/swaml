import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { AstUtils, URI } from 'langium';
import { NodeFileSystem } from 'langium/node';
import { createSwamlServices } from '../language/swaml-module.js';
import type { Model } from '../language/generated/ast.js';
import { eachTest, REFERENCE_PROFILE, simulate, type SimulationOptions } from '../simulation/simulator.js';
import { implementationIdentity } from './evidence.js';
import { LANGUAGE_VERSION } from './options.js';
/** The default horizon of swaml test: a case run stops earlier when its script completes or fails. */
export const DEFAULT_TEST_HORIZON_NS = 10000000000;
/** Loads, links and validates the supplied sources; prints errors and returns undefined when any exists. */
async function load(files: string[]): Promise<Model[] | undefined> {
    const { shared } = createSwamlServices(NodeFileSystem);
    const docs = await Promise.all(files.map(f => shared.workspace.LangiumDocuments.getOrCreateDocument(URI.file(resolve(f)))));
    await shared.workspace.DocumentBuilder.build(docs, { validation: true });
    for (const doc of docs)
        for (const d of doc.diagnostics ?? [])
            if (d.severity === 1)
                console.error(`${doc.uri.fsPath}:${d.range.start.line + 1} ${d.code ?? 'syntax'}: ${d.message}`);
    if (docs.some(d => d.diagnostics?.some(x => x.severity === 1)))
        return undefined;
    return docs.map(d => d.parseResult.value as Model);
}
const digests = (sources: { uri: string; text: string }[]) => sources.map(s => ({ uri: s.uri, sha256: createHash('sha256').update(s.text).digest('hex') }));
/**
 * Validates the supplied sources and runs one target. Without a target, the run selects the package
 * when the sources declare exactly one. Prints the result JSON and returns the process exit code.
 */
export async function runFiles(files: string[], target: string | undefined, options: SimulationOptions): Promise<number> {
    const models = await load(files);
    if (!models)
        return 1;
    if (!target) {
        const packages = models.flatMap(m => m.packages);
        if (packages.length !== 1)
            throw new Error(`Select a run target with --target Package or --target Package::component; the sources declare ${packages.length} packages.`);
        target = packages[0].name;
    }
    const result = simulate(models, target, options);
    console.log(JSON.stringify({ ...result, implementation: await implementationIdentity(), sourceDigests: digests(result.sources) }, null, 2));
    return result.status === 'violation' || result.status === 'limit' || result.outcome === 'failure-observed' ? 1 : 0;
}
type Flags = { files: string[]; values: Map<string, string>; switches: Set<string> };
/** Reads repeated-once value flags (--name value or --name=value), switches and positional files. */
function flags(args: string[], valued: string[], switches: string[] = []): Flags {
    const result: Flags = { files: [], values: new Map(), switches: new Set() };
    for (let i = 0; i < args.length; i++) {
        const arg = args[i], [flag, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
        if (valued.includes(flag)) {
            if (result.values.has(flag))
                throw new Error(`${flag} may be specified only once`);
            const v = inline ?? args[++i];
            if (v === undefined || v === '')
                throw new Error(`${flag} needs a value`);
            result.values.set(flag, v);
        }
        else if (switches.includes(arg))
            result.switches.add(arg);
        else if (arg.startsWith('-'))
            throw new Error(`Unknown option ${arg}`);
        else
            result.files.push(arg);
    }
    return result;
}
/** Reads --options file.json or --until-ns N; at most one of them. */
async function runOptions(f: Flags, fallback?: SimulationOptions): Promise<SimulationOptions | undefined> {
    const file = f.values.get('--options'), until = f.values.get('--until-ns');
    if (file !== undefined && until !== undefined)
        return undefined;
    return file ? JSON.parse(await readFile(file, 'utf8')) : until !== undefined ? { untilNs: Number(until) } : fallback;
}
/** Reads the options of swaml simulate: --target, and --options file.json or --until-ns N. */
export async function simulateCommand(args: string[]): Promise<number> {
    const f = flags(args, ['--target', '--options', '--until-ns']), options = await runOptions(f);
    if (!f.files.length || !options)
        throw new Error('Usage: swaml simulate [--language-version 0.5] [--target Package|Package::component] (--options options.json | --until-ns N) file.swaml [more files...]');
    return runFiles(f.files, f.values.get('--target'), options);
}
export const TEST_USAGE = 'Usage: swaml test [--language-version 0.5] [--package P] [--case Package::Case|Case] [--json] [--options options.json | --until-ns N] file.swaml [more files...]';
/**
 * Runs the use cases and tests of the supplied sources: swaml test. Prints a summary, or JSON
 * with --json, and returns 1 when a case fails or the sources are invalid, otherwise 0.
 */
export async function testCommand(args: string[]): Promise<number> {
    const f = flags(args, ['--package', '--case', '--options', '--until-ns'], ['--json']), options = await runOptions(f, { untilNs: DEFAULT_TEST_HORIZON_NS });
    if (!f.files.length || !options)
        throw new Error(TEST_USAGE);
    const models = await load(f.files);
    if (!models)
        return 1;
    // Cases run one at a time; text output keeps only each verdict and JSON output each case's serialized
    // text, never the run objects of earlier cases.
    const json = f.switches.has('--json'), summary = { pass: 0, fail: 0, inconclusive: 0, noChecks: 0 }, serialized: string[] = [];
    let count = 0;
    for (const r of eachTest(models, options, { package: f.values.get('--package'), case: f.values.get('--case') })) {
        count++;
        summary[r.result === 'no checks' ? 'noChecks' : r.result]++;
        if (json)
            // Indented as an element of the top-level cases array, exactly as one JSON.stringify of the report.
            serialized.push(JSON.stringify(r.run ? { ...r, run: { ...r.run, sources: undefined } } : r, null, 2).replace(/^/gm, '    '));
        else {
            const where = r.source ? ` at ${r.source}` : '';
            console.log(`${r.result.padEnd(12)} ${r.case}${r.result === 'fail' || r.result === 'inconclusive' ? `${where}: ${r.message}` : ''}`);
            // SCH-R03: after the verdict, never instead of it, the places whose equal-time order the reference run chose.
            // The wording never suggests that the list is complete: some kinds of dependence are not watched (chapter 6).
            const orders = r.run?.orderDependences, limit = r.run?.orderDependencesLimit;
            if (orders?.length) {
                const places = [...new Set(orders.map(d => d.place))], total = orders.length + (r.run!.orderDependencesOmitted ?? 0);
                console.log(`${''.padEnd(12)} ${total} order dependence(s) found, SCH-R03 (another admissible order of equal-time steps may give another result; not a verdict, and not every kind of dependence is watched): ${places.slice(0, 3).join(', ')}${places.length > 3 ? ', ...' : ''}`);
            }
            if (limit)
                console.log(`${''.padEnd(12)} order dependences not analysed past their work bound in ${limit.instants} instant(s) from ${limit.timeNs} ns${limit.run ? ', and in every instant after the last of them' : ''} (SCH-R03)`);
        }
    }
    if ((f.values.has('--package') || f.values.has('--case')) && !count)
        throw new Error(`No use case or test matches${f.values.has('--package') ? ' package ' + f.values.get('--package') : ''}${f.values.has('--case') ? ' case ' + f.values.get('--case') : ''}.`);
    if (json) {
        // The report states the supplied sources once as digests, also when no case ran.
        const sources = models.map(m => AstUtils.getDocument(m)).map(d => ({ uri: d.uri.toString(), text: d.textDocument.getText() }));
        const marker = 'swaml-cases-placeholder', report = JSON.stringify({ languageVersion: LANGUAGE_VERSION, profile: REFERENCE_PROFILE, options, summary, cases: marker, implementation: await implementationIdentity(), sourceDigests: digests(sources) }, null, 2);
        const [head, tail] = report.split(JSON.stringify(marker));
        process.stdout.write(head);
        if (serialized.length) {
            process.stdout.write('[\n');
            serialized.forEach((text, i) => process.stdout.write(text + (i + 1 < serialized.length ? ',\n' : '\n')));
            process.stdout.write('  ]');
        }
        else
            process.stdout.write('[]');
        process.stdout.write(tail + '\n');
    }
    else
        console.log(`${count} case(s): ${summary.pass} pass, ${summary.fail} fail, ${summary.inconclusive} inconclusive, ${summary.noChecks} no checks.`);
    return summary.fail ? 1 : 0;
}
