# Discord API pitfalls hit in this codebase

## `member.permissions` is guild-level, not channel-level
`GuildMember#permissions` is computed from the member's roles **ignoring channel overwrites**. A permission granted only by an overwrite on one channel (the ticket system grants the support role ManageChannels per ticket channel) is invisible to it.

Consequence: checking `member.permissions.has(ManageChannels)` locked support staff out of their own tickets. Closing now goes through `utils/tickets.js` `canCloseTicket(member, userId, ticket, config)` — owner, **or** holder of `config.ticketSupportRoleId`, **or** guild-wide moderator. Use `interaction.memberPermissions` (channel-aware) or an explicit role check when the permission comes from an overwrite.

## The bot's hierarchy is not the caller's hierarchy
Any command that hands a role to the bot to assign later (`/autorole set`, `/reactionrole add`, `/levelrole set`) must check **both**: the role is below the bot's top role (else the assignment silently fails) **and** below the caller's top role — `utils/roles.js` `memberOutranks(member, role)`.

Without the second check, a Manage Guild moderator without Manage Roles could bind a role above their own and have the bot promote them — an escalation Discord itself would never allow. Guild owner and administrators are exempt (they already outrank everything).

## Custom emoji never equal their stored form
A reaction carries `emoji.id` (snowflake) and `emoji.name`; config stores whatever an admin typed, usually the full mention `<:name:id>` or `<a:name:id>`. Comparing raw never matches — a starboard configured with a custom emoji silently never fired. `utils/starboard.js` `matchesConfiguredEmoji()` normalizes the configured value and accepts an id **or** name match. `/reactionrole` already did this correctly; reuse either for any emoji-configurable feature.

## Voice commands need a voice check
Lavalink player controls act on the guild player, not on the caller. `/skip`, `/stop`, `/pause`, `/resume`, `/volume`, `/loop`, `/shuffle`, `/remove`, `/skipto` all guard with `utils/music.js` `voiceBlocker(interaction)`: the caller must be in the bot's voice channel (any voice channel if the bot is idle). Read-only commands (`/queue`, `/nowplaying`, `/lyrics`) do not.

## Intents are caches, not just flags
`GuildPresences` made discord.js keep a presence object for every member of every guild. It was removed (only `/userinfo` used it). Ask what a new intent forces into memory before enabling it.
