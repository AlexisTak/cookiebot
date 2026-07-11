const { shuffle } = require('../../utils/random');

describe('shuffle', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('does not mutate the input array', () => {
        const input = ['a', 'b', 'c'];

        shuffle(input);

        expect(input).toEqual(['a', 'b', 'c']);
    });

    test('keeps every element exactly once', () => {
        const input = [1, 2, 3, 4, 5];

        const result = shuffle(input);

        expect([...result].sort()).toEqual(input);
    });

    // Fisher-Yates walks i from the end and swaps with a random index in [0, i]. Feeding it
    // Math.random() === 0 forces every swap to index 0, which rotates the array left by one —
    // a fixed, checkable permutation that `sort(() => Math.random() - 0.5)` cannot produce.
    test('applies Fisher-Yates: random() === 0 rotates the array', () => {
        jest.spyOn(Math, 'random').mockReturnValue(0);

        expect(shuffle(['a', 'b', 'c', 'd'])).toEqual(['b', 'c', 'd', 'a']);
    });

    test('produces every permutation of a 3-element array over many runs', () => {
        const seen = new Set();

        for (let i = 0; i < 2000; i++) {
            seen.add(shuffle(['a', 'b', 'c']).join(''));
        }

        expect(seen.size).toBe(6);
    });
});
