/** Portable name spelling shared by the language core and hosts. No host I/O. */
import { SWAML_LANGUAGE_VERSION, editionRank } from './edition.js';
export const BASIC_NAME = /^[_a-zA-Z]\w*$/;
/** Grammar words that remain legal names outside their syntactic positions. From 3.0, view, state, in and out are contextual (WP2-S01); from 3.1, parallel (PAR-G01); 0.4 drops times (KWR-G01); 0.5 drops view, kind, name and path with views (VEW-G01) and adds expect, from and within (EXP-G01). */
export const CONTEXTUAL_KEYWORDS: ReadonlySet<string> = new Set(['associate', 'by', 'case', 'expect', 'from', 'in', 'ms', 'ns', 'out', 'parallel', 'reversed', 's', 'state', 'test', 'to', 'us', 'use', 'within']);
/** The grammar words new in 0.5, ordinary names before it and contextual from 0.5 (EXP-G01): a 0.4 name expect stays a basic name. */
export const KEYWORDS_FROM_0_5: ReadonlySet<string> = new Set(['expect', 'from', 'within']);
/** Reserved words need a quoted name, for example 'operation'. Checked against the grammar by the test suite. */
export const RESERVED_WORDS: ReadonlySet<string> = new Set(['after', 'and', 'assert', 'attribute', 'bool', 'byte', 'component', 'concurrent', 'connect', 'const', 'datatype', 'deadline', 'def', 'deploy', 'deployment', 'else', 'entry', 'enum', 'event', 'every', 'exit', 'fail', 'false', 'for', 'if', 'import', 'int', 'not', 'of', 'on', 'operation', 'optional', 'or', 'package', 'port', 'provides', 'qos', 'real', 'receive', 'redefines', 'requirement', 'requires', 'return', 'returns', 'satisfy', 'schedule', 'send', 'specializes', 'start', 'string', 'true', 'try', 'uint', 'until', 'var', 'verify', 'wait', 'while']);
/** The words that were reserved in 2.2 and are contextual from 3.0 (WP2-S01). */
export const CONTEXTUAL_FROM_3_0: ReadonlySet<string> = new Set(['in', 'out', 'state', 'view']);
/**
 * The grammar words new in 3.0 that were ordinary names in 2.2 and are contextual from their introduction. None since
 * states in the flow: WP5's defer never shipped (WP5-S01 rejected), so defer is a basic name in every edition.
 */
export const KEYWORDS_FROM_3_0: ReadonlySet<string> = new Set();
/** The grammar words new in 3.1, ordinary names before it and contextual from 3.1 (PAR-G01): a 3.0 name parallel stays a basic name. */
export const KEYWORDS_FROM_3_1: ReadonlySet<string> = new Set(['parallel']);
/**
 * The words that were reserved in 2.2 and are no words of 3.0 at all (states in the flow, proposal 4.7): a 2.2 workspace
 * still quotes them, a 3.0 workspace writes them as basic names.
 */
export const RETIRED_IN_3_0: ReadonlySet<string> = new Set(['final', 'initial', 'when']);
/**
 * The words that were reserved up to 3.2 and are no words of 0.4 at all (KWR-G01): record, void, publish, call, idempotent
 * and interruptible. A 3.2 or older workspace still quotes them, a 0.4 workspace writes them as basic names.
 */
export const RETIRED_IN_0_4: ReadonlySet<string> = new Set(['call', 'idempotent', 'interruptible', 'publish', 'record', 'void']);
/** The words that were contextual up to 3.2 and are no words of 0.4 (KWR-G01): times. */
export const CONTEXTUAL_RETIRED_IN_0_4: ReadonlySet<string> = new Set(['times']);
/**
 * The words that were reserved up to 0.4 and are no words of 0.5 (VEW-G01): include, recursive and where, the words of
 * view selections. A 0.4 or older workspace still quotes them, a 0.5 workspace writes them as basic names.
 */
