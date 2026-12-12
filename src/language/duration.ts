// DUR-S02. A duration is represented in nanoseconds, but is never a numeric type.
// The same operation table drives static checking and execution.
export function durationResult(operator: string, left: string, right: string): 'duration' | 'bool' | undefined {
    const count = (type: string) => type === 'byte' || type === 'uint' || type === 'int';
    if (left === 'duration' && right === 'duration') {
        if (['==', '!=', '<', '<=', '>', '>='].includes(operator)) return 'bool';
        if (operator === '+' || operator === '-' || operator === '%') return 'duration';
    }
    if (left === 'duration' && count(right) && (operator === '*' || operator === '/')) return 'duration';
    if (count(left) && right === 'duration' && operator === '*') return 'duration';
    return undefined;
}
