const { spawn } = require('child_process');
const { buildSocialEmbed } = require('./socialsEmbed');
const Socials = require('../../models/SocialsSchema');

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

module.exports = {
    _runYtDlp,
    profileUrl,
    // Stubs filled in by later tasks; exporting now so the module shape is stable.
    startSocialsScheduler: () => {},
    stopSocialsScheduler: () => {},
    pollAllGuilds: async () => {},
    pollOneAccount: async () => {},
    addAccount,
    removeAccount,
    getAccounts,
    setChannel: async () => {},
};
