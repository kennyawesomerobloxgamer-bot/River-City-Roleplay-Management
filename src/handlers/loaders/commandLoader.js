
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { Collection } from 'discord.js';
import { logger } from '../../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_COMMANDS = 100;
const COMMAND_COUNT_WARN_THRESHOLD = 90;

// ========================================
// SUBCOMMAND INFORMATION
// ========================================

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

// ========================================
// FIND COMMAND FILES
// ========================================

async function getAllFiles(directory, fileList = []) {
    const files = await fs.readdir(directory, {
        withFileTypes: true,
    });

    for (const file of files) {
        const filePath = path.join(directory, file.name);

        if (file.isDirectory()) {
            if (file.name === 'modules') continue;

            await getAllFiles(filePath, fileList);
        } else if (file.name.endsWith('.js')) {
            fileList.push(filePath);
        }
    }

    return fileList;
}

// ========================================
// LOAD COMMANDS
// ========================================

export async function loadCommands(client) {
    client.commands = new Collection();

    const commandsPath = path.join(
        __dirname,
        '../../commands'
    );

    const commandFiles = await getAllFiles(commandsPath);

    logger.info(`Found ${commandFiles.length} command files`);

    for (const filePath of commandFiles) {
        const normalizedPath = filePath.replace(/\\/g, '/');

        try {
            const moduleUrl = pathToFileURL(filePath).href;
            const imported = await import(moduleUrl);

            const command = imported.default || imported;

            if (
                !command.data ||
                typeof command.execute !== 'function'
            ) {
                logger.warn(`Invalid command: ${normalizedPath}`);
                continue;
            }

            const commandName = command.data.name;

            if (!commandName) {
                logger.warn(`Command has no name: ${normalizedPath}`);
                continue;
            }

            if (client.commands.has(commandName)) {
                logger.warn(`Duplicate command /${commandName} skipped`);
                continue;
            }

            command.category = path.basename(
                path.dirname(filePath)
            );

            command.filePath = normalizedPath;

            client.commands.set(commandName, command);

            logger.info(`Loaded command: /${commandName}`);

            const subcommands = getSubcommandInfo(
                command.data.toJSON()
            );

            if (subcommands.length) {
                logger.info(
                    `Subcommands: ${subcommands.join(', ')}`
                );
            }
        } catch (error) {
            logger.error(`FAILED TO LOAD: ${normalizedPath}`);
            logger.error(error.stack || error.message);
        }
    }

    logger.info(
        `Successfully loaded ${client.commands.size} commands`
    );

    return client.commands;
}

// ========================================
// PREPARE COMMANDS
// ========================================

function collectCommandPayloads(client) {
    const commands = [];
    let totalSubcommands = 0;

    for (const command of client.commands.values()) {
        if (
            !command.data ||
            typeof command.data.toJSON !== 'function'
        ) {
            logger.warn('Skipping invalid command data');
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

// ========================================
// VALIDATE COMMANDS
// ========================================

function validateCommands(commands) {
    const errors = [];

    function validateOptions(options, commandName, location = '') {
        let optionalFound = false;

        for (const option of options ?? []) {
            const optionLocation = location
                ? `${location} > ${option.name}`
                : option.name;

            if (option.name?.length > 32) {
                errors.push(
                    `Invalid option name: /${commandName} > ${optionLocation}`
                );
            }

            if (option.description?.length > 100) {
                errors.push(
                    `Invalid option description: /${commandName} > ${optionLocation}`
                );
            }

            if (option.options) {
                validateOptions(
                    option.options,
                    commandName,
                    optionLocation
                );
            }

            if (option.required === false) {
                optionalFound = true;
            }

            if (option.required === true && optionalFound) {
                errors.push(
                    `INVALID OPTION ORDER: /${commandName} > ${optionLocation}. Required option "${option.name}" appears after an optional option.`
                );
            }
        }
    }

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
                `Invalid description: /${command.name}`
            );
        }

        validateOptions(
            command.options,
            command.name
        );
    }

    if (errors.length) {
        errors.forEach(error => logger.error(error));

        throw new Error(
            `Command validation failed: ${errors.length} errors`
        );
    }

    logger.info('All slash command validations passed.');
}

