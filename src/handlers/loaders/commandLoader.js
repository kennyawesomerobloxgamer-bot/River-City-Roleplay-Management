
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { Collection } from 'discord.js';
import { logger } from '../../utils/logger.js';
import botConfig from '../../config/bot.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_COMMANDS = 100;
const COMMAND_COUNT_WARN_THRESHOLD = 90;

// Get all subcommands for logging.
function getSubcommandInfo(commandData) {
    const subcommands = [];

    for (const option of commandData.options ?? []) {
        if (option.type === 1) {
            subcommands.push(option.name);
        }

        if (option.type === 2) {
            for (const subOption of option.options ?? []) {
                if (subOption.type === 1) {
                    subcommands.push(
                        `${option.name}/${subOption.name}`
                    );
                }
            }
        }
    }

    return subcommands;
}

// Recursively find command files.
async function getAllFiles(directory, fileList = []) {
    const files = await fs.readdir(directory, {
        withFileTypes: true,
    });

    for (const file of files) {
        const filePath = path.join(directory, file.name);

        if (file.isDirectory()) {
            if (file.name === 'modules') {
                continue;
            }

            await getAllFiles(filePath, fileList);
        } else if (file.name.endsWith('.js')) {
            fileList.push(filePath);
        }
    }

    return fileList;
}

// Load all commands.
export async function loadCommands(client) {
    client.commands = new Collection();

    const commandsPath = path.join(
        __dirname,
        '../../commands'
    );

    const commandFiles = await getAllFiles(commandsPath);

    logger.info(
        `Found ${commandFiles.length} command files to load`
    );

    for (const filePath of commandFiles) {
        const normalizedPath = filePath.replace(/\\/g, '/');

        try {
            const moduleUrl = pathToFileURL(filePath).href;

            const commandModule = await import(moduleUrl);
            const command =
                commandModule.default || commandModule;

            if (
                !command.data ||
                typeof command.execute !== 'function'
            ) {
                logger.warn(
                    `Invalid command file: ${normalizedPath}`
                );
                continue;
            }

            const commandName = command.data.name;

            if (!commandName) {
                logger.warn(
                    `Command has no name: ${normalizedPath}`
                );
                continue;
            }

            if (client.commands.has(commandName)) {
                logger.warn(
                    `Duplicate command /${commandName} skipped: ${normalizedPath}`
                );
                continue;
            }

            command.category = path.basename(
                path.dirname(filePath)
            );

            command.filePath = normalizedPath;

            client.commands.set(commandName, command);

            const subcommands = getSubcommandInfo(
                command.data.toJSON()
            );

            logger.info(
                `Loaded command: /${commandName} from ${normalizedPath}`
            );

            if (subcommands.length > 0) {
                logger.info(
                    `Subcommands: ${subcommands.join(', ')}`
                );
            }
        } catch (error) {
            logger.error(
                `FAILED TO LOAD COMMAND: ${normalizedPath}`
            );

            logger.error(
                error.stack || error.message || String(error)
            );
        }
    }

    logger.info(
        `Successfully loaded ${client.commands.size} unique commands`
    );

    return client.commands;
}

// Prepare commands for Discord.
function collectCommandPayloads(client) {
    const commands = [];
    let totalSubcommands = 0;

    for (const command of client.commands.values()) {
        if (
            !command.data ||
            typeof command.data.toJSON !== 'function'
        ) {
            logger.warn(
                'Skipping command with invalid data.'
            );
            continue;
        }

        const commandJson = command.data.toJSON();

        commands.push(commandJson);

        totalSubcommands += getSubcommandInfo(
            commandJson
        ).length;
    }

    return {
        commands,
        totalSubcommands,
    };
}

