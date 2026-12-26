
import {
    SlashCommandBuilder,
    EmbedBuilder,
    MessageFlags,
} from 'discord.js';

const SESSION_ROLE_ID = '1576033973899886733';
const SESSION_CHANNEL_ID = '1574399994914410507';

let sessionActive = false;
let sessionHost = null;
let sessionStartedAt = null;

function hasSessionPermission(interaction) {
    const roles = interaction.member?.roles;

    if (Array.isArray(roles)) {
        return roles.includes(SESSION_ROLE_ID);
    }

    return roles?.cache?.has(SESSION_ROLE_ID) ?? false;
}

async function getSessionChannel(guild) {
    const channel = await guild.channels.fetch(
        SESSION_CHANNEL_ID
    );

    if (!channel || !channel.isTextBased()) {
        throw new Error('Session announcement channel not found.');
    }

    return channel;
}

export default {
    data: new SlashCommandBuilder()
        .setName('session')
        .setDescription('Manage River City Roleplay sessions')

        .addSubcommand(subcommand =>
            subcommand
                .setName('start')
                .setDescription('Start a new RCRP session')
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName('end')
                .setDescription('End the current RCRP session')
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName('status')
                .setDescription('Check the current session status')
        )

        .addSubcommand(subcommand =>
            subcommand
                .setName('vote')
                .setDescription('Create a session interest vote')
        ),

    async execute(interaction) {
        const subcommand = interaction.options.getSubcommand();

        if (
            ['start', 'end'].includes(subcommand) &&
            !hasSessionPermission(interaction)
        ) {
            return interaction.reply({
                content: 'You do not have permission to manage sessions.',
                flags: MessageFlags.Ephemeral,
            });
        }

        try {
            const channel = await getSessionChannel(
                interaction.guild
            );

            // START
            if (subcommand === 'start') {
                if (sessionActive) {
                    return interaction.reply({
                        content: 'A session is already active.',
                        flags: MessageFlags.Ephemeral,
                    });
                }

                const embed = new EmbedBuilder()
                    .setColor('#57F287')
                    .setTitle('River City Roleplay | Session Started')
                    .setDescription(
                        `A new RCRP session has started!\n\n` +
                        `**Host:** ${interaction.user}\n` +
                        `**Status:** Active\n\n` +
                        'Come join us in River City Roleplay!'
                    )
                    .setTimestamp();

                await channel.send({
                    content: '@everyone',
                    embeds: [embed],
                    allowedMentions: {
                        parse: ['everyone'],
                    },
                });

                sessionActive = true;
                sessionHost = interaction.user;
                sessionStartedAt = Date.now();

                return interaction.reply({
                    content: 'Your session announcement has been posted!',
                    flags: MessageFlags.Ephemeral,
                });
            }

            // END
            if (subcommand === 'end') {
                if (!sessionActive) {
                    return interaction.reply({
                        content: 'There is no active session to end.',
                        flags: MessageFlags.Ephemeral,
                    });
                }

                const duration = Math.floor(
                    (Date.now() - sessionStartedAt) / 60000
                );

                const embed = new EmbedBuilder()
                    .setColor('#ED4245')
                    .setTitle('River City Roleplay | Session Ended')
                    .setDescription(
                        `The RCRP session has ended.\n\n` +
                        `**Host:** ${sessionHost}\n` +
                        `**Ended by:** ${interaction.user}\n` +
                        `**Duration:** ${duration} minutes`
                    )
                    .setTimestamp();

                await channel.send({
                    embeds: [embed],
                });

                sessionActive = false;
                sessionHost = null;
                sessionStartedAt = null;

                return interaction.reply({
                    content: 'The RCRP session has been ended.',
                    flags: MessageFlags.Ephemeral,
                });
            }

            // STATUS
            if (subcommand === 'status') {
                if (!sessionActive) {
                    return interaction.reply({
                        embeds: [
                            new EmbedBuilder()
                                .setColor('#ED4245')
                                .setTitle('RCRP Session Status')
                                .setDescription(
                                    'There is currently no active session.'
                                )
                                .setTimestamp(),
                        ],
                    });
                }

                const duration = Math.floor(
                    (Date.now() - sessionStartedAt) / 60000
                );

                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor('#57F287')
                            .setTitle('RCRP Session Status')
                            .setDescription(
                                `**Status:** Active\n` +
                                `**Host:** ${sessionHost}\n` +
                                `**Duration:** ${duration} minutes`
                            )
                            .setTimestamp(),
                    ],
                });
            }

            // VOTE
            if (subcommand === 'vote') {
                const embed = new EmbedBuilder()
                    .setColor('#5865F2')
                    .setTitle('River City Roleplay | Session Vote')
                    .setDescription(
                        '**Would you like an RCRP session?**\n\n' +
                        'React below to cast your vote!\n\n' +
                        '👍 = Yes, start a session\n' +
                        '👎 = No, not right now\n\n' +
                        `**Vote started by:** ${interaction.user}`
                    )
                    .setFooter({
                        text: 'River City Roleplay Community',
                    })
                    .setTimestamp();

                const voteMessage = await channel.send({
                    embeds: [embed],
                });

                await voteMessage.react('👍');
                await voteMessage.react('👎');

                return interaction.reply({
                    content: 'Your session vote has been posted!',
                    flags: MessageFlags.Ephemeral,
                });
            }
        } catch (error) {
            console.error('Session command error:', error);

            const response = {
                content: 'Something went wrong managing the RCRP session. Check the bot logs.',
                flags: MessageFlags.Ephemeral,
            };

            if (interaction.replied || interaction.deferred) {
                return interaction.followUp(response);
            }

            return interaction.reply(response);
        }
    },
};
