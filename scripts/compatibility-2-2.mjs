// Compatibility gates 1 and 2 of swa.ml 3.0 (rules WP1a-M01 and WP1a-M02 of docs/design/3.0-drafts/grammar.md):
// every valid 2.2 source keeps its AST and its behaviour. Both compare with fixtures under
// test/fixtures/compatibility-2-2/, recorded once with the 3.1.0 implementation (standard 2.2, profile
// swaml-reference/2.2) at the commit each fixture names, before any 3.0 change.
//
//   node scripts/compatibility-2-2.mjs ast             gate 1 (also run by test/v2/compatibility-2-2.test.ts)
//   node scripts/compatibility-2-2.mjs runs            gate 2 (run by npm run check)
//   node scripts/compatibility-2-2.mjs runs --write-traces <dir>   also writes every actual trace
//   node scripts/compatibility-2-2.mjs ast --write-projections <dir>   also writes every actual view projection
//   node scripts/compatibility-2-2.mjs ast|runs --record           records a fixture; only on the recorded implementation
//
// Gate 1 parses every repository .swaml file with the 2.2 grammar kept as swaml-2.2.langium and with the
// current grammar, and compares the ASTs after normalization N1 (see normalizeAst). ast.json holds the
// SHA-256 of each recorded file's normalized 2.2 AST, so that the kept grammar is itself checked against
// what the 3.1.0 parser produced. Gate 2 reruns every recorded run and case with its recorded options and
// compares status, full final stores, machines, deployments, verdict and message, trace length, per-kind
// counts and the SHA-256 of the canonical JSON trace (UTF-8, object keys sorted, no whitespace), with
// `profile` and `languageVersion` removed.
//
// States in the flow (docs/proposals/STATES_IN_FLOW_PROPOSAL.md 7.4): these gates are gate A, the 2.2 sources without a
// 2.2 state machine. A recorded source whose 2.2 AST holds a machine (an OperationBody with states, containsMachine) is
// excluded from every comparison here and named in the report: 3.0 no longer parses the 2.2 machine syntax, and gate B
// (scripts/compatibility-machines.mjs) runs those sources after migration instead. The recorded fixtures are unchanged.
//
// Recorded sources: a fixture names the SHA-256 of every source it was recorded from. A gate always checks
// the recorded source. When a later package deliberately changes such a file, it keeps the recorded bytes
// at test/fixtures/compatibility-2-2/sources/<path>, where the gates look first; otherwise the gate fails.
//
// swa.ml 0.4 (docs/MIGRATION_0_4.md, normalization N2): 0.4 removes the 3.2 words record, void, publish, call, times,
// idempotent and interruptible (KWR-G01) and a state rests until it is left (RST-S01), so a recorded source is read by
// the current implementation as swaml migrate writes it, in memory (migrator). The recorded 2.2 AST is compared after N2
// (normalize04), every position the current implementation reports (references, diagnostics, expression types and the
// ranges in traces) is mapped back to the recorded source through the migration's edits (sourcePositions), and a
// 0.4 port member has no idempotent field: the compared projection gives it the value its recorded source declared. A
// source with an interruptible region is excluded and named (pinned in REGION_SOURCES): migrate rewrites the region as
// states, which observe the cancellation differently, and gate D (scripts/compatibility-0-3-3.mjs) compares it with
// its 0.3.3 recording.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const fixtureDirectory = 'test/fixtures/compatibility-2-2';
/**
 * The exact sources and models the gates exclude because their 2.2 text holds a state machine (gate B runs them after
 * migration), committed in excluded-machines.json: a gate that excludes anything else, or less, fails (review 1 G-1).
 */
export const pinnedExclusions = () => JSON.parse(readFileSync(join(root, ...fixtureDirectory.split('/'), 'excluded-machines.json'), 'utf8'));
/** The failure when an exclusion list differs from its pinned list, or nothing. */
export function exclusionFailure(gate, actual, pinned) {
    const a = [...actual].sort(), p = [...pinned].sort();
    if (JSON.stringify(a) === JSON.stringify(p))
        return [];
    return [`${gate}: excludes ${JSON.stringify(a.filter(x => !p.includes(x)))} beyond and misses ${JSON.stringify(p.filter(x => !a.includes(x)))} of the pinned exclusions (test/fixtures/compatibility-2-2/excluded-machines.json)`];
}
const fixturePath = path => join(root, ...fixtureDirectory.split('/'), ...path.split('/'));
const read = path => readFileSync(join(root, ...path.split('/')), 'utf8');
export const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
/** A source's digest, with CRLF normalized to LF as .gitattributes checks sources out. */
export const sourceSha256 = text => sha256(text.replaceAll('\r\n', '\n'));

/** JSON with object keys sorted at every depth and no whitespace. */
export function canonicalJson(value) {
    return JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}

// ---------------------------------------------------------------- swa.ml 0.4: recorded sources through swaml migrate

/**
 * The recorded sources the gates exclude because they hold an interruptible region (0.4 rewrites it as states, or
 * swaml migrate refuses it; gate D compares them with 0.3.3). A gate that excludes anything else, or less, fails.
 */
export const REGION_SOURCES = ['examples/19-interruptible-function.swaml', 'examples/32-calibration-bench.swaml'];
/**
 * N3 (0.5, ADR 0030, VEW-G02): the library source itself loses its package Swaml::Views, so the recorded resolution of
 * the library read as a user source (its duplicate of the built-in Swaml::Views) and its projection (the seven view defs
 * and the positions of the elements after them) are not compared; its AST is, under N3. No user source is listed here.
 */
export const N3_LIBRARY_SOURCES = ['libraries/swaml-2.0.swaml'];
/** The one text N3 removes from a library source: the package Swaml::Views of the recorded 2.2 library, byte for byte. */
export const N3_REMOVED_LIBRARY_TEXT = 'package Swaml::Views {\n  view def General; view def Interconnect; view def Case; view def Sequence;\n  view def Grid; view def Flow; view def Timing;\n}\n';
/**
 * N3 covers the loss of package Swaml::Views and nothing else: the workspace library must be its recorded bytes with
 * exactly that package removed. Any other difference is a failure of the gate.
 */
export function n3LibraryProblem(path, recordedText, workspaceText) {
    if (recordedText.split(N3_REMOVED_LIBRARY_TEXT).length !== 2)
        return `${path}: the recorded library does not hold package Swaml::Views exactly once, so N3 does not apply to it`;
    if (workspaceText !== recordedText.replace(N3_REMOVED_LIBRARY_TEXT, ''))
        return `${path}: the library differs from its recorded bytes by more than the removed package Swaml::Views (N3 covers that package only)`;
    return undefined;
}
/**
 * The current implementation's reading of a source (N2): a source that the kept 3.2 grammar parses is migrated to 0.4
 * in memory with migrateTo0_4 (src/migrate/edition-0-4.ts), exactly as swaml migrate writes it; any other text (0.4
 * text, or text with syntax errors) is read as written. regions lists the interruptible regions migrated or refused;
 * text is undefined when one is refused.
 */
export async function migrator() {
    const { migrateTo0_4, parser3_2, migrateTo0_5, parser0_4 } = await import('../out/src/migrate/index.js');
    const parse32 = await parser3_2(), parse04 = await parser0_4(), cache = new Map();
    const clean = parsed => !parsed.lexerErrors.length && !parsed.parserErrors.length;
    return async source => {
        if (!cache.has(source)) {
            const migration = source.includes('\r') || !clean(parse32(source))
                ? { text: source, forms: [], exits: [], regions: [], refused: [] } : await migrateTo0_4(source, [], { allowTimerTies: true });
            // N3 (swa.ml 0.5, docs/MIGRATION_0_5.md): the views leave the 0.4 text as saved views, as swaml migrate writes them.
            const text04 = migration.text;
            const v = text04 !== undefined && !text04.includes('\r') && clean(parse04(text04)) ? await migrateTo0_5(text04) : undefined;
            const to04 = migration.toSource ?? (o => o);
            const combined = v && v.text !== text04 ? { ...migration, text: v.text, views: v.views, toSource: o => to04(v.toSource(o)) } : { ...migration, views: v?.views ?? [] };
            cache.set(source, { ...combined, source, regions: [...migration.regions, ...migration.refused] });
        }
        return cache.get(source);
    };
}
/**
 * Positions of a migrated text mapped back to its source: an offset, a 0-based position or range, a "line:column"
 * (1-based) reference position, and every range in a trace whose uri is the document's (library ranges stay).
 */
