const { checkEnv } = require('../../utils/envCheck');

function makeLogger() {
    return { error: jest.fn(), warn: jest.fn(), info: jest.fn() };
}

function fullEnv(overrides = {}) {
    return {
        Token: 't',
        ClientID: 'c',
        MONGODB_URL: 'm',
        WEATHER_API_KEY: 'w',
        GITHUB_TOKEN: 'g',
        INTERNAL_API_SECRET: 's',
        LAVALINK_PASSWORD: 'p',
        ...overrides,
    };
}

describe('checkEnv', () => {
    let exitSpy;

    beforeEach(() => {
        exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
    });

    afterEach(() => {
        exitSpy.mockRestore();
    });

    test('does nothing when every var is set', () => {
        const logger = makeLogger();

        checkEnv(fullEnv(), logger);

        expect(logger.error).not.toHaveBeenCalled();
        expect(logger.warn).not.toHaveBeenCalled();
        expect(exitSpy).not.toHaveBeenCalled();
    });

    test('exits the process when a required var is missing', () => {
        const logger = makeLogger();

        checkEnv(fullEnv({ Token: undefined }), logger);

        expect(logger.error).toHaveBeenCalledWith('Missing required env vars:', 'Token');
        expect(exitSpy).toHaveBeenCalledWith(1);
    });

    test('lists every missing required var at once', () => {
        const logger = makeLogger();

        checkEnv(fullEnv({ Token: undefined, ClientID: undefined }), logger);

        expect(logger.error).toHaveBeenCalledWith('Missing required env vars:', 'Token, ClientID');
    });

    test('warns without exiting when an optional var is missing', () => {
        const logger = makeLogger();

        checkEnv(fullEnv({ WEATHER_API_KEY: undefined }), logger);

        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('WEATHER_API_KEY'));
        expect(exitSpy).not.toHaveBeenCalled();
    });

    test('warns for each missing optional var independently', () => {
        const logger = makeLogger();

        checkEnv(fullEnv({ GITHUB_TOKEN: undefined, INTERNAL_API_SECRET: undefined }), logger);

        expect(logger.warn).toHaveBeenCalledTimes(2);
    });

    // The Lavalink password is shared with lavalink/application.yml. Shipping the well-known sample
    // value means anyone who can reach the node can drive audio through it, so say so out loud.
    test('warns when the Lavalink password is left at the public sample value', () => {
        const logger = makeLogger();

        checkEnv(fullEnv({ LAVALINK_PASSWORD: 'youshallnotpass' }), logger);

        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('LAVALINK_PASSWORD'));
        expect(exitSpy).not.toHaveBeenCalled();
    });

    test('warns when the Lavalink password is not set at all', () => {
        const logger = makeLogger();

        checkEnv(fullEnv({ LAVALINK_PASSWORD: undefined }), logger);

        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('LAVALINK_PASSWORD'));
    });
});
