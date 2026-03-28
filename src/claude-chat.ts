/**
 * Claude Chat — lightweight planning/brainstorming mode.
 * Calls Claude API directly (no container) for fast back-and-forth conversation.
 * Triggered by @Kai think / @Kai ? / @Kai plan etc.
 */
import fs from 'fs';
import path from 'path';

import Anthropic from '@anthropic-ai/sdk';

import { ASSISTANT_NAME, GROUPS_DIR } from './config.js';
import { getMessagesSince } from './db.js';
import { logger } from './logger.js';
import { NewMessage } from './types.js';

const MODEL = 'claude-sonnet-4-6';
const MAX_HISTORY_MESSAGES = 30;
// Max tokens for the response — enough for detailed plans but not runaway
const MAX_TOKENS = 4096;

// Strip the chat-mode prefix from the user's message so only the actual
// question is sent to Claude (not "@Kai think …" literally)
const CHAT_PREFIX_RE = /^@\S+\s+(think|plan|why|how|\?)\s*/i;

function stripChatPrefix(text: string): string {
  return text.replace(CHAT_PREFIX_RE, '').trim();
}

/**
 * Load the group's CLAUDE.md as the system prompt, falling back to global,
 * then to a minimal default.
 */
function loadSystemPrompt(groupFolder: string): string {
  const candidates = [
    path.join(GROUPS_DIR, groupFolder, 'CLAUDE.md'),
    path.join(GROUPS_DIR, 'global', 'CLAUDE.md'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, 'utf-8');
    }
  }
  return `You are ${ASSISTANT_NAME}, an AI assistant. Answer helpfully and concisely.`;
}

/**
 * Build a conversation history from recent DB messages.
 * Converts the stored messages into Anthropic message format.
 */
function buildHistory(
  recentMessages: NewMessage[],
  botName: string,
): Anthropic.MessageParam[] {
  const history: Anthropic.MessageParam[] = [];

  for (const msg of recentMessages) {
    // Bot's own messages are "assistant" role; everything else is "user"
    const role: 'user' | 'assistant' = msg.is_from_me ? 'assistant' : 'user';
    const text = msg.content.trim();
    if (!text) continue;

    // Merge consecutive same-role messages (Anthropic requires alternating)
    const last = history[history.length - 1];
    if (last && last.role === role) {
      // Append to existing block
      const lastContent = last.content;
      if (typeof lastContent === 'string') {
        last.content = lastContent + '\n' + text;
      } else if (Array.isArray(lastContent)) {
        lastContent.push({ type: 'text', text });
      }
    } else {
      history.push({ role, content: text });
    }
  }

  // Anthropic requires the last message in history to be "user".
  // If it ends on "assistant", drop it — the current message will be user.
  while (
    history.length > 0 &&
    history[history.length - 1].role === 'assistant'
  ) {
    history.pop();
  }

  return history;
}

export interface ChatOptions {
  chatJid: string;
  groupFolder: string;
  /** The raw trigger message text (including @Kai prefix) */
  rawMessage: string;
  /** Recent messages for conversation context */
  recentMessages: NewMessage[];
  /** Called with each streamed text chunk */
  onChunk?: (text: string) => void;
}

export interface ChatResult {
  text: string;
}

/**
 * Run a chat-mode response via Claude API directly.
 * Returns the full response text; also streams chunks via onChunk.
 */
export async function runClaudeChat(opts: ChatOptions): Promise<ChatResult> {
  const { groupFolder, rawMessage, recentMessages, onChunk } = opts;

  const client = new Anthropic();
  const systemPrompt = loadSystemPrompt(groupFolder);

  // Build history from recent messages, excluding the current one
  const historyMessages = recentMessages
    .slice(0, -1)
    .slice(-MAX_HISTORY_MESSAGES);
  const history = buildHistory(historyMessages, ASSISTANT_NAME);

  // The actual question — strip the @Kai think/plan/? prefix
  const userQuestion = stripChatPrefix(rawMessage);

  // Append current user message
  const messages: Anthropic.MessageParam[] = [
    ...history,
    { role: 'user', content: userQuestion || rawMessage },
  ];

  logger.info(
    {
      groupFolder,
      historyLength: history.length,
      questionLength: userQuestion.length,
    },
    'Claude chat request',
  );

  let fullText = '';

  try {
    const stream = await client.messages.stream({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: systemPrompt,
      messages,
    });

    for await (const chunk of stream) {
      if (
        chunk.type === 'content_block_delta' &&
        chunk.delta.type === 'text_delta'
      ) {
        const text = chunk.delta.text;
        fullText += text;
        onChunk?.(text);
      }
    }

    logger.info(
      { groupFolder, responseLength: fullText.length },
      'Claude chat response complete',
    );

    return { text: fullText };
  } catch (err) {
    logger.error({ groupFolder, err }, 'Claude chat API error');
    throw err;
  }
}

/**
 * Returns true if the message should be handled in chat mode rather than
 * spawning a container.
 */
export function isChatModeMessage(
  text: string,
  triggerPattern: RegExp,
): boolean {
  if (!triggerPattern.test(text.trim())) return false;
  // After the trigger word, check for a chat-mode prefix
  return CHAT_PREFIX_RE.test(text.trim());
}