export function sourcePositions(migration) {
    const { source, text, toSource } = migration;
    if (!toSource || source === text)
        return { offset: o => o, position: p => p, range: r => r, trace: t => t };
    const starts = t => { const out = [0]; for (let i = 0; i < t.length; i++) if (t[i] === '\n') out.push(i + 1); return out; };
    const from = starts(text), to = starts(source);
    const positionOf = offset => { let lo = 0, hi = to.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (to[mid] <= offset) lo = mid; else hi = mid - 1; } return { line: lo, character: offset - to[lo] }; };
    const position = p => positionOf(toSource(from[p.line] + p.character));
    const range = r => ({ start: position(r.start), end: position(r.end) });
    const isRange = r => r && typeof r === 'object' && r.start && r.end && typeof r.start.line === 'number';
    const mapValue = (value, uri) => {
        if (Array.isArray(value))
            return value.map(v => mapValue(v, uri));
        if (!value || typeof value !== 'object')
            return value;
        const out = {};
        for (const [k, v] of Object.entries(value))
            out[k] = k === 'range' && isRange(v) && (value.uri === undefined || value.uri === uri) ? range(v) : mapValue(v, uri);
        return out;
    };
    return { offset: toSource, position, range, trace: (trace, uri) => mapValue(trace, uri) };
}
/**
 * N2 on a normalized 2.2 or 3.x AST: what the 0.4 reading of the migrated source parses to. A value in braces has no
 * written type (KWR-S02), on call is on receive (KWR-S01), publish is send (KWR-S03), returns void is no result, and a
 * port member has no idempotent flag (KWR-S04). The other removed forms (times, interruptible) leave nothing in the AST
 * or exclude the source.
 */
export function normalize04(node) {
    if (Array.isArray(node))
        return node.map(normalize04);
    if (!node || typeof node !== 'object' || '$ref' in node)
        return node;
    const out = {};
    for (const [key, value] of Object.entries(node)) {
        if (node.$type === 'RecordLiteral' && key === 'type' || key === 'idempotent' && node.$type === 'PortMember')
            continue;
        if (key === 'result' && value?.$type === 'TypeRef' && value.primitive === 'void' && Object.keys(value).length === 2)
            continue;
        out[key] = (key === 'kind' && value === 'call' && ['ScheduleEntry', 'ReceiveBranch'].includes(node.$type)) ? 'receive'
            : key === 'kind' && value === 'publish' && node.$type === 'Send' ? 'send' : normalize04(value);
    }
    return out;
}

/**
 * N3 (swa.ml 0.5, ADR 0030) after N2: what the 0.5 reading of the migrated source parses to. Views, view defs and imports
 * of Swaml::Views leave the source (VEW-M01): swaml migrate writes the views as saved views of the editor's side file, and
 * the projection gate selects those saved views (projector) where 3.1.0 selected the declared views.
 */
export function normalize05(node) {
    const drop = n => n && typeof n === 'object' && (n.$type === 'View' || n.$type === 'ViewDef' || n.$type === 'Import' && n.namespace === 'Swaml::Views');
    const walk = n => {
        if (Array.isArray(n))
            return n.filter(x => !drop(x)).map(walk);
        if (!n || typeof n !== 'object' || '$ref' in n)
            return n;
        const out = {};
        for (const [key, value] of Object.entries(n)) {
            const next = walk(value);
            // An empty list is no property in the compared form (normalizeAst strips empty defaults).
            if (!(Array.isArray(next) && !next.length && Array.isArray(value) && value.length))
                out[key] = next;
        }
        return out;
    };
    return walk(normalize04(node));
}

/** The bytes a fixture was recorded from: the workspace file, or its kept copy under sources/. */
export function recordedSource(path, expectedSha256) {
    for (const [file, from] of [[join(root, ...path.split('/')), path], [fixturePath('sources/' + path), `${fixtureDirectory}/sources/${path}`]]) {
        if (!existsSync(file))
            continue;
        const text = readFileSync(file, 'utf8');
        if (sourceSha256(text) === expectedSha256)
            return { text, from };
    }
    return undefined;
}
const missingSource = (path, expected) => `${path}: the recorded source (sha256 ${expected}) is neither the workspace file nor ${fixtureDirectory}/sources/${path}. `
    + 'A package that changes a recorded source keeps the recorded bytes there, so that the gate still checks them.';

/** Every repository .swaml file (tracked or untracked, not ignored), except kept fixture sources. */
/** True when a (normalized or raw) 2.2 AST contains a 2.2 state machine: an OperationBody with states. */
export function containsMachine(node) {
    for (const [key, value] of Object.entries(node ?? {})) {
        if (key.startsWith('$'))
            continue;
        for (const child of Array.isArray(value) ? value : [value])
            if (child && typeof child === 'object' && typeof child.$type === 'string' && (child.$type === 'OperationBody' && child.states?.length || containsMachine(child)))
                return true;
    }
    return false;
}
/** A test for 2.2 sources with a machine, read with the kept 2.2 grammar (v22 of parsers()); a source it does not parse has none. */
export function machineTest(v22) {
    const cache = new Map();
    return text => {
        if (!cache.has(text)) {
            const parsed = v22(text);
            cache.set(text, !parsed.errors && containsMachine(parsed.ast));
        }
        return cache.get(text);
    };
}

export function corpus() {
    const listed = execFileSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '--', '*.swaml'], { encoding: 'utf8' });
    return [...new Set(listed.split('\n').map(x => x.trim()).filter(Boolean))].filter(p => !p.startsWith(fixtureDirectory + '/')).sort();
}

// ---------------------------------------------------------------- gate 1: AST identity

/**
 * The compared form of an AST: $type and properties only, keys sorted, references as their text
 * ({$ref}), positions, containers and other $ properties removed, and empty defaults (undefined,
 * false, empty arrays) stripped. Then N1, the single normalization, applied to both sides:
 * PolicySetting{duration: d} becomes PolicySetting{value: Literal{duration: d}}.
 */
