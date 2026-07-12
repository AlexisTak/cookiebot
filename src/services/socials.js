const { spawn } = require('child_process');
const { buildSocialEmbed } = require('./socialsEmbed');
const Socials = require('../../models/SocialsSchema');
const GuildConfig = require('../../utils/guildConfig');

const logger = require('../../utils/log').scope('socials');

const DEFAULT_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 5 * 60 * 1000;

let schedulerHandle = null;
let schedulerActive = false;
let schedulerClient = null;

async function _runYtDlp(url, opts = {}) {
    const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
    const spawnImpl = opts.spawnImpl || spawn;

    return new Promise((resolve, reject) => {
        const proc = spawnImpl('yt-dlp', [
            '--dump-json',
            '--flat-playlist',
            '--playlist-items', '1:3',
            '--no-warnings',
            '--no-progress',
            url,
        ], { timeout: timeoutMs });

        let stdout = '';
        let stderr = '';
        let settled = false;
        let timer = null;

        const killAndReject = (err) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            try { proc.kill(); } catch (_) { /* ignore */ }
            reject(err);
        };

        timer = setTimeout(() => {
            killAndReject(new Error(`yt-dlp timeout after ${timeoutMs}ms for ${url}`));
        }, timeoutMs + 1000);

        proc.stdout.on('data', (d) => { stdout += d.toString(); });
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        proc.on('error', (err) => killAndReject(err));
        proc.on('close', (code) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            if (code !== 0) {
                return reject(new Error(`yt-dlp exit ${code}: ${stderr.slice(0, 200)}`));
            }
            resolve(stdout);
        });
    });
}

function profileUrl(platform, username) {
    if (platform === 'tiktok') return `https://www.tiktok.com/@${username}`;
    if (platform === 'instagram') return `https://www.instagram.com/${username}/`;
    throw new Error(`Unknown platform: ${platform}`);
}

async function addAccount(guildId, platform, username, userId) {
    const result = await Socials.findOneAndUpdate(
        { guildId, platform, username },
        {
            $setOnInsert: {
                createdAt: new Date(),
                createdBy: userId,
                disabled: false,
            },
        },
        { upsert: true, new: true }
    );
    return { created: !!result };
}

async function removeAccount(guildId, platform, username) {
    return Socials.deleteOne({ guildId, platform, username });
}

async function getAccounts(guildId) {
    return Socials.find({ guildId, disabled: { $ne: true } }).lean();
}

async function setChannel(guildId, channelId) {
    await GuildConfig.updateGuildConfig(guildId, {
        'socials.channelId': channelId,
        'socials.enabled': true,
    });
}

function isAccountGone(stderr) {
    if (!stderr) return false;
    return /private|not\s*found|doesn.?t\s*exist|account\s*not\s*available/i.test(stderr);
}

function isRateLimit(stderr) {
    if (!stderr) return false;
    return /429|rate\s*limit|too\s*many\s*requests/i.test(stderr);
}

