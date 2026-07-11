function randomColor() {
    return Math.floor(Math.random() * 0xFFFFFF);
}

// Returns { color } on success or { error } on invalid input. Blank input yields a random color.
//
// The whole string is validated before parsing: parseInt stops at the first character it cannot
// read, so parseInt('12g4f2', 16) is 18 — garbage used to be accepted as a colour nobody asked for.
const HEX_COLOR = /^#?[0-9a-f]{6}$/i;

function parseHexColor(raw) {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return { color: randomColor() };

    if (!HEX_COLOR.test(trimmed))
        return { error: 'Invalid hex color. Use format `#5865F2`.' };

    return { color: parseInt(trimmed.replace('#', ''), 16) };
}

module.exports = { randomColor, parseHexColor };