export function normalizeAst(node) {
    if (Array.isArray(node))
        return node.map(normalizeAst);
    if (!node || typeof node !== 'object')
        return node;
    if ('$refText' in node)
        return { $ref: node.$refText };
    const out = {};
    for (const key of Object.keys(node).sort()) {
        const value = node[key];
        if (key.startsWith('$') && key !== '$type' || value === undefined || value === false || Array.isArray(value) && !value.length)
            continue;
        out[key] = normalizeAst(value);
    }
    if (out.$type === 'PolicySetting' && 'duration' in out) {
        const { duration, ...rest } = out;
        return Object.fromEntries(Object.entries({ ...rest, value: { $type: 'Literal', duration } }).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    }
    return out;
}

/** Up to limit differences between two normalized ASTs, as path: expected / actual. */
export function astDifferences(expected, actual, limit = 40, path = '$', out = []) {
    if (out.length >= limit)
        return out;
    const show = v => { const s = v === undefined ? 'absent' : JSON.stringify(v); return s.length > 160 ? s.slice(0, 157) + '...' : s; };
    if (expected && actual && typeof expected === 'object' && typeof actual === 'object' && Array.isArray(expected) === Array.isArray(actual)) {
        if (Array.isArray(expected)) {
            if (expected.length !== actual.length)
                out.push(`${path}.length: expected ${expected.length}, actual ${actual.length}`);
            for (let i = 0; i < Math.min(expected.length, actual.length); i++)
                astDifferences(expected[i], actual[i], limit, `${path}[${i}]`, out);
        }
        else
            for (const key of [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort())
                astDifferences(expected[key], actual[key], limit, `${path}.${key}`, out);
    }
    else if (canonicalJson(expected) !== canonicalJson(actual))
        out.push(`${path}: expected ${show(expected)}, actual ${show(actual)}`);
    return out.slice(0, limit);
}

/** Parsers for the kept 2.2 grammar and for the current grammar. */
export async function parsers() {
    const { EmptyFileSystem } = await import('langium');
    const { createServicesForGrammar } = await import('langium/grammar');
    const { createSwamlServices } = await import('../out/src/language/swaml-module.js');
    const { SwamlValueConverter } = await import('../out/src/language/swaml-syntax.js');
    const grammar22 = readFileSync(fixturePath('swaml-2.2.langium'), 'utf8');
    const kept = await createServicesForGrammar({ grammar: grammar22, module: { parser: { ValueConverter: () => new SwamlValueConverter() } } });
    const { Swaml } = createSwamlServices(EmptyFileSystem);
    const parse = parser => text => {
        const result = parser.parse(text), errors = [...result.lexerErrors, ...result.parserErrors];
        return errors.length ? { errors: errors.map(e => `${e.token?.startLine ?? e.line ?? '?'}:${e.token?.startColumn ?? e.column ?? '?'} ${e.message}`) } : { ast: normalizeAst(result.value) };
    };
    return { kept, grammarSha256: sha256(grammar22.replaceAll('\r\n', '\n')), v22: parse(kept.parser.LangiumParser), current: parse(Swaml.parser.LangiumParser) };
}

/** Records ast.json from the current implementation; refuses unless the current grammar equals the kept 2.2 grammar. */
async function recordAst() {
    const identity = recordingIdentity();
    const grammar = read('src/language/swaml.langium').replaceAll('\r\n', '\n');
    const { grammarSha256, current } = await parsers();
    if (sha256(grammar) !== grammarSha256)
        throw Error('Record gate 1 only with the 2.2 grammar: src/language/swaml.langium differs from the kept swaml-2.2.langium.');
    const files = {};
    for (const path of corpus()) {
        const text = read(path), parsed = current(text);
        files[path] = parsed.errors
            ? { sourceSha256: sourceSha256(text), skipped: '2.2 parse errors: ' + parsed.errors.slice(0, 3).join('; ') }
            : { sourceSha256: sourceSha256(text), astSha256: sha256(canonicalJson(parsed.ast)) };
    }
    const fixture = { rule: 'WP1a-M01', recordedWith: identity, grammar: `${fixtureDirectory}/swaml-2.2.langium`, grammarSha256,
        normalization: 'Compared form: $type and properties, keys sorted, references as {$ref: text}, $-properties and empty defaults (undefined, false, []) removed; N1 rewrites PolicySetting{duration: d} to PolicySetting{value: Literal{duration: d}} on both sides.',
        astDigest: 'SHA-256 of the compared form as canonical JSON (UTF-8, object keys sorted, no whitespace).', files };
    writeFileSync(fixturePath('ast.json'), JSON.stringify(fixture, null, 2) + '\n');
    return `Recorded gate 1: ${Object.keys(files).length} files, ${Object.values(files).filter(f => f.skipped).length} skipped with 2.2 parse errors.`;
}

/**
 * Name resolution and validity of one source, as gate 1 records them: every cross-reference with its
 * position, its owner property, its text and the identity of its target (type, the JSON array of names, or
 * of owner properties for unnamed nodes, from the model root, and the defining document when it is another
 * one, or 'unresolved'); every diagnostic with severity, code, range and message; and the inferred type of
 * every typed expression, keyed by its source offset, length and node type (nested expressions of the same
 * type can start at one offset, so the length is part of the key). The source is linked and validated
 * alone, with the built-in library, as the example gate loads it.
 */
export async function analyser() {
    const { AstUtils, EmptyFileSystem } = await import('langium');
    const { parseHelper } = await import('langium/test');
    const { createSwamlServices } = await import('../out/src/language/swaml-module.js');
    const { expressionTypes } = await import('../out/src/language/semantic.js');
    // positions maps the current implementation's positions back to the recorded source (sourcePositions, N2).
    return async (path, text, positions = sourcePositions({ source: text, text })) => {
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        const document = await parseHelper(Swaml)(text, { documentUri: `file:///${path}`, validation: true });
        const self = document.uri.toString();
        const at = r => { const range = positions.range(r); return `${range.start.line + 1}:${range.start.character + 1}`; };
        const target = node => {
            const parts = [];
            for (let x = node; x?.$container; x = x.$container)
                parts.unshift(typeof x.name === 'string' ? x.name : `${x.$containerProperty}[${x.$containerIndex ?? ''}]`);
            const uri = AstUtils.getDocument(node).uri.toString();
            return `${node.$type} ${JSON.stringify(parts)}${uri === self ? '' : ' @' + uri}`;
        };
        const references = [], types = {};
        for (const node of AstUtils.streamAst(document.parseResult.value)) {
            for (const ref of AstUtils.streamReferences(node)) {
                const reference = ref.reference, resolvedNode = reference.ref;
                references.push(`${reference.$refNode ? at(reference.$refNode.range) : '?'} ${ref.container.$type}.${ref.property} ${reference.$refText} -> ${resolvedNode ? target(resolvedNode) : 'unresolved'}`);
            }
            const type = expressionTypes.get(node);
            if (type !== undefined && node.$cstNode) {
                const start = positions.offset(node.$cstNode.offset), end = positions.offset(node.$cstNode.end);
                const key = `${start}:${end - start} ${node.$type}`;
                if (key in types)
                    throw Error(`${path}: two typed expressions share the key ${key}`);
                types[key] = type;
            }
        }
        const diagnostics = (document.diagnostics ?? []).map(d => { const r = positions.range(d.range); return `${['', 'error', 'warning', 'information', 'hint'][d.severity ?? 1]} ${d.code ?? '-'} ${r.start.line + 1}:${r.start.character + 1}-${r.end.line + 1}:${r.end.character + 1} ${d.message}`; });
        return { references, diagnostics, types };
    };
}
/** N2 on recorded resolution: a value in braces names no data type in 0.4 (KWR-S02), so its type reference is gone. */
export function normalizeResolution04(recorded) {
    // N3 (0.5, ADR 0030): a view's reference to its view def leaves the source with the view (VEW-M01).
    return { ...recorded, references: recorded.references.filter(r => !/^\S+ RecordLiteral\.type /u.test(r) && !/^\S+ View\.definition /u.test(r)) };
}

/**
 * Amendments (test/fixtures/compatibility-2-2/amendments.json) are the only reviewed way to change a
 * recorded gate-1 expectation of one file, when a 3.0 rule changes it deliberately:
 * - a diagnostic's message, keeping its severity, code and range;
 * - the removal of a warning (current: null) that a cited rule retires;
 * - an expression type, to another known type.
 * Each names the file, the kind, the exact recorded value, the exact new value, the rule that requires the
 * change (a WPn-Kxx identifier defined in the 3.0 drafts or maintained chapters, never WP1a, or an ADR that
 * exists under docs/decisions) and a reason. A 2.2 source never gains an error or any new diagnostic, never
 * loses an error and never changes a diagnostic's severity, code or range: none of this is amendable.
 * References are never amended: a 2.2 name keeps its target. Behaviour (gate 2) is never amended either: no
 * 3.0 rule changes the result or trace of a 2.2 source, and a changed source keeps its recorded bytes under
 * sources/.
 */
const DIAGNOSTIC = /^(error|warning|information|hint) (\S+) (\d+:\d+-\d+:\d+) (.*)$/su;
/**
 * The rule identifiers and ADRs an amendment may cite: every WPn-Kxx identifier at the start of a table row
 * of the 3.0 drafts, the maintained chapters or the specification (where rules move as packages land them),
 * and every ADR number with a file under docs/decisions.
 */
export function knownRules(base = root) {
    const rules = new Set(), adrs = new Set(), withdrawn = new Set();
    const markdown = directory => existsSync(join(base, ...directory.split('/'))) ? readdirSync(join(base, ...directory.split('/'))).filter(f => f.endsWith('.md')).map(f => `${directory}/${f}`) : [];
    for (const path of [...markdown('docs/design/3.0-drafts'), ...markdown('docs/spec'), 'docs/LANGUAGE_SPECIFICATION.md'].filter(p => existsSync(join(base, ...p.split('/')))))
        for (const match of readFileSync(join(base, ...path.split('/')), 'utf8').matchAll(/^\| (WP\d+[a-z]?-[GSRDTLM]\d{2}) \|([^\r\n]*)/gmu))
            // Every cell after the identifier counts: a diagnostic row puts its code before the rule text.
            (match[2].split(/(?<!\\)\|/u).some(cell => WITHDRAWN.test(cell.trim())) ? withdrawn : rules).add(match[1]);
    // A rule marked deferred or rejected in any row is not a known rule, wherever else it is written.
    for (const id of withdrawn)
        rules.delete(id);
    for (const file of readdirSync(join(base, 'docs', 'decisions')))
        if (/^\d{4}-.*\.md$/u.test(file))
            adrs.add(`ADR ${file.slice(0, 4)}`);
    return { rules, adrs, withdrawn };
}
/** The marker of a deferred or rejected rule: a cell of its row after the identifier (the rule text, or the condition of a diagnostic row) starts with *Deferred.* or *Rejected.* (docs/design/3.0-drafts/README.md). */
export const WITHDRAWN = /^\*(?:Deferred|Rejected)\.\*/u;
/** One line per applied amendment for the gate-1 report: file, rule, kind and the recorded and current values. */
export function amendmentReport(amendments) {
    return amendments.map(a => `  amendment ${a.file} (${a.rule}, ${a.kind}${a.key ? ' at ' + a.key : ''}): ${JSON.stringify(a.recorded)} -> ${a.current === null ? 'removed' : JSON.stringify(a.current)}`).join('\n');
}
export function amendmentProblems(amendments, files, known = knownRules()) {
    const problems = [], seen = new Set();
    for (const [i, a] of amendments.entries()) {
        const at = `amendment ${i + 1} (${a.file ?? '?'})`;
        if (!['diagnostic', 'type'].includes(a.kind))
            problems.push(`${at}: kind must be diagnostic or type; references and behaviour are never amended`);
        if (/^WP1a-/u.test(a.rule ?? ''))
            problems.push(`${at}: WP1a rules define the gates and cannot justify an amendment`);
        else if (known.withdrawn?.has(a.rule))
            problems.push(`${at}: ${a.rule} is marked deferred or rejected and cannot justify an amendment`);
        else if (!known.rules.has(a.rule) && !known.adrs.has(a.rule))
            problems.push(`${at}: needs the rule identifier (WPn-Kxx) defined in the 3.0 drafts or chapters, or an existing ADR (ADR 00nn), that requires it; ${JSON.stringify(a.rule ?? null)} is neither`);
        if (typeof a.reason !== 'string' || !a.reason.trim())
            problems.push(`${at}: needs a reason`);
        if (typeof a.recorded !== 'string' || a.recorded === a.current || !(typeof a.current === 'string' || a.current === null && a.kind === 'diagnostic'))
            problems.push(`${at}: needs a recorded string and a different current string${a.kind === 'diagnostic' ? ' (or null to remove a warning)' : ''}`);
        else if (a.kind === 'diagnostic') {
            const old = DIAGNOSTIC.exec(a.recorded), now = a.current === null ? null : DIAGNOSTIC.exec(a.current);
            if (!old || a.current !== null && !now)
                problems.push(`${at}: diagnostics are "severity code range message"`);
            else if (a.current === null && old[1] !== 'warning')
                problems.push(`${at}: only a warning may be removed; an error stays an error`);
            else if (now && (now[1] !== old[1] || now[2] !== old[2] || now[3] !== old[3]))
                problems.push(`${at}: only the message of a diagnostic may change; severity, code and range stay as recorded`);
        }
        else if (a.kind === 'type' && (!a.current.trim() || /\?|unknown/u.test(a.current)))
            problems.push(`${at}: the new type must be a known type, not ${JSON.stringify(a.current)}`);
        const id = JSON.stringify([a.file, a.kind, a.key ?? null, a.recorded]);
        if (seen.has(id))
            problems.push(`${at}: duplicate of an earlier amendment`);
        seen.add(id);
        const file = files[a.file];
        const stale = !file || (a.kind === 'diagnostic' ? !file.diagnostics.includes(a.recorded) : a.kind === 'type' ? file.types[a.key] !== a.recorded : false);
        if (stale)
            problems.push(`${at}: stale; the recorded ${a.kind} ${a.kind === 'type' ? `at ${a.key} ` : ''}is not ${JSON.stringify(a.recorded)}`);
    }
    return problems;
}

/** Differences of references, diagnostics and expression types after the file's amendments; unused amendments fail. */
export function resolutionDifferences(path, recorded, actual, amendments = [], limit = 30) {
    const out = [], mine = amendments.filter(a => a.file === path);
    const amended = d => { const a = mine.find(x => x.kind === 'diagnostic' && x.recorded === d); return a ? a.current : d; };
    const expected = { references: recorded.references, diagnostics: recorded.diagnostics.map(amended).filter(d => d !== null),
        types: { ...recorded.types, ...Object.fromEntries(mine.filter(a => a.kind === 'type').map(a => [a.key, a.current])) } };
    const list = (label, e, a) => {
        const missing = e.filter(x => !a.includes(x)), extra = a.filter(x => !e.includes(x));
        out.push(...missing.slice(0, limit).map(x => `${label} expected, absent: ${x}`), ...extra.slice(0, limit).map(x => `${label} not in 3.1.0: ${x}`));
        if (!missing.length && !extra.length && canonicalJson(e) !== canonicalJson(a))
            out.push(`${label}s in another order`);
    };
    list('reference', expected.references, actual.references);
    list('diagnostic', expected.diagnostics, actual.diagnostics);
    for (const [key, type] of Object.entries(expected.types))
        if (actual.types[key] !== type && out.length < 3 * limit)
            out.push(`expression type at ${key}: expected ${type}, actual ${actual.types[key] ?? 'none'}`);
    for (const a of mine) {
        const unused = a.kind === 'type' ? actual.types[a.key] !== a.current : a.current === null ? actual.diagnostics.includes(a.recorded) : !actual.diagnostics.includes(a.current);
        if (unused)
            out.push(`unused amendment: ${a.current === null ? `the removed diagnostic ${JSON.stringify(a.recorded)} is still produced` : `the current ${a.kind} ${JSON.stringify(a.current)} is not produced`}`);
    }
    return out;
}

/** The fixture body with one line per file. */
function perFileJson(fixture, files) {
    const head = JSON.stringify({ ...fixture, files: '@' }, null, 2);
    return head.replace('"files": "@"', '"files": {\n' + Object.entries(files).map(([p, f]) => `    ${JSON.stringify(p)}: ${JSON.stringify(f)}`).join(',\n') + '\n  }') + '\n';
}
const scriptIdentity = () => `scripts/compatibility-2-2.mjs sha256 ${sourceSha256(read('scripts/compatibility-2-2.mjs'))}`;

/** Records resolution.json from the 3.1.0 implementation, once: references, diagnostics and types of every corpus file. */
async function recordResolution() {
    const identity = recordingIdentity(), { current } = await parsers(), analyse = await analyser(), files = {};
    for (const path of corpus()) {
        const text = read(path), parsed = current(text);
        files[path] = { sourceSha256: sourceSha256(text), ...(parsed.errors ? { skipped: '2.2 parse errors: ' + parsed.errors.slice(0, 3).join('; ') } : { astSha256: sha256(canonicalJson(parsed.ast)) }), ...await analyse(path, text) };
    }
    const fixture = { rule: 'WP1a-M01 (resolution and validity)', recordedWith: { ...identity, script: scriptIdentity() },
        format: 'Per corpus file: source and AST digests as in ast.json; references as "line:column Owner.property text -> TargetType [names][ @document]"; diagnostics as "severity code start-end message"; types as {"offset:length NodeType": inferred type}.' };
    writeFileSync(fixturePath('resolution.json'), perFileJson(fixture, files));
    const total = key => Object.values(files).reduce((n, f) => n + (Array.isArray(f[key]) ? f[key].length : Object.keys(f[key]).length), 0);
    return `Recorded gate 1 resolution: ${Object.keys(files).length} files, ${total('references')} references, ${total('diagnostics')} diagnostics, ${total('types')} typed expressions.`;
}

/**
 * The view semantics of one source: the projection of the whole model (projectModel, which the seven views
 * draw from), every view candidate (viewCandidates) and the selection of every declared view (selectView,
 * view filters included). Stored as the digest of the whole projection, per group of nodes and of edges
 * (kind and top-level owner) their count and a short digest, the digest and count of the candidates, and
 * the selected paths of every view, so a mismatch names the group or view that changed. With full, the
 * result also carries the actual projection, candidates and views (not recorded) for a readable diff.
 */
export async function projector({ full = false } = {}) {
    const { EmptyFileSystem } = await import('langium');
    const { parseHelper } = await import('langium/test');
    const { createSwamlServices, selectView, viewCandidates } = await import('../out/src/language/swaml-module.js');
    const { projectModel } = await import('../out/src/language/projection.js');
    const short = value => sha256(canonicalJson(value)).slice(0, 16);
    // N2, for a migrated source (migration given): every projected port member gets idempotent, true for the member names
    // the recorded source declared idempotent, as the 3.1.0 projection had it; a node's source range is mapped back to the
    // recorded source and its code is the recorded text there; a schedule entry's code is its recorded text, and an entry
    // written on call keeps the trigger call. Without a migration it projects as the current implementation does.
    return async (path, text, migration) => {
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        const document = await parseHelper(Swaml)(text, { documentUri: `file:///${path}`, validation: true });
        if (document.parseResult.parserErrors.length || document.parseResult.lexerErrors.length)
            return { skipped: 'parse errors' };
        const model = document.parseResult.value, out = {};
        try {
            const { languageVersion: _ignored, ...projected } = projectModel([model]);
            const projection = migration ? recordedProjection(projected, model, migration) : projected;
            const candidates = viewCandidates([model]).map(c => `${c.kind} ${c.path} ${c.definition}`);
            // N3 (0.5): the views of a migrated source are its saved views (migration.views), selected by the language package.
            const views = Object.fromEntries((migration?.views ?? []).map(v => [`${v.package}::${v.name}`, selectView(v, [model]).map(s => s.path)]));
            out.projectionSha256 = sha256(canonicalJson(projection));
            // Grouped by kind and top-level owner, so a mismatch names the group and its count without storing every id.
            const groups = items => { const g = {}; for (const x of items) (g[`${x.kind} ${x.id.split('.')[0]}`] ??= []).push(x); return Object.fromEntries(Object.entries(g).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => [k, `${v.length} ${short(v)}`])); };
            out.nodes = groups(projection.nodes);
            out.edges = groups(projection.edges);
            out.candidates = short(candidates);
            out.candidateCount = candidates.length;
            out.views = views;
            if (full)
                Object.defineProperty(out, 'full', { value: { projection, candidates, views }, enumerable: false });
        }
        catch (error) {
            out.error = String(error instanceof Error ? error.message : error);
        }
        return out;
    };
}

/** N2 of a projection of a migrated source (see projector). */
function recordedProjection(projected, model, migration) {
    const positions = sourcePositions(migration), idempotent = idempotentMembers(migration.ast), entries = new Map();
    const recordedText = node => migration.source.slice(positions.offset(node.$cstNode.offset), positions.offset(node.$cstNode.end));
    const walk = node => { if (node.$type === 'ScheduleEntry') entries.set(node.$cstNode.text, recordedText(node)); for (const [key, value] of Object.entries(node)) if (!key.startsWith('$')) for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === 'object' && typeof child.$type === 'string') walk(child); };
    walk(model);
    const nodes = projected.nodes.map(n => {
        const out = { ...n };
        if (n.source?.range) {
            const range = positions.range(n.source.range);
            out.source = { ...n.source, range };
            const starts = [0];
            for (let i = 0; i < migration.source.length; i++) if (migration.source[i] === '\n') starts.push(i + 1);
            out.code = migration.source.slice(starts[range.start.line] + range.start.character, starts[range.end.line] + range.end.character);
        }
        if (n.ports)
            out.ports = n.ports.map(p => ({ ...p, members: p.members.map(m => ({ ...m, idempotent: idempotent.has(m.name) })) }));
        if (n.schedule)
            out.schedule = n.schedule.map(e => { const code = entries.get(e.code) ?? e.code; return { ...e, code, trigger: /^on\s+call\b/u.test(code) ? e.trigger.replace(/^receive /u, 'call ') : e.trigger }; });
        return out;
    });
    return { ...projected, nodes };
}
/** The port member names declared idempotent in a normalized 2.2 or 3.x AST (N2 of projections). */
export function idempotentMembers(ast) {
    const names = new Set(), walk = node => {
        if (Array.isArray(node))
            return node.forEach(walk);
        if (!node || typeof node !== 'object')
            return;
        if (node.$type === 'PortMember' && node.idempotent)
            names.add(node.name);
        Object.values(node).forEach(walk);
    };
    walk(ast);
    return names;
}
/** The failure when the sources excluded for an interruptible region differ from REGION_SOURCES, or nothing. */
export function regionFailure(gate, actual) {
    const a = [...actual].sort(), p = [...REGION_SOURCES].sort();
    return JSON.stringify(a) === JSON.stringify(p) ? [] : [`${gate}: excludes ${JSON.stringify(a.filter(x => !p.includes(x)))} beyond and misses ${JSON.stringify(p.filter(x => !a.includes(x)))} of the sources with an interruptible region (REGION_SOURCES)`];
}