async function pollOneAccount(client, channel, account, deps = {}) {
    const _run = deps._runYtDlp || _runYtDlp;
    const SocialsModel = deps.Socials || Socials;

    const url = profileUrl(account.platform, account.username);

    let stdout;
    try {
        stdout = await _run(url);
    } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (isAccountGone(msg)) {
            logger.warn(`account gone, marking disabled: ${account.platform}/${account.username} (${msg.slice(0, 100)})`);
            await SocialsModel.updateOne({ _id: account._id }, { $set: { disabled: true } });
            return { sent: 0, disabled: true };
        }
        if (isRateLimit(msg)) {
            logger.warn(`rate-limited, will retry: ${account.platform}/${account.username}`);
            return { sent: 0 };
        }
        logger.warn(`yt-dlp error for ${account.platform}/${account.username}: ${msg.slice(0, 200)}`);
        return { sent: 0 };
    }

    const lines = stdout.split('\n').filter((l) => l.trim().length > 0);
    const posts = [];
    for (const line of lines) {
        try {
            posts.push(JSON.parse(line));
        } catch (_) {
            // skip invalid line
        }
    }

    if (posts.length === 0) {
        await SocialsModel.updateOne({ _id: account._id }, { $set: { lastCheckedAt: new Date() } });
        return { sent: 0 };
    }

    let sent = 0;
    let newestSentId = '';

    for (const post of posts) {
        if (!post.id) continue;
        if (post.id === account.lastPostId) break;
        try {
            const embed = buildSocialEmbed(post, { platform: account.platform, username: account.username });
            await channel.send({ embeds: [embed] });
            sent += 1;
            if (!newestSentId) newestSentId = post.id;
        } catch (err) {
            logger.warn(`failed to send embed for ${account.platform}/${account.username}: ${err.message}`);
        }
    }

    if (sent > 0) {
        await SocialsModel.updateOne(
            { _id: account._id },
            {
                $set: {
                    lastPostId: newestSentId,
                    lastCheckedAt: new Date(),
                },
            }
        );
    }

    return { sent };
}

async function pollAllGuilds(client, deps = {}) {
    const SocialsModel = deps.Socials || Socials;
    const GuildConfig = deps.GuildConfig || require('../utils/guildConfig');
    const _run = deps._runYtDlp || _runYtDlp;

    const accounts = await SocialsModel.find({ disabled: { $ne: true } }).lean();

    const byGuild = new Map();
    for (const a of accounts) {
        if (!byGuild.has(a.guildId)) byGuild.set(a.guildId, []);
        byGuild.get(a.guildId).push(a);
    }

    let polledAccounts = 0;

    for (const [guildId, guildAccounts] of byGuild) {
        const cfg = await GuildConfig.getGuildConfig(guildId);
        if (!cfg || !cfg.socials || !cfg.socials.enabled) continue;
        const channel = client.channels.cache.get(cfg.socials.channelId);
        if (!channel) {
            logger.warn(`channel ${cfg.socials.channelId} not found in guild ${guildId}, skipping`);
            continue;
        }
        for (const account of guildAccounts) {
            try {
                await pollOneAccount(client, channel, account, { _runYtDlp: _run, Socials: SocialsModel });
                polledAccounts += 1;
            } catch (err) {
                logger.error(`unhandled error polling ${account.platform}/${account.username}: ${err.message}`);
            }
        }
    }

    return { polledGuilds: byGuild.size, polledAccounts };
}

async function startSocialsScheduler(client, deps = {}) {
    if (schedulerActive) return true;
    const spawnImpl = deps.spawnImpl || spawn;
    schedulerClient = client;

    const probe = spawnImpl('yt-dlp', ['--version']);
    const available = await new Promise((resolve) => {
        probe.on('error', () => resolve(false));
        probe.on('close', (code) => resolve(code === 0));
    });

    if (!available) {
        logger.error('yt-dlp not found on PATH, socials scheduler disabled');
        return false;
    }

    schedulerHandle = setInterval(async () => {
        try {
            await pollAllGuilds(schedulerClient);
        } catch (err) {
            logger.error(`scheduler tick error: ${err.message}`);
        }
    }, POLL_INTERVAL_MS);

    schedulerActive = true;
    logger.info(`socials scheduler started (interval ${POLL_INTERVAL_MS / 1000}s)`);
    return true;
}

function stopSocialsScheduler() {
    if (schedulerHandle) {
        clearInterval(schedulerHandle);
        schedulerHandle = null;
    }
    schedulerActive = false;
    schedulerClient = null;
    logger.info('socials scheduler stopped');
}

module.exports = {
    _runYtDlp,
    profileUrl,
    startSocialsScheduler,
    stopSocialsScheduler,
    pollAllGuilds,
    pollOneAccount,
    addAccount,
    removeAccount,
    getAccounts,
    setChannel,
};