// Validate command names and descriptions.
function validateCommands(commands) {
    const errors = [];

    for (const command of commands) {
        if (!command.name || command.name.length > 32) {
            errors.push(
                `Invalid command name: ${command.name}`
            );
        }

        if (
            !command.description ||
            command.description.length > 100
        ) {
            errors.push(
                `Invalid description for /${command.name}`
            );
        }

        for (const option of command.options ?? []) {
            if (option.name?.length > 32) {
                errors.push(
                    `Invalid option name in /${command.name}`
                );
            }

            if (option.description?.length > 100) {
                errors.push(
                    `Invalid option description in /${command.name}`
                );
            }

            for (const subOption of option.options ?? []) {
                if (subOption.name?.length > 32) {
                    errors.push(
                        `Invalid subcommand name in /${command.name}`
                    );
                }

                if (subOption.description?.length > 100) {
                    errors.push(
                        `Invalid subcommand description in /${command.name}`
                    );
                }
            }
        }
    }

    if (errors.length > 0) {
        for (const error of errors) {
            logger.error(error);
        }

        throw new Error(
            `Command validation failed with ${errors.length} errors`
        );
    }
}

// Never silently truncate commands.
function prepareCommandsForRegistration(commands) {
    if (commands.length >= COMMAND_COUNT_WARN_THRESHOLD) {
        logger.warn(
            `Command count (${commands.length}) is near Discord's ${MAX_COMMANDS} command limit`
        );
    }

    if (commands.length > MAX_COMMANDS) {
        throw new Error(
            `You have ${commands.length} top-level commands. Discord allows a maximum of ${MAX_COMMANDS}. Remove unnecessary commands before registration.`
        );
    }

    return commands;
}

// Register global slash commands.
async function registerGlobalCommands(
    client,
    clientId,
    commands
) {
    if (!clientId) {
        throw new Error(
            'CLIENT_ID is required for slash command registration'
        );
    }

    if (!client.rest) {
        throw new Error(
            'Discord REST client is unavailable'
        );
    }

    logger.info('Validating commands...');

    validateCommands(commands);

    const commandsToRegister =
        prepareCommandsForRegistration(commands);

    if (botConfig.commands?.deleteCommands) {
        logger.info(
            'Clearing existing global commands...'
        );

        await client.rest.put(
            `/applications/${clientId}/commands`,
            {
                body: [],
            }
        );
    }

    logger.info(
        `Registering ${commandsToRegister.length} global commands...`
    );

    await client.rest.put(
        `/applications/${clientId}/commands`,
        {
            body: commandsToRegister,
        }
    );

    logger.info(
        `Successfully registered ${commandsToRegister.length} global commands`
    );

    logger.info(
        'Global slash command registration complete.'
    );
}

// Public registration function.
export async function registerCommands(
    client,
    options = {}
) {
    const { clientId = null } = options;

    try {
        const {
            commands,
            totalSubcommands,
        } = collectCommandPayloads(client);

        logger.info(
            `Top-level commands: ${commands.length}`
        );

        logger.info(
            `Total subcommands: ${totalSubcommands}`
        );

        await registerGlobalCommands(
            client,
            clientId,
            commands
        );
    } catch (error) {
        logger.error(
            `COMMAND REGISTRATION FAILED: ${error.stack || error.message}`
        );

        throw error;
    }
}

// Reload an individual command.
export async function reloadCommand(
    client,
    commandName
) {
    const command = client.commands.get(commandName);

    if (!command) {
        return {
            success: false,
            message: `Command "${commandName}" not found`,
        };
    }

    try {
        const moduleUrl = pathToFileURL(
            path.resolve(command.filePath)
        );

        moduleUrl.searchParams.set(
            't',
            Date.now().toString()
        );

        const imported = await import(moduleUrl.href);

        const newCommand =
            imported.default || imported;

        if (
            !newCommand.data ||
            typeof newCommand.execute !== 'function'
        ) {
            throw new Error(
                'Reloaded file is not a valid command'
            );
        }

        newCommand.filePath = command.filePath;
        newCommand.category = command.category;

        client.commands.set(
            commandName,
            newCommand
        );

        logger.info(
            `Reloaded command: ${commandName}`
        );

        return {
            success: true,
            message: `Successfully reloaded command "${commandName}"`,
        };
    } catch (error) {
        logger.error(
            `FAILED TO RELOAD ${commandName}: ${error.stack || error.message}`
        );

        return {
            success: false,
            message: `Error reloading command: ${error.message}`,
        };
    }
}