export const RETIRED_IN_0_5: ReadonlySet<string> = new Set(['include', 'recursive', 'where']);
/** The words that were contextual up to 0.4 and are no words of 0.5 (VEW-G01): view and the filter fields kind, name and path. */
export const CONTEXTUAL_RETIRED_IN_0_5: ReadonlySet<string> = new Set(['kind', 'name', 'path', 'view']);
/** The reserved words of a 0.4 workspace. Checked against the kept 0.4 grammar by the test suite. */
export const RESERVED_WORDS_0_4: ReadonlySet<string> = new Set([...RESERVED_WORDS, ...RETIRED_IN_0_5]);
/** The contextual words of a 0.4 workspace. */
export const CONTEXTUAL_KEYWORDS_0_4: ReadonlySet<string> = new Set([...CONTEXTUAL_KEYWORDS, ...CONTEXTUAL_RETIRED_IN_0_5].filter(word => !KEYWORDS_FROM_0_5.has(word)));
/** The reserved words of a 3.0, 3.1 or 3.2 workspace. Checked against the kept 3.2 grammar by the test suite. */
export const RESERVED_WORDS_3_2: ReadonlySet<string> = new Set([...RESERVED_WORDS_0_4, ...RETIRED_IN_0_4]);
/** The contextual words of a 3.0, 3.1 or 3.2 workspace. */
export const CONTEXTUAL_KEYWORDS_3_2: ReadonlySet<string> = new Set([...CONTEXTUAL_KEYWORDS_0_4, ...CONTEXTUAL_RETIRED_IN_0_4]);
/** The reserved words of a 2.2 (or earlier 2.x) workspace, which still quote view, state, in and out (WP2-M01). Checked against the kept 2.2 grammar by the test suite. */
export const RESERVED_WORDS_2_2: ReadonlySet<string> = new Set([...RESERVED_WORDS_3_2, ...CONTEXTUAL_FROM_3_0, ...RETIRED_IN_3_0]);
/** The contextual words of a 2.2 workspace. */
export const CONTEXTUAL_KEYWORDS_2_2: ReadonlySet<string> = new Set([...CONTEXTUAL_KEYWORDS_3_2].filter(word => !CONTEXTUAL_FROM_3_0.has(word) && !KEYWORDS_FROM_3_0.has(word) && !KEYWORDS_FROM_3_1.has(word)));
/**
 * The swa.ml edition a name is spelled for, as MAJOR.MINOR. Name services are edition-aware (WP2-M01): a 3.0
 * workspace writes the contextual words as basic names, an earlier one keeps quoting the words reserved there.
 * The default is the edition this host selects.
 */
export type NameEdition = string;
/**
 * The spelling of names inside diagnostic messages: the 2.2 quoting, which is valid source in every 2.x edition, so a
 * 2.2 source keeps its 2.2 messages byte for byte (WP2 review H1). Every name has a 2.2 spelling (a contextual word
 * such as state is quoted, 'state', and both spellings are the same name), so diagnostics on every source, 3.0
 * sources included, spell every name this way.
 */
export const MESSAGE_SPELLING: NameEdition = '2.2';
// A non-string edition is the default: the name functions stay safe as callbacks, as in names.map(formatName) (WP2 review M1).
const editionOf = (edition: unknown): NameEdition => typeof edition === 'string' ? edition : SWAML_LANGUAGE_VERSION;
/**
 * Whether an edition is older than 3.0 (2.2 and older): such a workspace still quotes the words 3.0 made contextual or
 * retired. Editions compare by editionRank, since the editions from 0.4 on follow 3.2 (docs/RELEASE_NUMBERS.md).
 */
