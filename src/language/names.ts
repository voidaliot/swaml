/** Portable name spelling shared by the language core and hosts. No host I/O. */
export const BASIC_NAME = /^[_a-zA-Z]\w*$/;
/** Grammar words that remain legal names outside their syntactic positions. From 3.0, view, state, in and out are contextual (WP2-S01); from 3.1, parallel (PAR-G01); 0.4 drops times (KWR-G01); 0.5 drops view, kind, name and path with views (VEW-G01) and adds expect, from and within (EXP-G01). */
export const CONTEXTUAL_KEYWORDS: ReadonlySet<string> = new Set(['associate', 'by', 'case', 'expect', 'from', 'in', 'ms', 'ns', 'out', 'parallel', 'reversed', 's', 'state', 'test', 'to', 'us', 'use', 'within']);
/** Reserved words need a quoted name, for example 'operation'. Checked against the grammar by the test suite. */
export const RESERVED_WORDS: ReadonlySet<string> = new Set(['after', 'and', 'assert', 'attribute', 'bool', 'byte', 'component', 'concurrent', 'connect', 'const', 'datatype', 'deadline', 'def', 'deploy', 'deployment', 'duration', 'else', 'entry', 'enum', 'event', 'every', 'exit', 'fail', 'false', 'for', 'if', 'import', 'int', 'not', 'of', 'on', 'operation', 'optional', 'or', 'package', 'port', 'provides', 'qos', 'real', 'receive', 'redefines', 'requirement', 'requires', 'return', 'returns', 'satisfy', 'schedule', 'send', 'specializes', 'start', 'string', 'true', 'try', 'uint', 'until', 'var', 'verify', 'wait', 'while']);

// Preserve the diagnostic vocabulary used by existing model checks. Source
// spelling always follows the single active grammar, even as a map callback.
export const MESSAGE_SPELLING = Symbol('diagnostic');
type Spelling = typeof MESSAGE_SPELLING | number;
const diagnosticQuotes = new Set(['state', 'view', 'in', 'out', 'initial', 'final', 'when',
    'call', 'idempotent', 'interruptible', 'publish', 'record', 'void', 'include', 'recursive', 'where']);

export function reservedWords(): ReadonlySet<string> { return RESERVED_WORDS; }
export function isBasicName(name: string): boolean { return BASIC_NAME.test(name) && !RESERVED_WORDS.has(name); }
export function formatName(name: string, style?: Spelling): string {
    return isBasicName(name) && !(style === MESSAGE_SPELLING && diagnosticQuotes.has(name)) ? name : quoteName(name);
}
export function formatQualifiedName(name: string, style?: Spelling): string {
    return name.split('::').map(part => formatName(part, style)).join('::');
}
/** A name in single quotes with escapes, whatever its spelling, for example 'Pump'. */
export function quoteName(name: string): string { return `'${name.replace(/[\\']/g, c => '\\' + c)}'`; }
/** Index names use decoded text except where it would collide with a literal or its escaped spelling. */
export const indexText = (name: string): string => /^\d+$|^'/u.test(name) ? quoteName(name) : name;
export const indexName = (text: string): string => text.startsWith("'") ? decodeQuotedName(text) : text;
/** Source spelling of an occurrence or member path, including port family indices (PRT-S06). */
export function formatPath(path: string, style?: Spelling): string {
    const colon = path.lastIndexOf('::'), head = colon < 0 ? '' : formatQualifiedName(path.slice(0, colon), style) + '::';
    return head + path.slice(colon < 0 ? 0 : colon + 2).split('.').map(part => {
        const match = /^(.*?)\[([^\]]*)\]$/u.exec(part);
        if (!match) return formatName(part, style);
        const index = match[2];
        return formatName(match[1], style) + '[' + (/^\d+$/u.test(index) ? index : formatName(indexName(index), style)) + ']';
    }).join('.');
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
