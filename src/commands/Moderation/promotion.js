
import {
    SlashCommandBuilder,
    EmbedBuilder,
    MessageFlags
} from 'discord.js';

import { pgDb } from '../../utils/postgresDatabase.js';

const STAFF_MANAGEMENT_ROLE_ID = '1576033973899886733';

function hasStaffManagementRole(interaction) {
    return interaction.member?.roles?.cache?.has(
        STAFF_MANAGEMENT_ROLE_ID
    );
}

function formatDate(date) {
    return new Date(date).toLocaleString();
}

function errorEmbed(message) {
    return new EmbedBuilder()
        .setColor(0xED4245)
        .setDescription(`❌ ${message}`);
}

function successEmbed(message) {
    return new EmbedBuilder()
        .setColor(0x57F287)
        .setDescription(`✅ ${message}`);
}

export default {
    data: new SlashCommandBuilder()
        .setName('promotion')
        .setDescription('Manage staff promotions')

        // ISSUE PROMOTION
        .addSubcommand(subcommand =>
            subcommand
                .setName('issue')
                .setDescription('Promote a staff member')
                .addUserOption(option =>
                    option
                        .setName('staff')
                        .setDescription('Staff member being promoted')
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option
                        .setName('new_rank')
                        .setDescription('New staff rank')
                        .setRequired(true)
                        .setMaxLength(100)
                )
                .addStringOption(option =>
                    option
                        .setName('old_rank')
                        .setDescription('Previous staff rank')
                        .setRequired(false)
                        .setMaxLength(100)
                )
                .addStringOption(option =>
                    option
                        .setName('reason')
                        .setDescription('Reason for the promotion')
                        .setRequired(true)
                        .setMaxLength(1000)
                )
        )

        // VIEW PROMOTION
        .addSubcommand(subcommand =>
            subcommand
                .setName('view')
                .setDescription('View a staff member’s latest promotion')
                .addUserOption(option =>
                    option
                        .setName('staff')
                        .setDescription('Staff member')
                        .setRequired(true)
                )
        )

        // PROMOTION HISTORY
        .addSubcommand(subcommand =>
            subcommand
                .setName('history')
                .setDescription('View a staff member’s promotion history')
                .addUserOption(option =>
                    option
                        .setName('staff')
                        .setDescription('Staff member')
                        .setRequired(true)
                )
        )

        // REMOVE PROMOTION
        .addSubcommand(subcommand =>
            subcommand
                .setName('remove')
                .setDescription('Remove a promotion record')
                .addIntegerOption(option =>
                    option
                        .setName('id')
                        .setDescription('Promotion record ID')
                        .setRequired(true)
                        .setMinValue(1)
                )
                .addStringOption(option =>
                    option
                        .setName('reason')
                        .setDescription('Reason for removing the promotion')
                        .setRequired(true)
                        .setMaxLength(1000)
                )
        ),

    category: 'moderation',

    async execute(interaction) {
        if (!interaction.guildId) {
            return interaction.reply({
                embeds: [errorEmbed('This command can only be used in a server.')],
                flags: MessageFlags.Ephemeral
            });
        }

        if (!hasStaffManagementRole(interaction)) {
            return interaction.reply({
                embeds: [errorEmbed('You do not have permission to manage staff promotions.')],
                flags: MessageFlags.Ephemeral
            });
        }

        if (!pgDb.isAvailable() || !pgDb.pool) {
            return interaction.reply({
                embeds: [errorEmbed('The database is currently unavailable.')],
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.deferReply({
            flags: MessageFlags.Ephemeral
        });

        const subcommand = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        try {
            // ISSUE
            if (subcommand === 'issue') {
                const staff = interaction.options.getUser('staff');
                const newRank = interaction.options.getString('new_rank');
                const oldRank = interaction.options.getString('old_rank');
                const reason = interaction.options.getString('reason');

                const result = await pgDb.pool.query(
                    `INSERT INTO rcrp_staff_promotions
                    (guild_id, staff_id, issued_by, old_rank, new_rank, reason)
                    VALUES ($1, $2, $3, $4, $5, $6)
                    RETURNING id, created_at`,
                    [
                        guildId,
                        staff.id,
                        interaction.user.id,
                        oldRank,
                        newRank,
                        reason
                    ]
                );

                const record = result.rows[0];

                return interaction.editReply({
                    embeds: [
                        successEmbed(
                            `Staff promotion recorded successfully.\n\n` +
                            `**Record ID:** ${record.id}\n` +
                            `**Staff Member:** ${staff.tag}\n` +
                            `**Previous Rank:** ${oldRank || 'Not specified'}\n` +
                            `**New Rank:** ${newRank}\n` +
                            `**Reason:** ${reason}\n` +
                            `**Issued By:** ${interaction.user.tag}\n` +
                            `**Date:** ${formatDate(record.created_at)}`
                        )
                    ]
                });
            }

            // VIEW LATEST PROMOTION
            if (subcommand === 'view') {
                const staff = interaction.options.getUser('staff');

                const result = await pgDb.pool.query(
                    `SELECT id, old_rank, new_rank, reason, created_at
                     FROM rcrp_staff_promotions
                     WHERE guild_id = $1
                     AND staff_id = $2
                     AND status = 'active'
                     ORDER BY created_at DESC
                     LIMIT 1`,
                    [guildId, staff.id]
                );

                if (result.rows.length === 0) {
                    return interaction.editReply({
                        embeds: [
                            errorEmbed(`No active promotion records found for ${staff.tag}.`)
                        ]
                    });
                }

                const record = result.rows[0];

                const embed = new EmbedBuilder()
                    .setColor(0x57F287)
                    .setTitle(`Latest Promotion — ${staff.tag}`)
                    .addFields(
                        {
                            name: 'Record ID',
                            value: String(record.id),
                            inline: true
                        },
                        {
                            name: 'Previous Rank',
                            value: record.old_rank || 'Not specified',
                            inline: true
                        },
                        {
                            name: 'New Rank',
                            value: record.new_rank,
                            inline: true
                        },
                        {
                            name: 'Reason',
                            value: record.reason
                        },
                        {
                            name: 'Date',
                            value: formatDate(record.created_at)
                        }
                    );

                return interaction.editReply({ embeds: [embed] });
            }

            // HISTORY
            if (subcommand === 'history') {
                const staff = interaction.options.getUser('staff');

                const result = await pgDb.pool.query(
                    `SELECT id, old_rank, new_rank, reason, status,
                            created_at, removed_at
                     FROM rcrp_staff_promotions
                     WHERE guild_id = $1
                     AND staff_id = $2
                     ORDER BY created_at DESC
                     LIMIT 15`,
                    [guildId, staff.id]
                );

                if (result.rows.length === 0) {
                    return interaction.editReply({
                        embeds: [
                            errorEmbed(`No promotion history found for ${staff.tag}.`)
                        ]
                    });
                }

                const embed = new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setTitle(`Promotion History — ${staff.tag}`)
                    .setDescription(
                        result.rows.map(record =>
                            `**#${record.id} — ${record.new_rank}**\n` +
                            `Previous Rank: ${record.old_rank || 'Not specified'}\n` +
                            `Reason: ${record.reason}\n` +
                            `Status: ${record.status}\n` +
                            `Date: ${formatDate(record.created_at)}` +
                            (record.removed_at
                                ? `\nRemoved: ${formatDate(record.removed_at)}`
                                : '')
                        ).join('\n\n')
                    )
                    .setFooter({
                        text: 'Showing the latest 15 records'
                    });

                return interaction.editReply({ embeds: [embed] });
            }

            // REMOVE
            if (subcommand === 'remove') {
                const id = interaction.options.getInteger('id');
                const reason = interaction.options.getString('reason');

                const result = await pgDb.pool.query(
                    `UPDATE rcrp_staff_promotions
                     SET status = 'removed',
                         removed_by = $1,
                         removed_reason = $2,
                         removed_at = CURRENT_TIMESTAMP
                     WHERE id = $3
                     AND guild_id = $4
                     AND status = 'active'
                     RETURNING staff_id, old_rank, new_rank`,
                    [
                        interaction.user.id,
                        reason,
                        id,
                        guildId
                    ]
                );

                if (result.rowCount === 0) {
                    return interaction.editReply({
                        embeds: [
                            errorEmbed('That promotion was not found or has already been removed.')
                        ]
                    });
                }

                const record = result.rows[0];

                return interaction.editReply({
                    embeds: [
                        successEmbed(
                            `Promotion #${id} has been removed.\n\n` +
                            `**Staff ID:** ${record.staff_id}\n` +
                            `**Previous Rank:** ${record.old_rank || 'Not specified'}\n` +
                            `**New Rank:** ${record.new_rank}\n` +
                            `**Removed By:** ${interaction.user.tag}\n` +
                            `**Reason:** ${reason}`
                        )
                    ]
                });
            }

        } catch (error) {
            console.error('[STAFF PROMOTION ERROR]', error);

            return interaction.editReply({
                embeds: [
                    errorEmbed('Something went wrong while managing the staff promotion. Check the bot logs.')
                ]
            });
        }
    }
};
