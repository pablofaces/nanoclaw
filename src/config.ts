import os from 'os';
import path from 'path';

import { readEnvFile } from './env.js';

// Read config values from .env (falls back to process.env).
const envConfig = readEnvFile([
  'ASSISTANT_NAME',
  'ASSISTANT_HAS_OWN_NUMBER',
  'ONECLI_URL',
  'LOG_WATCHER_PATH',
  'LOG_WATCHER_CHAT_JID',
  'LOG_WATCHER_PATTERNS',
  'LOG_WATCHER_COOLDOWN_MS',
  'LOG_WATCHER_BUFFER_MS',
  'LOG_WATCHER_MAX_LINES',
]);

export const ASSISTANT_NAME =
  process.env.ASSISTANT_NAME || envConfig.ASSISTANT_NAME || 'Andy';
export const ASSISTANT_HAS_OWN_NUMBER =
  (process.env.ASSISTANT_HAS_OWN_NUMBER ||
    envConfig.ASSISTANT_HAS_OWN_NUMBER) === 'true';
export const POLL_INTERVAL = 2000;
export const SCHEDULER_POLL_INTERVAL = 15000;
export const MAX_SESSION_MESSAGES = 100;

// Absolute paths needed for container mounts
const PROJECT_ROOT = process.cwd();
const HOME_DIR = process.env.HOME || os.homedir();

// Mount security: allowlist stored OUTSIDE project root, never mounted into containers
export const MOUNT_ALLOWLIST_PATH = path.join(
  HOME_DIR,
  '.config',
  'nanoclaw',
  'mount-allowlist.json',
);
export const SENDER_ALLOWLIST_PATH = path.join(
  HOME_DIR,
  '.config',
  'nanoclaw',
  'sender-allowlist.json',
);
export const STORE_DIR = path.resolve(PROJECT_ROOT, 'store');
export const GROUPS_DIR = path.resolve(PROJECT_ROOT, 'groups');
export const DATA_DIR = path.resolve(PROJECT_ROOT, 'data');

export const CONTAINER_IMAGE =
  process.env.CONTAINER_IMAGE || 'nanoclaw-agent:latest';
export const CONTAINER_TIMEOUT = parseInt(
  process.env.CONTAINER_TIMEOUT || '1800000',
  10,
);
export const CONTAINER_MAX_OUTPUT_SIZE = parseInt(
  process.env.CONTAINER_MAX_OUTPUT_SIZE || '10485760',
  10,
); // 10MB default
export const ONECLI_URL =
  process.env.ONECLI_URL || envConfig.ONECLI_URL || 'http://localhost:10254';
export const IPC_POLL_INTERVAL = 1000;
export const IDLE_TIMEOUT = parseInt(process.env.IDLE_TIMEOUT || '1800000', 10); // 30min default — how long to keep container alive after last result
export const MAX_CONCURRENT_CONTAINERS = Math.max(
  1,
  parseInt(process.env.MAX_CONCURRENT_CONTAINERS || '5', 10) || 5,
);

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const TRIGGER_PATTERN = new RegExp(
  `^@${escapeRegex(ASSISTANT_NAME)}\\b`,
  'i',
);

// Chat-mode prefixes — messages matching @Kai <prefix> go to Claude API directly
// instead of spinning up a container. Fast back-and-forth reasoning.
// Pattern: @Kai think|plan|why|how|?  (case-insensitive, space after prefix)
export const CHAT_TRIGGER_PATTERN = new RegExp(
  `^@${escapeRegex(ASSISTANT_NAME)}\\s+(think|plan|why|how|\\?)\\b`,
  'i',
);

// Timezone for scheduled tasks (cron expressions, etc.)
// Uses system timezone by default
export const TIMEZONE =
  process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;

// Log watcher — optional feature, disabled when LOG_WATCHER_PATH is not set
// LOG_WATCHER_PATH:        Absolute path to log file to tail (e.g. /var/log/app.log)
// LOG_WATCHER_CHAT_JID:    Telegram/WhatsApp JID to send alerts to (e.g. tg:-123456789)
// LOG_WATCHER_PATTERNS:    Comma-separated regex patterns that trigger an alert (default: error|Error|ERROR|exception|Exception|EXCEPTION|fatal|Fatal|FATAL)
// LOG_WATCHER_COOLDOWN_MS: Min ms between alert messages (default 30000 = 30s)
// LOG_WATCHER_BUFFER_MS:   Time to accumulate matching lines before sending (default 3000 = 3s)
// LOG_WATCHER_MAX_LINES:   Max matching lines to include per alert (default 10)
export const LOG_WATCHER_PATH =
  process.env.LOG_WATCHER_PATH || envConfig.LOG_WATCHER_PATH || '';
export const LOG_WATCHER_CHAT_JID =
  process.env.LOG_WATCHER_CHAT_JID || envConfig.LOG_WATCHER_CHAT_JID || '';
export const LOG_WATCHER_PATTERNS = (
  process.env.LOG_WATCHER_PATTERNS ||
  envConfig.LOG_WATCHER_PATTERNS ||
  'error|Error|ERROR|exception|Exception|EXCEPTION|fatal|Fatal|FATAL'
)
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);
export const LOG_WATCHER_COOLDOWN_MS = parseInt(
  process.env.LOG_WATCHER_COOLDOWN_MS ||
    envConfig.LOG_WATCHER_COOLDOWN_MS ||
    '30000',
  10,
);
export const LOG_WATCHER_BUFFER_MS = parseInt(
  process.env.LOG_WATCHER_BUFFER_MS ||
    envConfig.LOG_WATCHER_BUFFER_MS ||
    '3000',
  10,
);
export const LOG_WATCHER_MAX_LINES = parseInt(
  process.env.LOG_WATCHER_MAX_LINES || envConfig.LOG_WATCHER_MAX_LINES || '10',
  10,
);
