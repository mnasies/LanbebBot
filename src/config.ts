// Application configuration from environment variables.
import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  botToken: string;
  dbPath: string;
  timezone: string;
  miniAppUrl?: string;
}

export function loadConfig(): AppConfig {
  const botToken = process.env['BOT_TOKEN']?.trim();
  if (!botToken) {
    throw new Error('BOT_TOKEN environment variable is missing or empty. Please set it in .env');
  }

  const dbPath = process.env['DB_PATH']?.trim() || 'lanbeb.db';
  const timezone = process.env['TIMEZONE']?.trim() || 'Africa/Addis_Ababa';

  return {
    botToken,
    dbPath,
    timezone,
    miniAppUrl: process.env['MINI_APP_URL']?.trim(),
  };
}

export const config = loadConfig;