function projectionDifferences(expected, actual, limit = 30) {
    const out = [];
    for (const key of ['skipped', 'error', 'candidates', 'candidateCount'])
        if (canonicalJson(expected[key]) !== canonicalJson(actual[key]))
            out.push(`${key}: expected ${JSON.stringify(expected[key])}, actual ${JSON.stringify(actual[key])}`);
    for (const kind of ['nodes', 'edges']) {
        const e = expected[kind] ?? {}, a = actual[kind] ?? {};
        for (const id of [...new Set([...Object.keys(e), ...Object.keys(a)])].filter(id => e[id] !== a[id]).slice(0, limit))
            out.push(`${kind.slice(0, -1)} group ${id}: expected ${e[id] ?? 'absent'}, actual ${a[id] ?? 'absent'} (count and digest)`);
    }
    for (const view of [...new Set([...Object.keys(expected.views ?? {}), ...Object.keys(actual.views ?? {})])])
        if (canonicalJson(expected.views?.[view]) !== canonicalJson(actual.views?.[view]))
            out.push(`view ${view}: expected ${JSON.stringify(expected.views?.[view])}, actual ${JSON.stringify(actual.views?.[view])}`);
    if (!out.length && expected.projectionSha256 !== actual.projectionSha256)
        out.push(`projection: expected sha256 ${expected.projectionSha256}, actual ${actual.projectionSha256} (node and edge order or a top-level field differs)`);
    return out;
}

