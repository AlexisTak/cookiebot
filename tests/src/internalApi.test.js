const http = require('node:http');
const mongoose = require('mongoose');

jest.mock('../../slashCommands/utility/giveaway', () => ({ endGiveaway: jest.fn(), rerollGiveaway: jest.fn() }));
jest.mock('../../models/GiveawaySchema', () => ({ findOne: jest.fn() }));

const { rerollGiveaway } = require('../../slashCommands/utility/giveaway');
const GiveawaySchema = require('../../models/GiveawaySchema');

const SECRET = 'test-secret';

function request(port, path, options = {}) {
    return new Promise((resolve, reject) => {
        const payload = options.body ? JSON.stringify(options.body) : null;
        const headers = { ...options.headers };
        if (payload) headers['Content-Type'] = 'application/json';

        const req = http.request({ port, path, method: options.method || 'GET', headers }, res => {
            let body = '';
            res.on('data', chunk => (body += chunk));
            res.on('end', () => resolve({ status: res.statusCode, body: body ? JSON.parse(body) : undefined }));
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

describe('internal API /internal/health', () => {
    let server, port, client, boundHost;

    beforeAll(done => {
        process.env.INTERNAL_API_PORT = '0';
        process.env.INTERNAL_API_SECRET = SECRET;
        client = { isReady: jest.fn() };

        // Force the server onto an ephemeral port so tests don't collide, and capture the instance/port/host once bound.
        const originalListen = http.Server.prototype.listen;
        http.Server.prototype.listen = function (_port, host, cb) {
            server = this;
            boundHost = host;
            return originalListen.call(this, 0, host, () => {
                port = this.address().port;
                http.Server.prototype.listen = originalListen;
                cb();
                done();
            });
        };

        const startInternalApi = require('../../src/internalApi');
        startInternalApi(client);
    });

    afterAll(() => {
        server?.close();
    });

    // The dashboard runs in a separate container and reaches the bot at http://bot:4000, so the
    // API must not bind loopback-only or every dashboard-triggered action fails with ECONNREFUSED.
    test('binds all interfaces so other containers can reach it', () => {
        expect(boundHost).toBe('0.0.0.0');
    });

    test('returns 200 when discord and mongo are both up', async () => {
        client.isReady.mockReturnValue(true);
        mongoose.connection.readyState = 1;

        const res = await request(port, '/internal/health');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ discord: 'up', mongo: 'up' });
    });

    test('returns 503 when discord client is not ready', async () => {
        client.isReady.mockReturnValue(false);
        mongoose.connection.readyState = 1;

        const res = await request(port, '/internal/health');

        expect(res.status).toBe(503);
        expect(res.body).toEqual({ discord: 'down', mongo: 'up' });
    });

    test('returns 503 when mongo is not connected', async () => {
        client.isReady.mockReturnValue(true);
        mongoose.connection.readyState = 0;

        const res = await request(port, '/internal/health');

        expect(res.status).toBe(503);
        expect(res.body).toEqual({ discord: 'up', mongo: 'down' });
    });

    test('does not require the internal secret header', async () => {
        client.isReady.mockReturnValue(true);
        mongoose.connection.readyState = 1;

        const res = await request(port, '/internal/health', { headers: {} });

        expect(res.status).toBe(200);
    });

    describe('POST /internal/giveaway/reroll', () => {
        const giveaway = { guildId: 'g1', messageId: 'm1', ended: true };

        beforeEach(() => {
            jest.clearAllMocks();
            GiveawaySchema.findOne.mockResolvedValue(giveaway);
        });

        test('rejects a request without the internal secret', async () => {
            const res = await request(port, '/internal/giveaway/reroll', {
                method: 'POST',
                body: { guildId: 'g1', messageId: 'm1' },
            });

            expect(res.status).toBe(401);
            expect(rerollGiveaway).not.toHaveBeenCalled();
        });

        // The secret is compared with timingSafeEqual, which throws on a length mismatch unless the
        // lengths are checked first — a wrong-length secret must still be a plain 401, not a 500.
        test.each([
            ['a wrong secret of the same length', 'test-secreT'],
            ['a wrong secret of a different length', 'nope'],
        ])('rejects %s', async (_label, secret) => {
            const res = await request(port, '/internal/giveaway/reroll', {
                method: 'POST',
                headers: { 'x-internal-secret': secret },
                body: { guildId: 'g1', messageId: 'm1' },
            });

            expect(res.status).toBe(401);
            expect(rerollGiveaway).not.toHaveBeenCalled();
        });

        // The reroll must run through the same code path as /giveaway reroll, so the dashboard and
        // the slash command cannot drift apart in how they pick winners.
        test('delegates to the shared rerollGiveaway helper', async () => {
            const res = await request(port, '/internal/giveaway/reroll', {
                method: 'POST',
                headers: { 'x-internal-secret': SECRET },
                body: { guildId: 'g1', messageId: 'm1' },
            });

            expect(res.status).toBe(200);
            expect(rerollGiveaway).toHaveBeenCalledWith(client, giveaway);
        });

        test('returns 404 when no ended giveaway matches', async () => {
            GiveawaySchema.findOne.mockResolvedValue(null);

            const res = await request(port, '/internal/giveaway/reroll', {
                method: 'POST',
                headers: { 'x-internal-secret': SECRET },
                body: { guildId: 'g1', messageId: 'm1' },
            });

            expect(res.status).toBe(404);
            expect(rerollGiveaway).not.toHaveBeenCalled();
        });
    });
});
