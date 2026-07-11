jest.mock('../../models/TriggerSchema', () => ({ find: jest.fn() }));

const TriggerSchema = require('../../models/TriggerSchema');
const {
    matchTrigger,
    invalidateTriggers,
    clearTriggerCache,
    TRIGGER_CACHE_MS,
} = require('../../utils/triggers');

describe('matchTrigger', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        clearTriggerCache();
        TriggerSchema.find.mockResolvedValue([{ trigger: 'hello', response: 'hi there' }]);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('returns the matching trigger', async () => {
        expect(await matchTrigger('g1', 'well hello you')).toEqual(
            expect.objectContaining({ trigger: 'hello', response: 'hi there' })
        );
    });

    test('matches on whole words only', async () => {
        expect(await matchTrigger('g1', 'hellocopter')).toBeNull();
    });

    test('treats regex metacharacters in a trigger as literal text', async () => {
        TriggerSchema.find.mockResolvedValue([{ trigger: 'c++', response: 'a language' }]);

        expect(await matchTrigger('g1', 'i like c++ a lot')).toEqual(
            expect.objectContaining({ response: 'a language' })
        );
        expect(await matchTrigger('g1', 'i like c a lot')).toBeNull();
    });

    test('hits the database once for repeated messages within the cache window', async () => {
        await matchTrigger('g1', 'hello');
        await matchTrigger('g1', 'hello again');
        await matchTrigger('g1', 'nothing here');

        expect(TriggerSchema.find).toHaveBeenCalledTimes(1);
    });

    test('refetches once the cache window has elapsed', async () => {
        await matchTrigger('g1', 'hello');
        jest.advanceTimersByTime(TRIGGER_CACHE_MS + 1);
        await matchTrigger('g1', 'hello');

        expect(TriggerSchema.find).toHaveBeenCalledTimes(2);
    });

    test('serves the new list after invalidation', async () => {
        await matchTrigger('g1', 'hello');

        TriggerSchema.find.mockResolvedValue([{ trigger: 'bye', response: 'see you' }]);
        invalidateTriggers('g1');

        expect(await matchTrigger('g1', 'hello')).toBeNull();
        expect(await matchTrigger('g1', 'bye')).toEqual(expect.objectContaining({ response: 'see you' }));
    });
});