const before3_0 = (edition: unknown) => { const e = editionOf(edition), rank = editionRank(e); return Number.isNaN(rank) ? Number(e.split('.')[0]) < 3 : rank < editionRank('3.0'); };
/** Whether an edition is older than 0.4 (3.2 and older): such a workspace still quotes the words 0.4 retired. */
const before0_4 = (edition: unknown) => { const e = editionOf(edition), rank = editionRank(e); return Number.isNaN(rank) ? false : rank < editionRank('0.4'); };
/** Whether an edition is older than 0.5 (0.4 and older): such a workspace still quotes the words 0.5 retired. */
const before0_5 = (edition: unknown) => { const e = editionOf(edition), rank = editionRank(e); return Number.isNaN(rank) ? false : rank < editionRank('0.5'); };
/** The words that need quotes in a workspace of the given edition. */
export function reservedWords(edition: NameEdition | number = SWAML_LANGUAGE_VERSION): ReadonlySet<string> { return before3_0(edition) ? RESERVED_WORDS_2_2 : before0_4(edition) ? RESERVED_WORDS_3_2 : before0_5(edition) ? RESERVED_WORDS_0_4 : RESERVED_WORDS; }
/** True when a name can be written without quotes in a workspace of the given edition. */
export function isBasicName(name: string, edition: NameEdition | number = SWAML_LANGUAGE_VERSION): boolean { return BASIC_NAME.test(name) && !reservedWords(edition).has(name); }
/** Source spelling of one name: basic when possible, otherwise single-quoted with escapes. */
export function formatName(name: string, edition: NameEdition | number = SWAML_LANGUAGE_VERSION): string { return isBasicName(name, edition) ? name : `'${name.replace(/[\\']/g, c => '\\' + c)}'`; }
/** Source spelling of a package or qualified name such as Shop::'Order Service'. */
export function formatQualifiedName(name: string, edition: NameEdition | number = SWAML_LANGUAGE_VERSION): string { const e = editionOf(edition); return name.split('::').map(part => formatName(part, e)).join('::'); }
/** A name in single quotes with escapes, whatever its spelling, for example 'Pump'. */
export function quoteName(name: string): string { return `'${name.replace(/[\\']/g, c => '\\' + c)}'`; }
/** Index names use decoded text except where it would collide with a literal or its escaped spelling. */
export const indexText = (name: string): string => /^\d+$|^'/u.test(name) ? quoteName(name) : name;
export const indexName = (text: string): string => text.startsWith("'") ? decodeQuotedName(text) : text;
/** Source spelling of an occurrence or member path, including port family indices (PRT-S06). */
export function formatPath(path: string, edition: NameEdition | number = SWAML_LANGUAGE_VERSION): string {
    edition = editionOf(edition);
    const colon = path.lastIndexOf('::'), head = colon < 0 ? '' : formatQualifiedName(path.slice(0, colon), edition) + '::';
    return head + path.slice(colon < 0 ? 0 : colon + 2).split('.').map(part => {
        const match = /^(.*?)\[([^\]]*)\]$/u.exec(part);
        if (!match) return formatName(part, edition);
        const index = match[2];
        return formatName(match[1], edition) + '[' + (/^\d+$/u.test(index) ? index : formatName(indexName(index), edition)) + ']';
    }).join('.');
}
/** Name services bound to one edition, for hosts that pass them as callbacks: namesFor('2.2').formatName. */
export function namesFor(edition: NameEdition) {
    const e = editionOf(edition);
    return { isBasicName: (name: string) => isBasicName(name, e), formatName: (name: string) => formatName(name, e), formatQualifiedName: (name: string) => formatQualifiedName(name, e), formatPath: (path: string) => formatPath(path, e), reservedWords: reservedWords(e) };
}
/** Decodes one quoted name token, for example 'Order Service' or 'it\'s'. */
export function decodeQuotedName(token: string): string { return token.slice(1, -1).replace(/\\(['\\])/g, '$1'); }
/** Reads a name typed by a person or tool. A surrounding quote pair is optional. */
export function parseNameInput(text: string): string { const value = text.trim(); return /^'(?:[^'\\]|\\['\\])*'$/.test(value) ? decodeQuotedName(value) : value; }
/** Reads a typed path such as Shop::'Order Service'.port[2] into its decoded form. Quotes delimit names. */
export function parsePathInput(text: string): string {
    let out = '';
    const value = text.trim();
    for (let i = 0; i < value.length; i++) {
        if (value[i] !== "'") {
            out += value[i];
            continue;
        }
        let name = '';
        for (i++; i < value.length && value[i] !== "'"; i++)
            name += value[i] === '\\' && i + 1 < value.length ? value[++i] : value[i];
        out += out.trimEnd().endsWith('[') ? indexText(name) : name;
    }
    return out.replace(/\s*(::|\.|\[)\s*/g, '$1').replace(/\s*\]/g, ']');
}
/** Why a decoded name cannot be written, or undefined when it is legal. */
export function nameProblem(name: string): string | undefined {
    if (!name)
        return 'A name cannot be empty.';
    if (/[\x00-\x1F\x7F]/.test(name))
        return 'A name cannot contain control characters or line breaks.';
    if (/[.:[\]]/.test(name))
        return `A name cannot contain '.', ':', '[' or ']' because they separate paths.`;
    if (!/^\S+(?: \S+)*$/u.test(name))
        return 'A name cannot start or end with a space, repeat spaces or use other whitespace.';
    return undefined;
}
