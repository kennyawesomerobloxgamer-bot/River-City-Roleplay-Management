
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
        .setName('infraction')
        .setDescription('Manage staff infractions')

        .addSubcommand(subcommand =>
            subcommand
                .setName('issue')
                .setDescription('Issue a staff infraction')
                .addUserOption(option =>
                    option
                        .setName('staff')
                        .setDescription('Staff member receiving the infraction')
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option
                        .setName('type')
                        .setDescription('Type of infraction')
                        .setRequired(true)
                        .addChoices(
                            { name: 'Warning', value: 'Warning' },
                            { name: 'Strike', value: 'Strike' },
                            { name: 'Suspension', value: 'Suspension' },
                            { name: 'Staff Blacklisted', value: 'Staff Blacklisted' }
                        )
                )
                .addStringOption(option =>
                    option
                        .setName('reason')
                        .setDescription('Reason for the infraction')
                        .setRequired(true)
                        .setMaxLength(1000)
                )
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName('view')
                .setDescription('View a staff member’s active infractions')
                .addUserOption(option =>
                    option
                        .setName('staff')
                        .setDescription('Staff member')
                        .setRequired(true)
                )
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName('history')
                .setDescription('View a staff member’s infraction history')
                .addUserOption(option =>
                    option
                        .setName('staff')
                        .setDescription('Staff member')
                        .setRequired(true)
                )
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName('remove')
                .setDescription('Remove an active staff infraction')
                .addIntegerOption(option =>
                    option
                        .setName('id')
                        .setDescription('Infraction record ID')
                        .setRequired(true)
                        .setMinValue(1)
                )
                .addStringOption(option =>
                    option
                        .setName('reason')
                        .setDescription('Reason for removing the infraction')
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
                embeds: [errorEmbed('You do not have permission to manage staff infractions.')],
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
                const type = interaction.options.getString('type');
                const reason = interaction.options.getString('reason');

                const result = await pgDb.pool.query(
                    `INSERT INTO rcrp_staff_infractions
                    (guild_id, staff_id, issued_by, infraction_type, reason)
                    VALUES ($1, $2, $3, $4, $5)
                    RETURNING id, created_at`,
                    [
                        guildId,
                        staff.id,
                        interaction.user.id,
                        type,
                        reason
                    ]
                );

                const record = result.rows[0];

                return interaction.editReply({
                    embeds: [
                        successEmbed(
                            `Staff infraction issued successfully.\n\n` +
                            `**Record ID:** ${record.id}\n` +
                            `**Staff Member:** ${staff.tag}\n` +
                            `**Type:** ${type}\n` +
                            `**Reason:** ${reason}\n` +
                            `**Issued By:** ${interaction.user.tag}\n` +
                            `**Date:** ${formatDate(record.created_at)}`
                        )
                    ]
                });
            }

            // VIEW ACTIVE INFRACTIONS
            if (subcommand === 'view') {
                const staff = interaction.options.getUser('staff');

                const result = await pgDb.pool.query(
                    `SELECT id, infraction_type, reason, created_at
                     FROM rcrp_staff_infractions
                     WHERE guild_id = $1
                     AND staff_id = $2
                     AND status = 'active'
                     ORDER BY created_at DESC
                     LIMIT 10`,
                    [guildId, staff.id]
                );

                if (result.rows.length === 0) {
                    return interaction.editReply({
                        embeds: [
                            successEmbed(`${staff.tag} has no active infractions.`)
                        ]
                    });
                }

                const embed = new EmbedBuilder()
                    .setColor(0xFEE75C)
                    .setTitle(`Active Infractions — ${staff.tag}`)
                    .setDescription(
                        result.rows.map(record =>
                            `**#${record.id} — ${record.infraction_type}**\n` +
                            `Reason: ${record.reason}\n` +
                            `Date: ${formatDate(record.created_at)}`
                        ).join('\n\n')
                    )
                    .setFooter({
                        text: `Showing up to 10 records for ${staff.id}`
                    });

                return interaction.editReply({ embeds: [embed] });
            }

            // HISTORY
            if (subcommand === 'history') {
                const staff = interaction.options.getUser('staff');

                const result = await pgDb.pool.query(
                    `SELECT id, infraction_type, reason, status,
                            created_at, removed_at
                     FROM rcrp_staff_infractions
                     WHERE guild_id = $1
                     AND staff_id = $2
                     ORDER BY created_at DESC
                     LIMIT 15`,
                    [guildId, staff.id]
                );

                if (result.rows.length === 0) {
                    return interaction.editReply({
                        embeds: [
                            successEmbed(`No infraction history found for ${staff.tag}.`)
                        ]
                    });
                }

                const embed = new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setTitle(`Infraction History — ${staff.tag}`)
                    .setDescription(
                        result.rows.map(record =>
                            `**#${record.id} — ${record.infraction_type}**\n` +
                            `Reason: ${record.reason}\n` +
                            `Status: ${record.status}\n` +
                            `Issued: ${formatDate(record.created_at)}` +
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
                    `UPDATE rcrp_staff_infractions
                     SET status = 'removed',
                         removed_by = $1,
                         removed_reason = $2,
                         removed_at = CURRENT_TIMESTAMP
                     WHERE id = $3
                     AND guild_id = $4
                     AND status = 'active'
                     RETURNING staff_id, infraction_type`,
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
                            errorEmbed('That infraction was not found or has already been removed.')
                        ]
                    });
                }

                return interaction.editReply({
                    embeds: [
                        successEmbed(
                            `Infraction #${id} has been removed.\n\n` +
                            `**Staff ID:** ${result.rows[0].staff_id}\n` +
                            `**Type:** ${result.rows[0].infraction_type}\n` +
                            `**Removed By:** ${interaction.user.tag}\n` +
                            `**Reason:** ${reason}`
                        )
                    ]
                });
            }

        } catch (error) {
            console.error('[STAFF INFRACTION ERROR]', error);

            return interaction.editReply({
                embeds: [
                    errorEmbed('Something went wrong while managing the staff infraction. Check the bot logs.')
                ]
            });
        }
    }
};
