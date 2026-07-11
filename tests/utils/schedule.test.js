const { scheduleIn, MAX_TIMEOUT_MS } = require('../../utils/schedule');

describe('scheduleIn', () => {
    beforeEach(() => {
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('runs the callback after the requested delay', () => {
        const fn = jest.fn();

        scheduleIn(fn, 5_000);
        jest.advanceTimersByTime(4_999);
        expect(fn).not.toHaveBeenCalled();

        jest.advanceTimersByTime(1);
        expect(fn).toHaveBeenCalledTimes(1);
    });

    test('runs the callback immediately for a delay in the past', () => {
        const fn = jest.fn();

        scheduleIn(fn, -1_000);
        jest.advanceTimersByTime(0);

        expect(fn).toHaveBeenCalledTimes(1);
    });

    // setTimeout stores its delay in a 32-bit signed int: anything past MAX_TIMEOUT_MS overflows and
    // fires almost immediately. Long waits must be re-armed in chunks instead.
    test('does not fire early for a delay beyond the setTimeout limit', () => {
        const fn = jest.fn();
        const delay = MAX_TIMEOUT_MS + 60_000;

        scheduleIn(fn, delay);
        jest.advanceTimersByTime(MAX_TIMEOUT_MS);
        expect(fn).not.toHaveBeenCalled();

        jest.advanceTimersByTime(60_000);
        expect(fn).toHaveBeenCalledTimes(1);
    });
});
