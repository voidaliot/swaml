import { AstUtils, CstUtils, GrammarUtils, EmptyFileSystem, type AstNode, type CstNode, type LangiumDocument, type LeafCstNode } from 'langium';
import type { LangiumServices, RenameProvider, DefinitionProvider, ReferencesProvider } from 'langium/lsp';
import type { DefinitionParams, Location, LocationLink, Range, ReferenceParams, RenameParams, TextDocumentPositionParams, WorkspaceEdit, TextEdit } from 'vscode-languageserver';
import * as a from './generated/ast.js';
import { viewCandidates, selectView } from './presentation.js';
import { expectation, indexBinding, isLiteralIndex, segment, additionTarget, recordTypes, structureBase, body, flowStates, caseRead, caseTarget, container, endpoint, isExecutable, isPlace, placeRoot, localOperation, memberEndpoint, members, nodes, owner, packageEndpoint, portMembers, resolve, sampledReadForm, signature, packageOccurrences, type Node, type Structure } from './semantic.js';
import { decodeQuotedName, formatName, formatQualifiedName, nameProblem, parseNameInput } from './names.js';
export interface SemanticSymbol {
    key: string;
    node: AstNode;
    name: string;
    property: string;
    index?: number;
    uri: string;
    range: Range;
    type?: a.TypeRef;
}
export interface SemanticReference {
    symbol: SemanticSymbol;
    uri: string;
    range: Range;
    declaration: boolean;
    /** The reference is spelled inside a string literal, such as a view filter path. */
    literal?: boolean;
}
const property = (n: AstNode, p: string, i?: number): CstNode | undefined => GrammarUtils.findNodeForProperty(n.$cstNode, p as never, i);
/** Decoded token value: path strings concatenate these values, never the quoted spelling. */
const decoded = (leaf: LeafCstNode) => leaf.tokenType.name === 'UNRESTRICTED_NAME' ? decodeQuotedName(leaf.text) : leaf.tokenType.name === 'INT' ? String(Number(leaf.text)) : leaf.text;
/** Includes strings deliberately outside Langium's reference index. No filesystem access. */
export function semanticIndex(models: readonly a.Model[]): SemanticReference[] {
    const symbols: SemanticSymbol[] = [], refs: SemanticReference[] = [], byNode = new Map<AstNode, SemanticSymbol[]>();
    const make = (n: Node, p: string, name: string, i?: number, type?: a.TypeRef) => {
        const cst = property(n, p, i);
        if (!cst)
            return undefined;
        const uri = AstUtils.getDocument(n).uri.toString(), symbol: SemanticSymbol = { key: `${uri}#${cst.offset}`, node: n, name, property: p, index: i, uri, range: cst.range, type };
        symbols.push(symbol);
        byNode.set(n, [...(byNode.get(n) ?? []), symbol]);
        refs.push({ symbol, uri, range: cst.range, declaration: true });
        return symbol;
    };
    const symbol = (n: AstNode | undefined, p = 'name', i?: number) => n && byNode.get(n)?.find(s => s.property === p && s.index === i);
    /** The name token of a port element index p[k] inside an endpoint or call path, the first one. */
    const indexLeaf = (n: AstNode, p: string, name: string): LeafCstNode | undefined => {
        const leaves = property(n, p) ? CstUtils.flattenCst(property(n, p)!).filter(l => !l.hidden).toArray() : [];
        return leaves.find((l, i) => decoded(l) === name && leaves[i - 1]?.text === '[');
    };
    /** Declares the element index an input binds (PRT-S07) as a symbol of its own, property endpointIndex. */
    function indexSymbol(n: Node, name: string): void {
        const leaf = indexLeaf(n, 'endpoint', name);
        if (!leaf)
            return;
        const uri = AstUtils.getDocument(n).uri.toString(), symbol: SemanticSymbol = { key: `${uri}#${leaf.offset}`, node: n, name, property: 'endpointIndex', uri, range: leaf.range };
        symbols.push(symbol);
        byNode.set(n, [...(byNode.get(n) ?? []), symbol]);
        refs.push({ symbol, uri, range: leaf.range, declaration: true });
    }
    for (const model of models)
        for (const n of nodes(model)) {
            if (n.name && !a.isPolicySetting(n) && !a.isFieldValue(n))
                make(n, 'name', n.name, undefined, n.type);
            if (a.isEnumType(n))
                n.literals.forEach((v, i) => make(n, 'literals', v, i));
            // 0.5 (PRT-S07): on receive p[k].m(…) declares k, the element index, inside its endpoint.
            if ((a.isScheduleEntry(n) || a.isReceiveBranch(n) || a.isEventLine(n)) && n.endpoint && indexBinding(n.endpoint) !== undefined)
                indexSymbol(n, indexBinding(n.endpoint)!);
            if (a.isScheduleEntry(n) || a.isReceiveBranch(n) || a.isEventLine(n))
                n.bindings.forEach((v, i) => { const c = container(n), script = owner(n, a.isScenario), scripted = script && n.endpoint ? caseTarget(script, n.endpoint) : undefined, ep = scripted?.kind === 'port' ? scripted : c && n.endpoint && memberEndpoint(c, n.endpoint); make(n, 'bindings', v, i, ep ? ep.member.kind === 'attribute' ? ep.member.type : ep.member.parameters[i]?.type : undefined); });
        }
    const add = (n: AstNode, cst: CstNode | undefined, target: SemanticSymbol | undefined, start = 0, length?: number, logical?: string) => { if (!cst || !target)
        return;
        const leaves = CstUtils.flattenCst(cst).filter(l => !l.hidden).toArray(), literal = leaves.length === 1 && leaves[0].tokenType.name === 'STRING';
        if (logical !== undefined && !literal) {
            // Map decoded logical offsets to tokens. A quoted name is replaced as a whole token.
            let at = 0;
            const parts = leaves.map(leaf => { const value = decoded(leaf), part = { leaf, from: at, to: at + value.length }; at += value.length; return part; });
            const end = start + (length ?? logical.length), first = parts.find(p => p.from <= start && start < p.to), last = parts.find(p => p.from < end && end <= p.to);
            if (parts.map(p => decoded(p.leaf)).join('') === logical && first && last) {
                const quoted = (leaf: LeafCstNode) => leaf.tokenType.name === 'UNRESTRICTED_NAME';
                const from = quoted(first.leaf) ? first.leaf.offset : first.leaf.offset + start - first.from, to = quoted(last.leaf) ? last.leaf.end : last.leaf.offset + end - last.from;
                start = from - cst.offset;
                length = to - from;
            }
        }
        const d = AstUtils.getDocument(n), from = cst.offset + start; refs.push({ symbol: target, uri: d.uri.toString(), range: { start: d.textDocument.positionAt(from), end: d.textDocument.positionAt(from + (length ?? cst.length)) }, declaration: false, ...(literal ? { literal } : {}) }); };
    const native = (n: AstNode, cst: CstNode | undefined, target: AstNode | undefined) => { const s = symbol(target); if (!s || !cst)
        return; const logical = CstUtils.flattenCst(cst).filter(l => !l.hidden).map(decoded).join(''), head = logical.split('.')[0]; const offset = head.lastIndexOf(s.name); add(n, cst, s, Math.max(0, offset), s.name.length, logical); const colon = head.lastIndexOf('::'); if (colon >= 0) {
        const pkg = models.flatMap(m => m.packages).find(p => p.name === logical.slice(0, colon));
        add(n, cst, symbol(pkg), 0, colon, logical);
    } };
    const isWithin = (node: AstNode, ancestor: AstNode) => { for (let x: AstNode | undefined = node; x; x = x.$container)
        if (x === ancestor)
            return true; return false; };
    const valueSymbol = (origin: AstNode, name: string): SemanticSymbol | undefined => {
        let child = origin;
        for (let p = origin.$container; p; child = p, p = p.$container) {
            // A local declared in a state's braces is seen by the later items of that state, not by its actions or inner states (SIF-R10).
            if (a.isBlock(p) || a.isOperationBody(p) || a.isScenario(p) || a.isStateStep(p) && !a.isStateAction(child) && !a.isStateStep(child) && !a.isParallel(child)) {
                const index = child.$containerProperty === 'statements' ? child.$containerIndex ?? 0 : p.statements.length;
                const local = p.statements.slice(0, index).filter(a.isLocalVariable).reverse().find(v => v.name === name);
                if (local)
                    return symbol(local);
            }
            if ((a.isScheduleEntry(p) || a.isReceiveBranch(p) || a.isEventLine(p) && !!p.body && isWithin(origin, p.body)) && p.bindings.includes(name))
                return symbol(p, 'bindings', p.bindings.indexOf(name));
            if ((a.isScheduleEntry(p) || a.isReceiveBranch(p) || a.isEventLine(p) && !!p.body && isWithin(origin, p.body)) && p.endpoint && indexBinding(p.endpoint) === name)
                return symbol(p, 'endpointIndex');
            if (a.isForEach(p) && isWithin(origin, p.body) && p.variable.name === name)
                return symbol(p.variable);
            if (a.isFor(p) && !isWithin(origin, p.initializer) && p.initializer.name === name)
                return symbol(p.initializer);
            if (isExecutable(p)) {
                const param = signature(p)?.parameters.find(x => x.name === name);
                if (param)
                    return symbol(param);
                break;
            }
        }
        const c = container(origin);
        return c && symbol(members(c).find(x => a.isAttribute(x) && x.name === name));
    };
    const childNode = (parent: Node, part: string): Node | undefined => {
        const name = part.replace(/\[[^\]]*\]$/, '');
        if (a.isComponentDef(parent) || a.isComponentUsage(parent))
            return members(parent).find(m => (m as Node).name === name) as Node;
        if (isExecutable(parent))
            return [...(body(parent)?.operations ?? []), ...flowStates(parent), ...(signature(parent)?.parameters ?? [])].find(n => n.name === name) as Node;
        if (a.isPortUsage(parent))
            return (parent.definition?.ref?.members ?? parent.members).find(n => n.name === name) as Node;
        if (a.isPortDef(parent))
            return parent.members.find(n => n.name === name) as Node;
        if (a.isRequirement(parent))
            return parent.attributes.find(n => n.name === name) as Node;
        if (a.isDataType(parent))
            return parent.fields.find(n => n.name === name) as Node;
        return undefined;
    };
    const pathRefs = (n: AstNode, p: string, path: string, start?: Node, offset = 0, index?: number) => {
        const cst = property(n, p, index);
        if (!cst)
            return;
        const parts = path.split('.');
        let current = start, pos = offset;
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i], name = part.replace(/\[[^\]]*\]$/, '');
            if (!current) {
                const decl = resolve(n, name, models);
                current = decl as Node | undefined;
                if (!current) {
                    const pkg = models.flatMap(m => m.packages).find(p => p.name === name);
                    current = pkg as Node | undefined;
                }
                if (current) {
                    const textName = symbol(current)?.name;
                    if (textName) {
                        const index = part.lastIndexOf(textName);
                        add(n, cst, symbol(current), pos + Math.max(index, 0), textName.length, path);
                    }
                    const colon = part.lastIndexOf('::');
                    if (colon >= 0)
                        add(n, cst, symbol(models.flatMap(m => m.packages).find(p => p.name === part.slice(0, colon))), pos, colon, path);
                }
            }
            else {
                current = childNode(current, part);
                if (current)
                    add(n, cst, symbol(current), pos, name.length, path);
                // 0.5 (PRT-S06): a name index of a port element in an output reads a visible value; an input's declares a binding.
                const index = segment(part).index;
                if (a.isPortUsage(current) && index !== undefined && !isLiteralIndex(index) && (a.isSend(n) || a.isCallExpression(n)))
                    add(n, cst, valueSymbol(n, index), pos + name.length + 1, index.length, path);
            }
            pos += part.length + 1;
        }
    };
    /** A case script path starts at a top-level occurrence of the case's own package. */
    const scriptRefs = (n: AstNode, p: string, path: string, s: a.Scenario) => {
        const cst = property(n, p), pkg = owner(s, a.isPackage), parts = path.split('.');
        let current: Node | undefined = pkg && packageOccurrences(pkg).find(o => o.name === parts[0]) as Node | undefined, pos = 0;
        for (let i = 0; cst && current && i < parts.length; i++) {
            if (i)
                current = childNode(current, parts[i]);
            // A part family segment such as twins[0] names the part; its index is not part of the name (WP1-S06, PRT-S10).
            if (current)
                add(n, cst, symbol(current), pos, parts[i].replace(/\[[^\]]*\]$/, '').length, path);
            const index = segment(parts[i]).index;
            if (a.isPortUsage(current) && index !== undefined && !isLiteralIndex(index) && (a.isSend(n) || a.isCallExpression(n)))
                add(n, cst, valueSymbol(n, index), pos + parts[i].length - index.length - 1, index.length, path);
            pos += parts[i].length + 1;
        }
    };
    /** The dotted names after the first name of a place or read, then its first index and its selectors, each name with how to mark it. */
    type FieldStep = { name: string; mark: (s: SemanticSymbol | undefined) => void } | { name?: undefined };
    const fieldSteps = (n: a.Assign | a.ReferenceExpression, cst: CstNode | undefined): FieldStep[] => {
        const text = a.isAssign(n) ? n.target : n.path, parts = text.split('.');
        let pos = parts[0].length + 1;
        const steps: FieldStep[] = parts.slice(1).map(name => { const at = pos; pos += name.length + 1; return { name, mark: s => add(n, cst, s, at, name.length, text) }; });
        if (n.index)
            steps.push({});
        for (const x of n.selectors ?? [])
            steps.push(x.field !== undefined ? { name: x.field, mark: s => add(x, property(x, 'field'), s) } : {});
        return steps;
    };
    /** Marks the record fields that a sequence of field and index steps selects from a value of the given type. */
    const fieldRefs = (type: a.TypeRef | undefined, steps: FieldStep[]) => {
        let data: a.ValueType | undefined = type?.type?.ref, array = type?.size !== undefined;
        for (const step of steps) {
            if (step.name === undefined) {
                if (!array)
                    return;
                array = false;
                continue;
            }
            const field = !array && a.isDataType(data) ? data.fields.find(f => f.name === step.name) : undefined;
            if (!field)
                return;
            step.mark(symbol(field));
            data = field.type.type?.ref;
            array = field.type.size !== undefined;
        }
    };
    /** A sampled read p.m (WP6-S01): the port, the member, then the record fields after it (review F5). */
    const sampledRefs = (n: a.ReferenceExpression, c: Structure | undefined, cst: CstNode | undefined): void => {
        const form = c && sampledReadForm(n, c);
        if (!form)
            return;
        const port = n.path.split('.')[0], steps = fieldSteps(n, cst), at = form.element ? 1 : 0;
        add(n, cst, symbol(form.port), 0, port.length, n.path);
        (steps[at] as { mark?: (s: SemanticSymbol | undefined) => void }).mark?.(symbol(form.member));
        fieldRefs(form.member.type, steps.slice(at + 1));
    };
    for (const model of models)
        for (const n of nodes(model)) {
            for (const r of AstUtils.streamReferences(n))
                native(n, r.reference.$refNode, 'ref' in r.reference ? r.reference.ref : undefined);
            if (a.isImport(n))
                add(n, property(n, 'namespace'), symbol(models.flatMap(m => m.packages).find(p => p.name === n.namespace)));
            const c = container(n), script = owner(n, a.isScenario);
            if (a.isConnect(n)) {
                // A package connection starts with a top-level occurrence of its package.
                pathRefs(n, 'source', n.source, c as Node | undefined);
                pathRefs(n, 'target', n.target, c as Node | undefined);
                // A member policy names a member of both connected ports (WP6-S05); it refers to each (review F5).
                const pkg = c ? undefined : owner(n, a.isPackage), ports = [n.source, n.target].map(path => (c ? endpoint(c, path) : pkg && packageEndpoint(pkg, path))?.port);
                n.memberPolicies.forEach(mp => { if (mp.member !== undefined)
                    for (const port of ports)
                        add(mp, property(mp, 'member'), symbol(port && portMembers(port).find(m => m.name === mp.member))); });
            }
            if (a.isSend(n) || a.isReceiveBranch(n) || a.isEventLine(n) && n.endpoint || a.isScheduleEntry(n) && n.endpoint)
                if (c)
                    pathRefs(n, 'endpoint', n.endpoint!, c as Node);
                // A case script names occurrence.port.member from a top-level occurrence of its package.
                else if (script)
                    scriptRefs(n, 'endpoint', n.endpoint!, script);
            if (a.isScheduleEntry(n) && c) {
                add(n, property(n, 'operation'), symbol(members(c).filter(isExecutable).find(x => x.name === n.operation)));
                if (n.predecessor)
                    add(n, property(n, 'predecessor'), symbol(members(c).filter(isExecutable).find(x => x.name === n.predecessor)));
            }
            // 0.5 (EXP-S01): the sender and the receiver start at the case's subject; from names an operation of the sender.
            if (a.isExpect(n) && script) {
                if (n.sender)
                    scriptRefs(n, 'sender', n.sender, script);
                if (n.receiver)
                    scriptRefs(n, 'receiver', n.receiver, script);
                if (n.operation)
                    add(n, property(n, 'operation'), symbol(expectation(n).expectation?.operation));
            }
            if (a.isCallExpression(n)) {
                if (n.target.includes('.') && c)
                    pathRefs(n, 'target', n.target, c as Node);
                else if (n.target.includes('.') && script)
                    scriptRefs(n, 'target', n.target, script);
                else
                    native(n, property(n, 'target'), localOperation(n, n.target, c) ?? resolve(n, n.target, models));
            }
            if (a.isAssign(n) && !isPlace(n))
                add(n, property(n, 'target'), valueSymbol(n, n.target));
            else if (a.isAssign(n)) {
                // A place (WP1-S05): the root, then the record fields of its dotted names and selectors.
                const cst = property(n, 'target'), root = valueSymbol(n, placeRoot(n.target));
                add(n, cst, root, 0, placeRoot(n.target).length, n.target);
                fieldRefs(root?.type, fieldSteps(n, cst));
            }
            if (a.isReferenceExpression(n) && (n.selectors ?? []).length) {
                // A read with selectors (WP1-S02): a local value, or in a test an indexed part path (WP1-S06).
                const cst = property(n, 'path'), head = placeRoot(n.path), root = valueSymbol(n, head), steps = fieldSteps(n, cst);
                if (root) {
                    add(n, cst, root, 0, head.length, n.path);
                    fieldRefs(root.type, steps);
                }
                else if (!script)
                    sampledRefs(n, c, cst);
                else if (caseRead(script, n)?.kind === 'attribute') {
                    const pkg = owner(script, a.isPackage);
                    let current: Node | undefined = pkg && packageOccurrences(pkg).find(o => o.name === head) as Node | undefined, i = 0;
                    add(n, cst, symbol(current), 0, head.length, n.path);
                    // Part names, each family followed by its literal index, then the attribute and its fields.
                    for (; current && i < steps.length; i++) {
                        const step = steps[i];
                        if (step.name === undefined)
                            continue;
                        current = childNode(current, step.name);
                        step.mark(symbol(current));
                        if (a.isAttribute(current)) {
                            fieldRefs(current.type, steps.slice(i + 1));
                            break;
                        }
                    }
                }
            }
            else if (a.isReferenceExpression(n)) {
                const cst = property(n, 'path'), parts = n.path.split('.');
                let s = valueSymbol(n, parts[0]), pos = 0;
                if (!s && script && caseTarget(script, n.path))
                    scriptRefs(n, 'path', n.path, script);
                else if (!s) {
                    const en = resolve(n, parts[0], models);
                    if (a.isEnumType(en)) {
                        native(n, cst, en);
                        const i = en.literals.indexOf(parts[1]);
                        add(n, cst, symbol(en, 'literals', i), parts[0].length + 1, parts[1]?.length, n.path);
                    }
                    else if (!script)
                        sampledRefs(n, c, cst);
                }
                else {
                    add(n, cst, s, 0, parts[0].length, n.path);
                    pos = parts[0].length + 1;
                    for (const field of parts.slice(1)) {
                        const type = s?.type?.type?.ref;
                        if (!a.isDataType(type))
                            break;
                        s = symbol(type.fields.find(f => f.name === field));
                        add(n, cst, s, pos, field.length, n.path);
                        pos += field.length + 1;
                    }
                }
            }
            // A value in braces has the data type of its place (KWR-S02), as the validator typed it.
            if (a.isFieldValue(n) && a.isRecordLiteral(n.$container))
                add(n, property(n, 'name'), symbol(recordTypes.get(n.$container)?.fields.find(f => f.name === n.name)));
            // to S names a state of the same operation; state names are unique there (SIF-S02, SIF-S06).
            if (a.isJump(n)) {
                const op = owner(n, isExecutable);
                add(n, property(n, 'target'), symbol(op && flowStates(op).find(s => s.name === n.target)));
            }
            if (a.isView(n) && n.subject)
                pathRefs(n, 'subject', n.subject);
            if (a.isFilterComparison(n) && n.field === 'path')
                pathRefs(n, 'value', n.value, undefined, 1);
            if (a.isFilterComparison(n) && n.field === 'name') {
                const v = owner(n, a.isView), selection = owner(n, a.isViewSelection);
                if (v && selection) {
                    const candidates = selectView({ ...v, subject: undefined, selections: [{ ...selection, filter: undefined }] }, models).filter(x => x.name === n.value);
                    const targets = new Set(candidates.map(c => c.node));
                    if (targets.size === 1)
                        add(n, property(n, 'value'), symbol([...targets][0]), 1, n.value.length);
                }
            }
            if (a.isViewSelection(n))
                pathRefs(n, 'subject', n.subject);
            if (a.isSatisfaction(n))
                pathRefs(n, 'design', n.design);
            if (a.isQosPolicy(n) && n.base)
                native(n, property(n, 'base'), resolve(n, n.base, models));
            if (a.isPlacement(n)) {
                const d = owner(n, a.isDeployment);
                if (d?.root.ref && n.target)
                    pathRefs(n, 'target', n.target, d.root.ref as Node);
                if (d?.platform.ref)
                    pathRefs(n, 'node', n.node, d.platform.ref as Node);
            }
        }
    const unique = new Map<string, SemanticReference>();
    for (const r of refs)
        unique.set(r.uri + ':' + JSON.stringify(r.range) + ':' + r.symbol.key, r);
    return [...unique.values()];
}
export class SwamlPathServices implements RenameProvider, DefinitionProvider, ReferencesProvider {
    constructor(private services: LangiumServices) { }
    private models(): a.Model[] { return this.services.shared.workspace.LangiumDocuments.all.map(d => d.parseResult.value).filter(a.isModel).toArray(); }
    private selected(document: LangiumDocument, params: TextDocumentPositionParams, index: SemanticReference[]): SemanticReference | undefined {
        const offset = document.textDocument.offsetAt(params.position);
        return index.filter(r => r.uri === document.uri.toString() && document.textDocument.offsetAt(r.range.start) <= offset && document.textDocument.offsetAt(r.range.end) >= offset).sort((x, y) => document.textDocument.offsetAt(x.range.end) - document.textDocument.offsetAt(x.range.start) - (document.textDocument.offsetAt(y.range.end) - document.textDocument.offsetAt(y.range.start)))[0];
    }
    prepareRename(document: LangiumDocument, params: TextDocumentPositionParams): Range | undefined { const r = this.selected(document, params, semanticIndex(this.models())); return r && !r.symbol.uri.startsWith('builtin:') ? r.range : undefined; }
    getDefinition(document: LangiumDocument, params: DefinitionParams): LocationLink[] { const r = this.selected(document, params, semanticIndex(this.models())); return r ? [{ originSelectionRange: r.range, targetUri: r.symbol.uri, targetRange: r.symbol.node.$cstNode!.range, targetSelectionRange: r.symbol.range }] : []; }
    findReferences(document: LangiumDocument, params: ReferenceParams): Location[] { const index = semanticIndex(this.models()), r = this.selected(document, params, index); return r ? index.filter(x => x.symbol.key === r.symbol.key && (params.context.includeDeclaration || !x.declaration)).map(x => ({ uri: x.uri, range: x.range })) : []; }
    async rename(document: LangiumDocument, params: RenameParams): Promise<WorkspaceEdit | undefined> {
        const models = this.models(), index = semanticIndex(models), selected = this.selected(document, params, index);
        if (!selected || selected.symbol.uri.startsWith('builtin:'))
            return undefined;
        // Accept typed or quoted spellings; packages may have several :: segments.
        const packageName = a.isPackage(selected.symbol.node), newName = packageName ? params.newName.split('::').map(parseNameInput).join('::') : parseNameInput(params.newName);
        if ((packageName ? newName.split('::') : [newName]).some(segment => nameProblem(segment) !== undefined))
            return undefined;
        const spelling = (r: SemanticReference) => r.literal ? newName.replace(/["\\]/g, c => '\\' + c) : packageName ? formatQualifiedName(newName) : formatName(newName);
        const documents = models.filter(m => AstUtils.getDocument(m).uri.scheme !== 'builtin').map(AstUtils.getDocument);
        if (documents.some(d => d.diagnostics?.some(x => x.severity === 1)))
            return undefined;
        // Renaming an addition renames the part it adds to, with every addition and redefinition of that part (3.2, ADD-M02).
        let target = selected.symbol.node as Node;
        for (let t = a.isComponentUsage(target) ? additionTarget(target) : undefined; t; t = additionTarget(t))
            target = t as Node;
        const family = new Set([target === selected.symbol.node ? selected.symbol.key : index.find(r => r.declaration && r.symbol.node === target)?.symbol.key ?? selected.symbol.key]), structure = container(target);
        if (structure && target.$container === structure)
            for (const m of models)
                for (const n of nodes(m)) {
                    // A redefinition and an addition (3.2, ADD-S01) of the renamed member are renamed with it.
                    if (n.name !== selected.symbol.name || !n.redefines && !(a.isComponentUsage(n) && additionTarget(n)))
                        continue;
                    let c = container(n), seen = new Set<Structure>();
                    while (c && !seen.has(c)) {
                        seen.add(c);
                        if (c === structure) {
                            const symbol = index.find(r => r.declaration && r.symbol.node === n);
                            if (symbol)
                                family.add(symbol.symbol.key);
                            break;
                        }
                        c = structureBase(c);
                    }
                }
        const changes = new Map<string, TextEdit[]>();
        for (const r of index.filter(r => family.has(r.symbol.key))) {
            const list = changes.get(r.uri) ?? [];
            if (!list.some(x => JSON.stringify(x.range) === JSON.stringify(r.range)))
                list.push({ range: r.range, newText: spelling(r) });
            changes.set(r.uri, list);
        }
        const renamedNodes = new Set(index.filter(r => r.declaration && family.has(r.symbol.key)).map(r => r.symbol.node));
        const pathChanges = viewCandidates(models).filter(s => renamedNodes.has(s.node)).map(s => { const suffix = /\[\d+\]$/.exec(s.path)?.[0] ?? ''; return { before: s.path, after: s.path.slice(0, s.path.length - selected.symbol.name.length - suffix.length) + newName + suffix }; }).sort((a, b) => b.before.length - a.before.length);
        const expectedPath = (path: string) => { const change = pathChanges.find(c => path === c.before || path.startsWith(c.before + '.') || path.startsWith(c.before + '::')); return change ? change.after + path.slice(change.before.length) : path; };
        const snapshots = documents.map(d => ({ d, version: d.textDocument.version, text: d.textDocument.getText() }));
        const { createSwamlServices } = await import('./swaml-module.js');
        const trial = createSwamlServices(EmptyFileSystem), proposed = [];
        for (const { d, text } of snapshots) {
            let next = text;
            const edits = changes.get(d.uri.toString()) ?? [];
            for (const edit of [...edits].sort((a, b) => d.textDocument.offsetAt(b.range.start) - d.textDocument.offsetAt(a.range.start)))
                next = next.slice(0, d.textDocument.offsetAt(edit.range.start)) + edit.newText + next.slice(d.textDocument.offsetAt(edit.range.end));
            const doc = trial.shared.workspace.LangiumDocumentFactory.fromString(next, d.uri);
            trial.shared.workspace.LangiumDocuments.addDocument(doc);
            proposed.push(doc);
        }
        await trial.shared.workspace.DocumentBuilder.build(proposed, { validation: true });
        if (proposed.some(d => d.diagnostics?.some(x => x.severity === 1)) || snapshots.some(s => s.version !== s.d.textDocument.version || s.text !== s.d.textDocument.getText()))
            return undefined;
        const trialModels = proposed.map(d => d.parseResult.value).filter(a.isModel);
        // A valid reparse alone does not prevent capture. Compare every binding by
        // stable AST position, translating reference offsets through the edit set.
        const locator = this.services.workspace.AstNodeLocator;
        const translated = (uri: string, offset: number) => {
            const d = documents.find(d => d.uri.toString() === uri);
            return offset + (changes.get(uri) ?? []).reduce((delta, edit) => {
                const end = d!.textDocument.offsetAt(edit.range.end), start = d!.textDocument.offsetAt(edit.range.start);
                return delta + (end <= offset ? edit.newText.length - (end - start) : 0);
            }, 0);
        };
        const bindings = (refs: SemanticReference[], translate: boolean) => refs.map(r => {
            const referenceDoc = (translate ? this.services : trial.Swaml).shared.workspace.LangiumDocuments.all.find(d => d.uri.toString() === r.uri)!;
            const from = referenceDoc.textDocument.offsetAt(r.range.start), to = referenceDoc.textDocument.offsetAt(r.range.end);
            return JSON.stringify([r.uri, translate ? translated(r.uri, from) : from, translate ? translated(r.uri, to) : to, r.declaration, r.symbol.uri, locator.getAstNodePath(r.symbol.node), r.symbol.property, r.symbol.index]);
        }).sort();
        const trialIndex = semanticIndex(trial.shared.workspace.LangiumDocuments.all.map(d => d.parseResult.value).filter(a.isModel).toArray());
        if (JSON.stringify(bindings(index, true)) !== JSON.stringify(bindings(trialIndex, false)))
            return undefined;
        for (const snapshot of snapshots) {
            const before = nodes(snapshot.d.parseResult.value).filter(a.isView), after = nodes(proposed.find(d => d.uri.toString() === snapshot.d.uri.toString())!.parseResult.value).filter(a.isView);
            for (let i = 0; i < before.length; i++)
                if (JSON.stringify(selectView(before[i], models).map(s => expectedPath(s.path))) !== JSON.stringify(selectView(after[i], trialModels).map(s => s.path)))
                    return undefined;
        }
        return { documentChanges: [...changes].map(([uri, edits]) => ({ textDocument: { uri, version: documents.find(d => d.uri.toString() === uri)?.textDocument.version ?? null }, edits })) };
    }
}
