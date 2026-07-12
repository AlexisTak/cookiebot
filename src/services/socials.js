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

module.exports = {
    _runYtDlp,
    profileUrl,
    // Stubs filled in by later tasks; exporting now so the module shape is stable.
    startSocialsScheduler: () => {},
    stopSocialsScheduler: () => {},
    pollAllGuilds: async () => {},
    pollOneAccount,
    addAccount,
    removeAccount,
    getAccounts,
    setChannel,
};