// ========================================
// CHECK COMMAND LIMIT
// ========================================

function prepareCommands(commands) {
    if (commands.length >= COMMAND_COUNT_WARN_THRESHOLD) {
        logger.warn(
            `You have ${commands.length} commands. Discord's limit is ${MAX_COMMANDS}.`
        );
    }

    if (commands.length > MAX_COMMANDS) {
        throw new Error(
            `Too many commands: ${commands.length}/${MAX_COMMANDS}`
        );
    }

    return commands;
}

// ========================================
// VERIFY DISCORD APPLICATION
// ========================================

function verifyApplication(client, clientId) {
    if (!client.user) {
        throw new Error(
            'Discord client is not logged in. Cannot register commands.'
        );
    }

    if (!clientId) {
        throw new Error(
            'CLIENT_ID is missing from application configuration.'
        );
    }

    if (!/^\d{17,20}$/.test(String(clientId))) {
        throw new Error(
            `CLIENT_ID is invalid: ${clientId}`
        );
    }

    const loggedInBotId = client.user.id;

    logger.info(`Configured CLIENT_ID: ${clientId}`);
    logger.info(`Logged-in bot ID: ${loggedInBotId}`);

    if (String(clientId) !== String(loggedInBotId)) {
        throw new Error(
            [
                'DISCORD APPLICATION ID MISMATCH!',
                `CLIENT_ID is ${clientId}`,
                `The logged-in bot ID is ${loggedInBotId}`,
                'Your Railway CLIENT_ID and DISCORD_TOKEN must belong to the same Discord application.',
                'Update CLIENT_ID or DISCORD_TOKEN in Railway Variables.'
            ].join(' ')
        );
    }

    logger.info('Discord application ID verified successfully.');
}

// ========================================
// REGISTER GLOBAL COMMANDS
// ========================================

async function registerGlobalCommands(client, clientId, commands) {
    if (!client.rest) {
        throw new Error('Discord REST client is unavailable.');
    }

    verifyApplication(client, clientId);

    logger.info('Validating slash commands...');

    validateCommands(commands);

    const commandsToRegister = prepareCommands(commands);

    logger.info(
        `Registering ${commandsToRegister.length} global slash commands...`
    );

    const result = await client.rest.put(
        `/applications/${clientId}/commands`,
        {
            body: commandsToRegister,
        }
    );

    logger.info(
        `Discord accepted ${result.length} global slash commands.`
    );

    logger.info(
        'Global slash command registration successful.'
    );

    return result;
}

// ========================================
// PUBLIC REGISTRATION FUNCTION
// ========================================

export async function registerCommands(client, options = {}) {
    const clientId = options.clientId;

    try {
        const {
            commands,
            totalSubcommands,
        } = collectCommandPayloads(client);

        logger.info(`Top-level commands: ${commands.length}`);
        logger.info(`Total subcommands: ${totalSubcommands}`);

        await registerGlobalCommands(
            client,
            clientId,
            commands
        );

        return true;
    } catch (error) {
        logger.error('SLASH COMMAND REGISTRATION FAILED!');
        logger.error(error.stack || error.message);

        throw error;
    }
}

// ========================================
// RELOAD INDIVIDUAL COMMAND
// ========================================

export async function reloadCommand(client, commandName) {
    const command = client.commands.get(commandName);

    if (!command) {
        return {
            success: false,
            message: `Command "${commandName}" not found.`,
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

        const newCommand = imported.default || imported;

        if (
            !newCommand.data ||
            typeof newCommand.execute !== 'function'
        ) {
            throw new Error('Reloaded command is invalid.');
        }

        newCommand.filePath = command.filePath;
        newCommand.category = command.category;

        client.commands.set(commandName, newCommand);

        logger.info(`Reloaded command: ${commandName}`);

        return {
            success: true,
            message: `Successfully reloaded /${commandName}.`,
        };
    } catch (error) {
        logger.error(
            `FAILED TO RELOAD ${commandName}: ${error.stack || error.message}`
        );

        return {
            success: false,
            message: error.message,
        };
    }
}