/** Records projection.json from the 3.1.0 implementation, once. */
async function recordProjection() {
    const identity = recordingIdentity(), project = await projector(), files = {};
    for (const path of corpus()) {
        const text = read(path);
        files[path] = { sourceSha256: sourceSha256(text), ...await project(path, text) };
    }
    const fixture = { rule: 'WP1a-M01 (view projections)', recordedWith: { ...identity, script: scriptIdentity() },
        format: 'Per corpus file: SHA-256 of projectModel without languageVersion (canonical JSON); per group of projection nodes and of edges (kind and top-level owner) their count and the first 16 hex digits of their digest; the digest and count of viewCandidates as "kind path definition"; and the selected paths of every declared view.' };
    writeFileSync(fixturePath('projection.json'), perFileJson(fixture, files));
    return `Recorded gate 1 projections: ${Object.keys(files).length} files, ${Object.values(files).reduce((n, f) => n + Object.keys(f.nodes ?? {}).length, 0)} node groups, ${Object.values(files).reduce((n, f) => n + Object.keys(f.views ?? {}).length, 0)} declared views.`;
}

/**
 * Gate 1. Every recorded file's recorded source must parse with the current grammar and with the kept
 * 2.2 grammar to its recorded AST digest; every current corpus file that parses with the 2.2 grammar
 * must parse to the same AST with the current grammar. Each recorded source also keeps its references,
 * diagnostics and expression types (after amendments) and its view projections. Returns the report and
 * its failures.
 */
export async function checkAst({ writeProjections } = {}) {
    const fixture = JSON.parse(readFileSync(fixturePath('ast.json'), 'utf8'));
    // resolution.json and projection.json, recorded once later from the same 3.1.0 commit, add files that ast.json does not hold.
    const optional = name => existsSync(fixturePath(name)) ? JSON.parse(readFileSync(fixturePath(name), 'utf8')) : undefined;
    const resolution = optional('resolution.json'), projection = optional('projection.json'), amendments = optional('amendments.json')?.amendments ?? [];
    const recordedFiles = { ...Object.fromEntries(Object.entries(resolution?.files ?? {}).map(([p, f]) => [p, { sourceSha256: f.sourceSha256, ...(f.skipped ? { skipped: f.skipped } : { astSha256: f.astSha256 }) }])), ...fixture.files };
    const { grammarSha256, v22, current } = await parsers();
    const failures = [], skipped = new Map(), compared = new Set(), identical = new Set(), excluded = new Set(), regions = new Set(), hasMachine = machineTest(v22), migrate = await migrator();
    if (grammarSha256 !== fixture.grammarSha256)
        failures.push(`The kept 2.2 grammar changed: sha256 ${grammarSha256}, recorded ${fixture.grammarSha256}. The 2.2 grammar fixture is never edited.`);
    for (const [path, f] of Object.entries(fixture.files))
        if (resolution?.files[path] && canonicalJson([f.sourceSha256, f.astSha256 ?? null, !!f.skipped]) !== canonicalJson([resolution.files[path].sourceSha256, resolution.files[path].astSha256 ?? null, !!resolution.files[path].skipped]))
            failures.push(`${path}: ast.json and resolution.json record different source or AST digests`);
    // label names the bytes compared: the workspace path, or the kept copy of a recorded source.
    const compare = async (path, label, text, recorded) => {
        const old = v22(text), before = failures.length;
        if (!old.errors && containsMachine(old.ast))
            return void excluded.add(path);
        const migration = await migrate(text);
        if (migration.regions.length)
            return void regions.add(path);
        const now = current(migration.text);
        compared.add(path);
        if (old.errors) {
            if (recorded && !recorded.skipped)
                failures.push(`${label}: the kept 2.2 grammar no longer parses the recorded source: ${old.errors.slice(0, 3).join('; ')}`);
            skipped.set(label, old.errors[0]);
            return;
        }
        if (recorded?.skipped)
            failures.push(`${label}: recorded as a 2.2 parse error, but the kept 2.2 grammar now parses it`);
        if (now.errors)
            return failures.push(`${label}: parses with the 2.2 grammar but not with the current grammar: ${now.errors.slice(0, 3).join('; ')}`);
        // The kept 2.2 grammar reproduces the recorded 3.1.0 AST; the 0.4 reading of the migrated source is that AST after N2.
        const oldDigest = sha256(canonicalJson(old.ast)), expected = normalize05(old.ast), expectedDigest = sha256(canonicalJson(expected)), nowDigest = sha256(canonicalJson(now.ast));
        if (recorded && oldDigest !== recorded.astSha256)
            failures.push(`${label}: the kept 2.2 grammar no longer reproduces the recorded 3.1.0 AST (digest ${oldDigest}, recorded ${recorded.astSha256})`);
        if (expectedDigest !== nowDigest)
            failures.push(`${label}: AST differs from 2.2 after N1 and N2 (2.2 digest ${oldDigest}, after N2 ${expectedDigest}, current ${nowDigest}${recorded ? `, recorded ${recorded.astSha256}` : ''}):\n    `
                + astDifferences(expected, now.ast).join('\n    '));
        if (failures.length === before)
            identical.add(label);
    };
    for (const [path, recorded] of Object.entries(recordedFiles)) {
        const source = recordedSource(path, recorded.sourceSha256);
        if (!source)
            failures.push(missingSource(path, recorded.sourceSha256));
        else
            await compare(path, source.from, source.text, recorded);
    }
    for (const path of corpus()) {
        const text = read(path);
        if (recordedFiles[path]?.sourceSha256 !== sourceSha256(text))
            await compare(path, path, text, undefined);
    }
    let resolved = 0, projected = 0;
    const libraries = new Set();
    for (const [name, data] of [['resolution.json', resolution], ['projection.json', projection]]) {
        if (!data)
            failures.push(`Missing ${fixtureDirectory}/${name}.`);
        else if (data.recordedWith.commit !== fixture.recordedWith.commit)
            failures.push(`${name} was recorded at ${data.recordedWith.commit}, ast.json at ${fixture.recordedWith.commit}; both must name the same 3.1.0 commit.`);
    }
    if (resolution) {
        failures.push(...amendmentProblems(amendments, resolution.files));
        const analyse = await analyser();
        for (const [path, recorded] of Object.entries(resolution.files)) {
            const source = recordedSource(path, recorded.sourceSha256);
            if (!source)
                continue; // already reported as a missing recorded source
            const migration = await migrate(source.text);
            if (hasMachine(source.text) || migration.regions.length)
                continue; // gate B, gate D
            if (N3_LIBRARY_SOURCES.includes(path)) {
                const problem = n3LibraryProblem(path, source.text, read(path));
                if (problem)
                    failures.push(problem);
                libraries.add(path);
                continue;
            }
            const differences = resolutionDifferences(path, normalizeResolution04(recorded), await analyse(path, migration.text, sourcePositions(migration)), amendments);
            if (differences.length)
                failures.push(`${source.from}: name resolution or validation differs from 3.1.0:\n    ${differences.join('\n    ')}`);
            else
                resolved++;
        }
    }
    if (projection) {
        const project = await projector({ full: true }), projectionDirectory = writeProjections ?? join(root, 'out', 'compatibility-2-2', 'projections');
        const writeProjection = (path, actual) => {
            const file = join(projectionDirectory, path.replace(/[^\w.-]+/g, '_') + '.projection.json');
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, JSON.stringify(actual.full ?? actual, null, 1) + '\n');
            return file;
        };
        for (const [path, recorded] of Object.entries(projection.files)) {
            const source = recordedSource(path, recorded.sourceSha256);
            if (!source) {
                if (!recordedFiles[path])
                    failures.push(missingSource(path, recorded.sourceSha256));
                continue;
            }
            const migration = await migrate(source.text);
            if (hasMachine(source.text) || migration.regions.length)
                continue; // gate B, gate D
            if (N3_LIBRARY_SOURCES.includes(path)) {
                libraries.add(path);
                continue;
            }
            const actual = await project(path, migration.text, { ...migration, ast: v22(source.text).ast }), differences = projectionDifferences(recorded, actual);
            if (writeProjections)
                writeProjection(path, actual);
            if (differences.length)
                failures.push(`${source.from}: view projections differ from 3.1.0:\n    ${differences.join('\n    ')}\n    actual projection written to ${writeProjection(path, actual)}; write the 3.1.0 projection with --write-projections in a worktree of 213f583 to diff it`);
            else
                projected++;
        }
    }
    const report = `Gate 1 (AST identity under N1 and N2, read through swaml migrate): ${identical.size} sources identical to 2.2, ${skipped.size} skipped with 2.2 parse errors`
        + (skipped.size ? ` (${[...skipped.keys()].join(', ')})` : '') + `; ${resolved} sources keep the recorded references, diagnostics and expression types (${amendments.length} amendments); ${projected} keep their view projections; ${failures.length} differences.`
        + (amendments.length ? '\nApplied amendments:\n' + amendmentReport(amendments) : '')
        + `\nExcluded (2.2 sources with a state machine; gate B runs them after migration): ${excluded.size}${excluded.size ? ` (${[...excluded].sort().join(', ')})` : ''}.`
        + `\nExcluded (sources with an interruptible region; gate D compares them with 0.3.3): ${regions.size}${regions.size ? ` (${[...regions].sort().join(', ')})` : ''}.`
        + `\nCompared by AST only (N3, ADR 0030: the library source loses Swaml::Views): ${libraries.size}${libraries.size ? ` (${[...libraries].sort().join(', ')})` : ''}.`;
    failures.push(...exclusionFailure('gate 1', excluded, pinnedExclusions().gate1), ...regionFailure('gate 1', regions));
    return { report, failures, compared: [...compared], skipped: [...skipped.keys()], excluded: [...excluded] };
}

