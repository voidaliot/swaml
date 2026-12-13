import { readFileSync } from 'node:fs';

// Reconstruct the frozen Door ECU used by the 0.6 behavior hashes from the original migration fixtures.
const fixtures = new URL('../../../test/fixtures/states-in-flow/', import.meta.url);
const HEATER = readFileSync(new URL('mirror-heater-periodic.swaml-fragment', fixtures), 'utf8'), SUPPLY = readFileSync(new URL('supply-monitor-periodic.swaml-fragment', fixtures), 'utf8');
function replaceOperation(text: string, component: string, operation: string, replacement: string): string {
    const at = text.indexOf(`  component def ${component} {`), start = text.indexOf(`    operation ${operation}() {`, at);
    let depth = 0, end = start;
    for (; end < text.length; end++) {
        if (text[end] === '{')
            depth++;
        else if (text[end] === '}' && --depth === 0)
            break;
    }
    return text.slice(0, start) + replacement.trimEnd() + text.slice(end + 1);
}
/** The heater attributes of the migrated text, which the periodic machine replaces by one constant limit in milliseconds. */
const HEATER_ATTRIBUTES = '    const attribute heaterLimitTicks: uint = 6000 /** 10 minutes in 100 ms ticks. */;\n    attribute requested: bool = false;\n    attribute heating: bool = false;\n    attribute heaterTicks: uint = 0;\n';
const HEATER_LIMIT = '    const attribute heaterLimitMs: uint = 600000 /** 10 minutes. */;\n    attribute requested: bool = false;\n    attribute heating: bool = false;\n';
/** The baseline of gates D and F: the door showcase as migrated from 2.2 (a flat machine and flag code). */
export const MIGRATED = () => readFileSync(new URL('door-controller-migrated.swaml', fixtures), 'utf8').replaceAll('\r\n', '\n');

export function periodicDoor(original: string): string {
    return replaceOperation(replaceOperation(original, 'MirrorHeater', 'tick', HEATER), 'SupplyMonitor', 'classify', SUPPLY).replace(HEATER_ATTRIBUTES, HEATER_LIMIT);
}

export function historicalDoor(): string {
    const lifter = readFileSync(new URL('window-lifter-parents.swaml-fragment', fixtures), 'utf8');
    return periodicDoor(replaceOperation(MIGRATED(), 'WindowLifter', 'control', lifter));
}
