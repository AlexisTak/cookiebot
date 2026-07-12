const mongoose = require('mongoose');

const SocialsSchema = new mongoose.Schema({
    guildId: { type: String, required: true, index: true },
    platform: { type: String, required: true, enum: ['tiktok', 'instagram'] },
    username: { type: String, required: true },
    lastPostId: { type: String, default: '' },
    lastCheckedAt: { type: Date, default: null },
    disabled: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
    createdBy: { type: String, required: true },
});

SocialsSchema.index({ guildId: 1, platform: 1, username: 1 }, { unique: true });

module.exports = mongoose.model('Socials', SocialsSchema);
