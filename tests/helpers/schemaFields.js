// Extracts the top-level field names of the first `new Schema({ ... })` literal in a source file.
// Used by the schema parity test to compare the bot's models against the dashboard's copies without
// importing either (the dashboard's are TypeScript, and jest does not compile them).
function stripComments(source) {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
}

function schemaFields(rawSource) {
    const source = stripComments(rawSource);
    const start = source.indexOf('{', source.indexOf('new Schema'));
    if (start === -1) throw new Error('no Schema definition found');

    const fields = [];
    let depth = 0;
    let token = '';

    for (let i = start; i < source.length; i++) {
        const char = source[i];

        if (char === '{' || char === '[') {
            depth++;
            token = '';
            continue;
        }
        if (char === '}' || char === ']') {
            depth--;
            if (depth === 0) break;
            token = '';
            continue;
        }

        // Only depth 1 is the schema's own field list; anything deeper belongs to a field's own
        // definition ({ type: ... }) or to a nested sub-document.
        if (depth === 1) {
            if (char === ':') {
                const name = token.trim();
                if (name) fields.push(name);
                token = '';
            } else if (char === ',') {
                token = '';
            } else {
                token += char;
            }
        }
    }

    return fields;
}

module.exports = { schemaFields };