// ---------------------------------------------------------------- gate 2: behaviour identity

const IGNORED = ['profile', 'languageVersion'];
const without = (object, keys) => Object.fromEntries(Object.entries(object).filter(([k]) => !keys.includes(k)));
/** The trace compared by gate 2: every observation with profile and languageVersion removed. */
export const comparedTrace = trace => trace.map(event => without(event, IGNORED));

/** The compared summary of one run: everything but options, sources and the trace itself, plus the trace digest. */
function runSummary(run) {
    const trace = comparedTrace(run.trace), kinds = {};
    for (const event of trace)
        kinds[event.kind] = (kinds[event.kind] ?? 0) + 1;
    // run.options holds the options the run applied, with the simulator's defaults filled in.
    const { options, sources: _sources, trace: _trace, ...rest } = without(run, IGNORED);
    return { summary: { ...rest, resolvedOptions: options, traceLength: trace.length, traceKinds: Object.fromEntries(Object.entries(kinds).sort()), traceSha256: sha256(canonicalJson(trace)) }, trace };
}
/** The compared result of one case: its verdict fields and, for an executable case, its run. */
function caseSummary(result) {
    const { run, ...fields } = result;
    return run ? { fields: without(fields, IGNORED), ...runSummary(run) } : { fields: without(fields, IGNORED) };
}

/**
 * Loads a source as the current implementation reads it: migrated to 0.4 in memory (N2). The models carry positions,
 * which maps the ranges of a trace back to the source.
 */
export async function loader() {
    const { EmptyFileSystem } = await import('langium');
    const { parseHelper } = await import('langium/test');
    const { createSwamlServices } = await import('../out/src/language/swaml-module.js');
    const migrate = await migrator();
    return async (model, source) => {
        const migration = await migrate(source);
        if (migration.text === undefined)
            throw Error(`${model}: swaml migrate refuses it: ${migration.refused.map(r => r.reason).join('; ')}`);
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        const document = await parseHelper(Swaml)(migration.text, { documentUri: `file:///${model}`, validation: true });
        const errors = document.diagnostics?.filter(d => d.severity === 1) ?? [];
        if (errors.length)
            throw Error(`${model}: ${errors.map(e => e.message).join('; ')}`);
        const positions = sourcePositions(migration), uri = document.uri.toString();
        return Object.assign([document.parseResult.value], { remap: trace => positions.trace(trace, uri) });
    };
}
async function walk(directory) {
    const files = [];
    for (const e of readdirSync(join(root, ...directory.split('/')), { withFileTypes: true })) {
        if (e.name === 'invalid')
            continue;
        if (e.isDirectory())
            files.push(...await walk(directory + e.name + '/'));
        else if (e.name.endsWith('.swaml'))
            files.push(directory + e.name);
    }
    return files;
}

/** The runs of runs.json and every case of every complete example, with their resolved options. */
async function currentSubjects() {
    const { caseOptions } = await import('./simulation-cases.mjs');
    const runs = JSON.parse(read('examples/simulation/runs.json')), cases = JSON.parse(read('examples/simulation/cases.json'));
    const subjects = runs.map(run => ({ id: `run ${run.case ?? run.target} of ${run.model}`, model: run.model, ...(run.case ? { case: run.case } : { target: run.target }), options: JSON.parse(read(run.options)) }));
    for (const model of (await walk('examples/')).sort())
        subjects.push({ id: `cases of ${model}`, model, tests: true, options: caseOptions(cases, model) });
    return subjects;
}

/** Runs one subject and yields [id, summary, trace] for each result. */
export async function* execute(subject, text, load) {
    const { runCase, eachTest, simulate } = await import('../out/src/simulation/simulator.js');
    const models = await load(subject.model, text), remap = models.remap ?? (trace => trace);
    // Trace ranges are positions of the recorded source (N2).
    const run = r => ({ ...r, trace: remap(r.trace) }), result = r => r.run ? { ...r, run: run(r.run) } : r;
    if (subject.tests) {
        for (const r of eachTest(models, subject.options))
            yield [`case ${r.case} of ${subject.model}`, caseSummary(result(r))];
    }
    else if (subject.case)
        yield [subject.id, caseSummary(result(runCase(models, subject.case, subject.options)))];
    else
        yield [subject.id, runSummary(run(simulate(models, subject.target, subject.options)))];
}

function recordingIdentity() {
    const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
    const implementation = ['src', 'libraries', 'langium-config.json', 'package-lock.json'];
    const pkg = JSON.parse(read('package.json')), committed = JSON.parse(git('show', 'HEAD:package.json')), edition = read('src/language/edition.ts');
    const manifest = p => canonicalJson([p.version, p.dependencies, p.devDependencies, p.exports]);
    if (git('status', '--porcelain', '--', ...implementation) || manifest(pkg) !== manifest(committed))
        throw Error('Record only from a committed implementation: src, libraries, the lockfile or the package version and dependencies have uncommitted changes.');
    return { implementation: pkg.version, commit: git('rev-parse', 'HEAD'), languageVersion: /SWAML_LANGUAGE_VERSION = '([^']+)'/.exec(edition)[1],
        profile: /SWAML_REFERENCE_PROFILE = '([^']+)'/.exec(edition)[1], node: process.version };
}

