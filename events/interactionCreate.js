const { MessageFlags } = require('discord.js');
const { resolveComponent } = require('../handlers/componentHandler');
const log = require('../utils/log');
const logger = log.scope('interactionCreate');

module.exports = {
    name: 'interactionCreate',
    async execute(interaction, client) {
        if (interaction.isChatInputCommand()) {
            const command = client.commands.get(interaction.commandName);
            if (!command) return;

            // Commands are registered guild-only (src/cmd.js), but a command published
            // before that policy is still offered in DMs until it is re-registered —
            // and in a DM `interaction.member` is null. Without this guard the
            // permission check below throws a TypeError *outside* the try, so the user
            // just sees "the application did not respond".
            if (!interaction.inGuild()) {
                return interaction.reply({ content: 'Cette commande ne fonctionne que sur un serveur.', flags: MessageFlags.Ephemeral });
            }

            if (command.permissions && !interaction.member.permissions.has(command.permissions)) {
                return interaction.reply({ content: 'Tu n\'as pas la permission d\'utiliser cette commande.', flags: MessageFlags.Ephemeral });
            }

            try {
                await command.execute(interaction, client);
            } catch (error) {
                logger.error(error);
                const payload = { content: 'Erreur lors de l\'exécution de la commande', flags: MessageFlags.Ephemeral };
                if (interaction.deferred || interaction.replied) {
                    await interaction.editReply(payload).catch(() => {});
                } else {
                    await interaction.reply(payload).catch(() => {});
                }
            }
            return;
        }

        if (interaction.isAutocomplete()) {
            const command = client.commands.get(interaction.commandName);
            if (command?.autocomplete) await command.autocomplete(interaction).catch(() => {});
            return;
        }

        if (interaction.isModalSubmit()) {
            const handler = resolveComponent(client, 'modal', interaction.customId);
            if (handler) {
                try {
                    await handler(interaction);
                } catch (error) {
                    logger.error('Modal handler error:', error);
                    const payload = { content: 'Une erreur est survenue lors du traitement de ta saisie.', flags: MessageFlags.Ephemeral };
                    if (interaction.deferred || interaction.replied) {
                        await interaction.editReply(payload).catch(() => {});
                    } else {
                        await interaction.reply(payload).catch(() => {});
                    }
                }
            }
            return;
        }

        if (interaction.isButton()) {
            const handler = resolveComponent(client, 'button', interaction.customId);
            if (handler) {
                try {
                    await handler(interaction);
                } catch (error) {
                    logger.error('Button handler error:', error);
                    const payload = { content: 'Une erreur est survenue. Réessaie.', flags: MessageFlags.Ephemeral };
                    if (interaction.deferred || interaction.replied) {
                        await interaction.editReply(payload).catch(() => {});
                    } else {
                        await interaction.reply(payload).catch(() => {});
                    }
                }
            }
        }
    }
};
