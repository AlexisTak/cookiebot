const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { pollOneAccount } = require('../../src/services/socials');
const { getGuildConfig } = require('../../utils/guildConfig');
const Socials = require('../../models/SocialsSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-check')
        .setDescription('Forcer une vérification immédiate des comptes de ce serveur')
        .setDescriptionLocalizations({ fr: 'Forcer une vérification immédiate des comptes de ce serveur' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    permissions: PermissionFlagsBits.ManageGuild,
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const cfg = await getGuildConfig(interaction.guildId);
        if (!cfg || !cfg.socials || !cfg.socials.channelId) {
            return interaction.editReply({ content: 'Aucun salon de notification configuré.' });
        }

        const accounts = await Socials.find({ guildId: interaction.guildId, disabled: { $ne: true } }).lean();
        if (accounts.length === 0) {
            return interaction.editReply({ content: 'Aucun compte surveillé sur ce serveur.' });
        }

        const channel = interaction.client.channels.cache.get(cfg.socials.channelId);
        if (!channel) {
            return interaction.editReply({ content: 'Salon de notification introuvable. Reconfigure avec `/socials-setup`.' });
        }

        let sent = 0;
        for (const account of accounts) {
            const res = await pollOneAccount(interaction.client, channel, account, { Socials });
            sent += res.sent;
        }

        await interaction.editReply({ content: sent > 0 ? `${sent} nouveau(x) post(s) envoyé(s).` : 'Aucun nouveau post.' });
    },
};