async function recordRuns() {
    const identity = recordingIdentity(), load = await loader(), sources = {}, entries = [];
    for (const subject of await currentSubjects()) {
        const text = read(subject.model);
        sources[subject.model] = sourceSha256(text);
        for await (const [id, actual] of execute(subject, text, load))
            entries.push({ id, kind: subject.tests ? 'case' : 'run', model: subject.model, ...(subject.target ? { target: subject.target } : { case: subject.case ?? actual.fields.case }),
                options: subject.options, ...(actual.fields ? { verdict: actual.fields } : {}), ...(actual.summary ? { run: actual.summary } : {}) });
    }
    const fixture = { rule: 'WP1a-M02', recordedWith: identity, ignored: IGNORED,
        traceDigest: 'SHA-256 of the trace as canonical JSON (UTF-8, object keys sorted, no whitespace) after profile and languageVersion are removed from every observation.',
        sources: Object.fromEntries(Object.entries(sources).sort()), entries };
    // One entry per line: the full stores make the file large, and a line per run or case keeps it diffable.
    const text = JSON.stringify({ ...fixture, entries: [] }, null, 2).replace(/"entries": \[\]\n\}$/u, '"entries": [\n' + entries.map(e => '    ' + JSON.stringify(e)).join(',\n') + '\n  ]\n}');
    writeFileSync(fixturePath('behaviour.json'), text + '\n');
    return `Recorded gate 2: ${entries.length} runs and cases from ${Object.keys(sources).length} models.`;
}

