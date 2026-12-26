
import { fileURLToPath } from "url";
import path from "path";

import botConfig, { validateConfig } from "./bot.js";
import { shopConfig as shop } from "./shop/index.js";
import { pgConfig } from "./database/postgres.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ========================================
// DISCORD APPLICATION CONFIGURATION
// ========================================

const CLIENT_ID = "1586440835443069009";

const BOT_TOKEN =
  process.env.DISCORD_TOKEN ||
  process.env.TOKEN;

const appConfig = {
  // ========================================
  // FILE PATHS
  // ========================================

  paths: {
    root: path.join(__dirname, "../.."),
    commands: path.join(__dirname, "../commands"),
    events: path.join(__dirname, "../events"),
    config: __dirname,
    utils: path.join(__dirname, "../utils"),
    services: path.join(__dirname, "../services"),
    handlers: path.join(__dirname, "../handlers"),
    interactions: path.join(__dirname, "../interactions"),
  },

  // ========================================
  // BOT CONFIGURATION
  // ========================================

  bot: {
    ...botConfig,

    token: BOT_TOKEN,
    clientId: CLIENT_ID,

    // Optional Discord server ID
    guildId: process.env.GUILD_ID,

    shop: {
      ...botConfig.shop,
      ...shop,
    },
  },

  // ========================================
  // DATABASE
  // ========================================

  postgresql: {
    ...pgConfig,
  },

  // ========================================
  // LOGGING
  // ========================================

  logging: {
    level: process.env.LOG_LEVEL || "info",

    file: {
      enabled: process.env.LOG_TO_FILE === "true",
      path: path.join(__dirname, "../../logs"),
      maxSize: "20m",
      maxFiles: "14d",
      zippedArchive: true,
    },

    console: {
      enabled: true,
      colorize: true,
      timestamp: true,
    },

    sentry: {
      enabled: Boolean(process.env.SENTRY_DSN),
      dsn: process.env.SENTRY_DSN,
      environment: process.env.NODE_ENV || "development",
    },
  },

  // ========================================
  // API CONFIGURATION
  // ========================================

  api: {
    port: process.env.PORT || 3000,

    cors: {
      origin: process.env.CORS_ORIGIN?.split(",") || "*",
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    },

    rateLimit: {
      windowMs: 15 * 60 * 1000,
      max: 100,
    },
  },

  // ========================================
  // SHOP
  // ========================================

  shop,

  // ========================================
  // FEATURES
  // ========================================

  features: {
    ...botConfig.features,
    music: botConfig.features?.music ?? true,
  },

  // ========================================
  // ENVIRONMENT
  // ========================================

  env: process.env.NODE_ENV || "development",

  isProduction: process.env.NODE_ENV === "production",

  isDevelopment: process.env.NODE_ENV !== "production",
};

// ========================================
// CONFIGURATION VALIDATION
// ========================================

if (!BOT_TOKEN) {
  throw new Error(
    "Missing Discord bot token. Set DISCORD_TOKEN in Railway Variables."
  );
}

if (!CLIENT_ID || !/^\d{17,20}$/.test(CLIENT_ID)) {
  throw new Error("Invalid Discord Application ID.");
}

if (typeof validateConfig === "function") {
  validateConfig();
}

Object.freeze(appConfig);

export default appConfig;
