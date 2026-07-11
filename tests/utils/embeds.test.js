const { parseHexColor } = require('../../utils/embeds');

describe('parseHexColor', () => {
    test('parses a hex color with a leading #', () => {
        expect(parseHexColor('#5865F2')).toEqual({ color: 0x5865f2 });
    });

    test('parses a hex color without the #', () => {
        expect(parseHexColor('5865f2')).toEqual({ color: 0x5865f2 });
    });

    test('gives a random color for blank input', () => {
        const { color, error } = parseHexColor('   ');

        expect(error).toBeUndefined();
        expect(color).toBeGreaterThanOrEqual(0);
        expect(color).toBeLessThanOrEqual(0xffffff);
    });

    test('rejects a value that is not hex at all', () => {
        expect(parseHexColor('hello')).toEqual({ error: expect.stringContaining('Invalid hex color') });
    });

    // parseInt stops at the first character it cannot read: parseInt('12g4f2', 16) is 18, so garbage
    // used to be silently accepted as a colour nobody asked for.
    test.each(['12g4f2', '5865F2!!', '#12', '5865F2F2'])('rejects the malformed value %s', (raw) => {
        expect(parseHexColor(raw)).toEqual({ error: expect.stringContaining('Invalid hex color') });
    });
});