/** Every difference between a recorded and an actual summary, store by store and key by key. */
function summaryDifferences(expected, actual) {
    const out = [], show = v => v === undefined ? 'absent' : JSON.stringify(v);
    const keyed = (label, e = {}, a = {}) => {
        for (const key of [...new Set([...Object.keys(e), ...Object.keys(a)])].sort())
            if (canonicalJson(e[key]) !== canonicalJson(a[key]))
                out.push(`${label} ${key}: expected ${show(e[key])}, actual ${show(a[key])}`);
    };
    for (const key of [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort()) {
        if (canonicalJson(expected[key]) === canonicalJson(actual[key]))
            continue;
        if (key === 'stores')
            for (const component of [...new Set([...Object.keys(expected.stores ?? {}), ...Object.keys(actual.stores ?? {})])].sort())
                keyed(`store ${component}:`, expected.stores?.[component] ?? {}, actual.stores?.[component] ?? {});
        else if (key === 'machines' || key === 'deployments' || key === 'traceKinds')
            keyed(key === 'traceKinds' ? 'trace kind count' : key.slice(0, -1), expected[key], actual[key]);
        else if (key !== 'traceSha256' && key !== 'traceLength')
            out.push(`${key}: expected ${show(expected[key])}, actual ${show(actual[key])}`);
    }
    if (expected.traceSha256 !== actual.traceSha256)
        out.push(`trace: expected sha256 ${expected.traceSha256} (${expected.traceLength} observations), actual sha256 ${actual.traceSha256} (${actual.traceLength} observations)`);
    return out;
}

/** A run entry is its own subject; the case entries of one model run together, as swaml test runs them. */
export function subjectsOf(entries) {
    const subjects = new Map();
    for (const entry of entries) {
        const key = entry.kind === 'run' ? entry.id : `cases of ${entry.model}`;
        if (!subjects.has(key))
            subjects.set(key, entry.kind === 'run' ? { id: entry.id, model: entry.model, ...(entry.target ? { target: entry.target } : { case: entry.case }), options: entry.options }
                : { id: key, model: entry.model, tests: true, options: entry.options });
    }
    return subjects;
}

/**
 * Records behaviour-supplement.json once, from the 3.1.0 implementation: the resolved options of every
 * behaviour.json entry, which that fixture did not keep, and the complete entries of every example model
 * that behaviour.json does not hold (the gate-2 coverage example added in WP1a).
 */
async function recordRunsSupplement() {
    const identity = recordingIdentity(), load = await loader(), base = JSON.parse(readFileSync(fixturePath('behaviour.json'), 'utf8'));
    if (identity.commit !== base.recordedWith.commit)
        throw Error(`Record the supplement at the commit behaviour.json names, ${base.recordedWith.commit}; this is ${identity.commit}.`);
    const resolvedOptions = {}, sources = {}, entries = [];
    for (const subject of subjectsOf(base.entries).values()) {
        const source = recordedSource(subject.model, base.sources[subject.model]);
        for await (const [id, actual] of execute(subject, source.text, load))
            if (actual.summary)
                resolvedOptions[id] = actual.summary.resolvedOptions;
    }
    for (const subject of (await currentSubjects()).filter(s => !base.sources[s.model])) {
        const text = read(subject.model);
        sources[subject.model] = sourceSha256(text);
        for await (const [id, actual] of execute(subject, text, load))
            entries.push({ id, kind: subject.tests ? 'case' : 'run', model: subject.model, ...(subject.target ? { target: subject.target } : { case: subject.case ?? actual.fields.case }),
                options: subject.options, ...(actual.fields ? { verdict: actual.fields } : {}), ...(actual.summary ? { run: actual.summary } : {}) });
    }
    const fixture = { rule: 'WP1a-M02 (supplement)', recordedWith: { ...identity, script: `scripts/compatibility-2-2.mjs sha256 ${sourceSha256(read('scripts/compatibility-2-2.mjs'))}` }, ignored: IGNORED,
        resolvedOptions, sources: Object.fromEntries(Object.entries(sources).sort()), entries: '@' };
    const text = JSON.stringify(fixture, null, 2).replace('"entries": "@"', '"entries": [\n' + entries.map(e => '    ' + JSON.stringify(e)).join(',\n') + '\n  ]');
    writeFileSync(fixturePath('behaviour-supplement.json'), text + '\n');
    return `Recorded gate 2 supplement: resolved options of ${Object.keys(resolvedOptions).length} recorded runs; ${entries.length} runs and cases from ${Object.keys(sources).length} added models.`;
}

/** Gate 2. Reruns every recorded entry from its recorded source and options and compares it. */
export async function checkRuns({ writeTraces } = {}) {
    const base = JSON.parse(readFileSync(fixturePath('behaviour.json'), 'utf8')), load = await loader(), failures = [];
    const supplementFile = fixturePath('behaviour-supplement.json'), supplement = existsSync(supplementFile) ? JSON.parse(readFileSync(supplementFile, 'utf8')) : undefined;
    if (!supplement)
        failures.push(`Missing ${fixtureDirectory}/behaviour-supplement.json, the recorded resolved options and the coverage example.`);
    else if (supplement.recordedWith.commit !== base.recordedWith.commit)
        failures.push(`behaviour-supplement.json was recorded at ${supplement.recordedWith.commit}, behaviour.json at ${base.recordedWith.commit}; both must name the same 3.1.0 commit.`);
    // The base entries gain the resolved options the supplement recorded for them.
    const fixture = { ...base, sources: { ...base.sources, ...supplement?.sources },
        entries: [...base.entries.map(e => e.run ? { ...e, run: { ...e.run, resolvedOptions: supplement?.resolvedOptions?.[e.id] } } : e), ...supplement?.entries ?? []] };
    const seen = new Set(), recorded = new Map(fixture.entries.map(e => [e.id, e]));
    const traceDirectory = writeTraces ?? join(root, 'out', 'compatibility-2-2');
    const writeTrace = (id, trace) => {
        const file = join(traceDirectory, id.replace(/[^\w.-]+/g, '_').slice(0, 150) + '.trace.json');
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(trace, null, 1) + '\n');
        return file;
    };
    const subjects = subjectsOf(fixture.entries), hasMachine = machineTest((await parsers()).v22), excluded = new Map(), migrate = await migrator(), regions = new Map();
    let excludedSubjects = 0;
    for (const subject of subjects.values()) {
        const source = recordedSource(subject.model, fixture.sources[subject.model]);
        if (!source) {
            failures.push(missingSource(subject.model, fixture.sources[subject.model]));
            continue;
        }
        if (hasMachine(source.text)) {
            // Gate A covers 2.2 sources without machines; gate B (scripts/compatibility-machines.mjs) runs these after migration.
            excluded.set(subject.model, (excluded.get(subject.model) ?? 0) + fixture.entries.filter(e => subject.tests ? e.kind === 'case' && e.model === subject.model : e.id === subject.id).length);
            excludedSubjects++;
            continue;
        }
        if ((await migrate(source.text)).regions.length) {
            // Gate D compares sources with an interruptible region with their 0.3.3 recording.
            regions.set(subject.model, (regions.get(subject.model) ?? 0) + fixture.entries.filter(e => subject.tests ? e.kind === 'case' && e.model === subject.model : e.id === subject.id).length);
            excludedSubjects++;
            continue;
        }
        try {
            for await (const [id, actual] of execute(subject, source.text, load)) {
                seen.add(id);
                const expected = recorded.get(id);
                if (writeTraces && actual.trace)
                    writeTrace(id, actual.trace);
                if (!expected) {
                    failures.push(`${id}: not in the 2.2 fixture (a case was added to a recorded source)`);
                    continue;
                }
                const differences = [
                    ...summaryDifferences(expected.verdict ?? {}, actual.fields ?? {}).map(d => 'verdict ' + d),
                    ...summaryDifferences(expected.run ?? {}, actual.summary ?? {}),
                ];
                if (differences.length) {
                    const written = actual.trace && expected.run?.traceSha256 !== actual.summary?.traceSha256 ? `\n    actual trace written to ${writeTrace(id, actual.trace)}` : '';
                    failures.push(`${id} differs from the 2.2 fixture:\n    ${differences.join('\n    ')}${written}`);
                }
            }
        }
        catch (error) {
            failures.push(`${subject.id}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    for (const [id, entry] of recorded)
        if (!seen.has(id) && !excluded.has(entry.model) && !regions.has(entry.model) && !failures.some(f => f.startsWith(id)))
            failures.push(`${id}: recorded in the 2.2 fixture but not produced by the current run`);
    const uncovered = (await currentSubjects()).filter(s => s.tests ? !fixture.sources[s.model] : !recorded.has(s.id));
    const excludedCount = [...excluded.values()].reduce((n, k) => n + k, 0), regionCount = [...regions.values()].reduce((n, k) => n + k, 0);
    const report = `Gate 2 (behaviour identity, ignoring ${IGNORED.join(' and ')}, read through swaml migrate): ${seen.size} of ${recorded.size - excludedCount - regionCount} recorded runs and cases rerun from ${subjects.size - excludedSubjects} subjects; ${failures.length} differences.`
        + ` Excluded, 2.2 sources with a state machine (gate B runs them after migration): ${excludedCount} results of ${excluded.size} models${excluded.size ? ` (${[...excluded.keys()].sort().join(', ')})` : ''}.`
        + ` Excluded, sources with an interruptible region (gate D): ${regionCount} results of ${regions.size} models${regions.size ? ` (${[...regions.keys()].sort().join(', ')})` : ''}.`
        + (uncovered.length ? ` Not in the 2.2 fixture (not compared): ${uncovered.map(s => s.id).join(', ')}.` : '')
        + ` Recorded with ${fixture.recordedWith.implementation} at ${fixture.recordedWith.commit}.`;
    const pinned = pinnedExclusions();
    failures.push(...exclusionFailure('gate 2', excluded.keys(), pinned.gate2), ...regionFailure('gate 2', regions.keys()));
    if (excludedCount !== pinned.gate2Results)
        failures.push(`gate 2: excludes ${excludedCount} results, the pinned count is ${pinned.gate2Results}`);
    return { report, failures };
}

// ---------------------------------------------------------------- coverage of the 2.2 grammar by the gate subjects

/**
 * Which parts of the kept 2.2 grammar the models that gate 2 executes contain: every parser rule, every
 * alternative branch, every optional or repeated element of a rule and every keyword. A part is present
 * when some CST node of an executed model was produced by it. Presence is syntactic; it does not prove
 * that a run reaches the construct. Parts absent from every executed model are listed with the corpus
 * files (gate 1) that contain them.
 */
export async function coverage() {
    const { CstUtils, GrammarAST } = await import('langium');
    const { kept } = await parsers();
    const grammar = kept.Grammar, label = new Map(), parts = [];
    const text = element => element.$cstNode?.text.replace(/\s+/g, ' ') ?? element.$type;
    const add = (element, kind, name) => { label.set(element, `${kind} ${name}`); parts.push(element); };
    for (const rule of grammar.rules.filter(GrammarAST.isParserRule)) {
        add(rule, 'rule', rule.name);
        for (const element of [...(function* walk(e) { yield e; for (const c of e.elements ?? (e.terminal ? [e.terminal] : [])) yield* walk(c); })(rule.definition)]) {
            if (GrammarAST.isAlternatives(element))
                element.elements.forEach((branch, i) => add(branch, 'alternative', `${rule.name} #${i + 1}: ${text(branch)}`));
            if (element.cardinality && element !== rule.definition)
                add(element, 'optional', `${rule.name}: ${text(element)}`);
            else if (element.cardinality)
                add(element, 'optional', `${rule.name}: (${text(element)})`);
        }
    }
    const keywords = [...new Set(grammar.rules.flatMap(r => [...(function* walk(e) { if (GrammarAST.isKeyword(e)) yield e.value; for (const c of e?.elements ?? (e?.terminal ? [e.terminal] : [])) yield* walk(c); })(r.definition)]))].filter(k => /^[A-Za-z]/.test(k)).sort();
    const presence = files => {
        const seen = new Set(), words = new Set();
        for (const path of files) {
            const result = kept.parser.LangiumParser.parse(read(path));
            for (const node of CstUtils.streamCst(result.value.$cstNode)) {
                if (node.grammarSource && GrammarAST.isKeyword(node.grammarSource))
                    words.add(node.grammarSource.value);
                if (node.astNode?.$type)
                    for (const rule of grammar.rules) if (rule.name === node.astNode.$type || GrammarAST.isParserRule(rule) && rule.inferredType?.name === node.astNode.$type) seen.add(rule);
                for (let e = node.grammarSource; e && !GrammarAST.isGrammar(e); e = e.$container)
                    seen.add(e);
            }
        }
        return { seen, words };
    };
    const executed = Object.keys(JSON.parse(readFileSync(fixturePath('behaviour.json'), 'utf8')).sources)
        .concat(existsSync(fixturePath('behaviour-supplement.json')) ? Object.keys(JSON.parse(readFileSync(fixturePath('behaviour-supplement.json'), 'utf8')).sources) : []);
    const run = presence([...new Set(executed)].filter(p => existsSync(join(root, ...p.split('/')))));
    const corpusFiles = corpus().filter(p => !kept.parser.LangiumParser.parse(read(p)).parserErrors.length);
    const perFile = new Map(corpusFiles.map(p => [p, presence([p])]));
    const where = (test) => corpusFiles.filter(p => test(perFile.get(p))).map(p => p.replace(/^examples\//, ''));
    const missing = [
        ...parts.filter(e => !run.seen.has(e)).map(e => ({ part: label.get(e), corpus: where(f => f.seen.has(e)) })),
        ...keywords.filter(k => !run.words.has(k)).map(k => ({ part: `keyword ${k}`, corpus: where(f => f.words.has(k)) })),
    ];
    return { executedModels: [...new Set(executed)].length, parts: parts.length + keywords.length, missing };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === 'coverage') {
    const { executedModels, parts, missing } = await coverage();
    console.log(`2.2 grammar parts absent from all ${executedModels} models that gate 2 executes: ${missing.length} of ${parts}.`);
    for (const m of missing)
        console.log(`  ${m.part}${m.corpus.length ? `  (in the gate-1 corpus: ${m.corpus.slice(0, 4).join(', ')}${m.corpus.length > 4 ? ', ...' : ''})` : '  (not in the gate-1 corpus)'}`);
}
else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [gate, ...flags] = process.argv.slice(2), record = flags.includes('--record');
    const traces = flags.includes('--write-traces') ? resolve(flags[flags.indexOf('--write-traces') + 1] ?? '') : undefined;
    const projections = flags.includes('--write-projections') ? resolve(flags[flags.indexOf('--write-projections') + 1] ?? '') : undefined;
    if (gate !== 'ast' && gate !== 'runs')
        throw Error('Usage: node scripts/compatibility-2-2.mjs ast|runs [--record | --write-traces <dir>]');
    if (record) {
        // Each fixture file is recorded once, with the 3.1.0 implementation; a gate never passes by re-recording.
        // The later files (resolution.json, projection.json, behaviour-supplement.json) were added in the WP1a review from the same commit.
        const version = JSON.parse(read('package.json')).version;
        const order = gate === 'ast' ? ['ast.json', 'resolution.json', 'projection.json'] : ['behaviour.json', 'behaviour-supplement.json'];
        const next = order.find(f => !existsSync(fixturePath(f)));
        if (!next || version !== '3.1.0')
            throw Error(`The 2.2 compatibility fixtures are recorded once with implementation 3.1.0 (this is ${version}); they are never re-recorded.`);
        const recorders = { 'ast.json': recordAst, 'resolution.json': recordResolution, 'projection.json': recordProjection, 'behaviour.json': recordRuns, 'behaviour-supplement.json': recordRunsSupplement };
        console.log(await recorders[next]());
    }
    else {
        const { report, failures } = gate === 'ast' ? await checkAst({ writeProjections: projections }) : await checkRuns({ writeTraces: traces });
        for (const failure of failures)
            console.error(failure);
        console.log(report);
        if (failures.length)
            process.exitCode = 1;
    }
}
