const http = require('node:http');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { endGiveaway, rerollGiveaway } = require('../slashCommands/utility/giveaway');
const { applyStatus } = require('../slashCommands/utility/suggest');
const GiveawaySchema = require('../models/GiveawaySchema');
const SuggestionSchema = require('../models/SuggestionSchema');
const log = require('../utils/log');
const logger = log.scope('internal-api');

const PORT = process.env.INTERNAL_API_PORT || 4000;
const HOST = process.env.INTERNAL_API_HOST || '0.0.0.0';
const SECRET = process.env.INTERNAL_API_SECRET;

function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
}

// Constant-time compare: a plain !== leaks how many leading bytes of the secret were guessed right.
// timingSafeEqual throws when the buffers differ in length, so that case is rejected up front.
function hasValidSecret(req) {
    const provided = req.headers['x-internal-secret'];
    if (!SECRET || typeof provided !== 'string') return false;

    const a = Buffer.from(provided);
    const b = Buffer.from(SECRET);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

function readBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        let bytes = 0;
        req.on('data', chunk => {
            bytes += chunk.length;
            if (bytes > MAX_BODY_BYTES) {
                req.destroy();
                return reject(new Error('Request body too large'));
            }
            body += chunk;
        });
        req.on('end', () => resolve(body));
        req.on('error', reject);
    });
}

module.exports = function startInternalApi(client) {
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, `http://localhost:${PORT}`);

        if (req.method === 'GET' && url.pathname === '/internal/health') {
            const healthy = client.isReady() && mongoose.connection.readyState === 1;
            return send(res, healthy ? 200 : 503, {
                discord: client.isReady() ? 'up' : 'down',
                mongo: mongoose.connection.readyState === 1 ? 'up' : 'down',
            });
        }

        if (!hasValidSecret(req)) {
            return send(res, 401, { error: 'Unauthorized' });
        }

        if (req.method === 'POST' && url.pathname === '/internal/giveaway/end') {
            try {
                const raw = await readBody(req);
                const { guildId, messageId } = JSON.parse(raw);
                if (!guildId || !messageId) return send(res, 400, { error: 'Missing guildId or messageId' });

                const giveaway = await GiveawaySchema.findOne({ guildId: String(guildId), messageId: String(messageId), ended: false });
                if (!giveaway) return send(res, 404, { error: 'Active giveaway not found' });

                await endGiveaway(client, giveaway);
                send(res, 200, { ok: true });
            } catch (err) {
                logger.error('/internal/giveaway/end error:', err);
                send(res, 500, { error: 'Internal error' });
            }
            return;
        }

        if (req.method === 'POST' && url.pathname === '/internal/giveaway/reroll') {
            try {
                const raw = await readBody(req);
                const { guildId, messageId } = JSON.parse(raw);
                if (!guildId || !messageId) return send(res, 400, { error: 'Missing guildId or messageId' });

                const giveaway = await GiveawaySchema.findOne({ guildId: String(guildId), messageId: String(messageId), ended: true });
                if (!giveaway) return send(res, 404, { error: 'Ended giveaway not found' });

                await rerollGiveaway(client, giveaway);
                send(res, 200, { ok: true });
            } catch (err) {
                logger.error('/internal/giveaway/reroll error:', err);
                send(res, 500, { error: 'Internal error' });
            }
            return;
        }

        if (req.method === 'POST' && url.pathname === '/internal/suggestion/status') {
            try {
                const raw = await readBody(req);
                const { guildId, messageId, status, staffId } = JSON.parse(raw);
                if (!guildId || !messageId || !status) return send(res, 400, { error: 'Missing guildId, messageId, or status' });
                if (!['approved', 'denied', 'implemented'].includes(status)) return send(res, 400, { error: 'Invalid status' });

                const suggestion = await SuggestionSchema.findOne({ guildId: String(guildId), messageId: String(messageId), status: 'pending' });
                if (!suggestion) return send(res, 404, { error: 'Pending suggestion not found' });

                await applyStatus(client, suggestion, status, staffId ?? null);
                send(res, 200, { ok: true });
            } catch (err) {
                logger.error('/internal/suggestion/status error:', err);
                send(res, 500, { error: 'Internal error' });
            }
            return;
        }

        send(res, 404, { error: 'Not found' });
    });

    // Binds every interface: the dashboard runs in its own container and reaches this API at
    // http://bot:4000 over the compose network. The port is never published to the host, and
    // every route except /internal/health requires the x-internal-secret header.
    server.listen(PORT, HOST, () => logger.info(`Listening on ${HOST}:${PORT}`));
};
