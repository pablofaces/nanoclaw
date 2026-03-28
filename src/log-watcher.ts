/**
 * NanoClaw Log Watcher
 *
 * Tails a log file and sends Telegram/WhatsApp alerts when lines matching
 * configured error patterns appear. Runs in the host process (no container).
 *
 * Features:
 *  - Uses fs.watchFile() to detect file growth (works across log rotation)
 *  - Buffers matching lines for LOG_WATCHER_BUFFER_MS before sending
 *  - Enforces a cooldown between alerts to avoid spam
 *  - Gracefully handles missing files (waits for them to appear)
 */

import fs from 'fs';
import readline from 'readline';
import pino from 'pino';

import {
  LOG_WATCHER_BUFFER_MS,
  LOG_WATCHER_COOLDOWN_MS,
  LOG_WATCHER_MAX_LINES,
} from './config.js';

const logger = pino({ name: 'log-watcher' });

export interface LogWatcherConfig {
  filePath: string;
  chatJid: string;
  patterns: string[];
  cooldownMs?: number;
  bufferMs?: number;
  maxLines?: number;
}

export function startLogWatcher(
  config: LogWatcherConfig,
  sendMessage: (jid: string, text: string) => Promise<void>,
): () => void {
  const {
    filePath,
    chatJid,
    patterns,
    cooldownMs = LOG_WATCHER_COOLDOWN_MS,
    bufferMs = LOG_WATCHER_BUFFER_MS,
    maxLines = LOG_WATCHER_MAX_LINES,
  } = config;

  if (!filePath || !chatJid || patterns.length === 0) {
    logger.warn(
      { filePath, chatJid, patterns },
      'Log watcher misconfigured — skipping',
    );
    return () => {};
  }

  const matchers = patterns
    .map((p) => {
      try {
        return new RegExp(p);
      } catch {
        logger.warn({ pattern: p }, 'Invalid log watcher pattern — skipping');
        return null;
      }
    })
    .filter((r): r is RegExp => r !== null);

  if (matchers.length === 0) {
    logger.warn('No valid log watcher patterns — skipping');
    return () => {};
  }

  let fileSize = 0;
  let lastAlertAt = 0;
  let buffer: string[] = [];
  let bufferTimer: ReturnType<typeof setTimeout> | null = null;

  function flushBuffer(): void {
    if (buffer.length === 0) return;

    const now = Date.now();
    const sinceLastAlert = now - lastAlertAt;

    if (sinceLastAlert < cooldownMs) {
      // Still in cooldown — discard and reset
      logger.debug(
        { cooldownRemaining: cooldownMs - sinceLastAlert },
        'Log watcher alert suppressed (cooldown)',
      );
      buffer = [];
      return;
    }

    const lines = buffer.slice(0, maxLines);
    const overflow =
      buffer.length > maxLines ? ` (+${buffer.length - maxLines} more)` : '';
    buffer = [];
    lastAlertAt = now;

    const label = filePath.split('/').pop() ?? filePath;
    const text = `⚠️ *${label}*\n\`\`\`\n${lines.join('\n')}\n\`\`\`${overflow}`;

    sendMessage(chatJid, text).catch((err) =>
      logger.error({ err, chatJid }, 'Log watcher failed to send alert'),
    );
  }

  function scheduleFlush(): void {
    if (bufferTimer !== null) return; // already scheduled
    bufferTimer = setTimeout(() => {
      bufferTimer = null;
      flushBuffer();
    }, bufferMs);
  }

  function matchesAny(line: string): boolean {
    return matchers.some((r) => r.test(line));
  }

  function readNewLines(prevSize: number, currSize: number): void {
    if (currSize <= prevSize) return; // file truncated or unchanged

    const stream = fs.createReadStream(filePath, {
      start: prevSize,
      end: currSize - 1,
      encoding: 'utf8',
    });

    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

    rl.on('line', (line) => {
      if (matchesAny(line)) {
        buffer.push(line.trimEnd());
        scheduleFlush();
      }
    });

    rl.on('error', (err) =>
      logger.error({ err, filePath }, 'Log watcher readline error'),
    );
  }

  function initFileSize(): void {
    try {
      const stat = fs.statSync(filePath);
      fileSize = stat.size;
    } catch {
      fileSize = 0;
    }
  }

  function onFileChange(curr: fs.Stats, prev: fs.Stats): void {
    if (curr.size === prev.size) return;

    if (curr.size < prev.size) {
      // File was rotated/truncated — reset cursor
      logger.info({ filePath }, 'Log file rotated, resetting cursor');
      fileSize = 0;
    }

    const newSize = curr.size;
    readNewLines(fileSize, newSize);
    fileSize = newSize;
  }

  // Seed the cursor so we don't alert on old content at startup
  initFileSize();

  logger.info(
    { filePath, chatJid, patterns, cooldownMs, bufferMs, maxLines },
    'Log watcher started',
  );

  fs.watchFile(filePath, { interval: 1000, persistent: false }, onFileChange);

  return () => {
    fs.unwatchFile(filePath, onFileChange);
    if (bufferTimer !== null) {
      clearTimeout(bufferTimer);
      bufferTimer = null;
    }
    logger.info({ filePath }, 'Log watcher stopped');
  };
}
