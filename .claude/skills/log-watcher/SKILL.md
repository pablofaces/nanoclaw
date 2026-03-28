---
name: log-watcher
description: Watch a log file and send Telegram/WhatsApp alerts when error lines appear
---

# Log Watcher Skill

Watches a log file in the NanoClaw host process and sends Telegram or WhatsApp alerts when lines matching error patterns appear. Runs as a lightweight tail-watcher with buffering and cooldown to prevent alert spam.

## How it works

- Tails the log file using `fs.watchFile()` — polls every second for new bytes
- Reads only new content (tracks byte offset), so restarts don't re-alert on old logs
- Detects file rotation/truncation and resets the cursor automatically
- Buffers matching lines for `LOG_WATCHER_BUFFER_MS` (default 3s) before sending
- Enforces a `LOG_WATCHER_COOLDOWN_MS` (default 30s) cooldown between messages

## Configuration

Add these to your `.env` file (alongside `ASSISTANT_NAME`, etc.):

```env
# Required — both must be set to enable the watcher
LOG_WATCHER_PATH=/absolute/path/to/your/app.log
LOG_WATCHER_CHAT_JID=tg:-1234567890

# Optional — tuning
LOG_WATCHER_PATTERNS=error,Error,ERROR,fatal,Fatal,FATAL,exception
LOG_WATCHER_COOLDOWN_MS=30000
LOG_WATCHER_BUFFER_MS=3000
LOG_WATCHER_MAX_LINES=10
```

### `LOG_WATCHER_PATH`
Absolute path to the log file to watch. The file does not need to exist at startup — the watcher seeds the offset when the file first appears.

### `LOG_WATCHER_CHAT_JID`
The JID of the Telegram group or WhatsApp chat to send alerts to. Use the same format as your registered groups (e.g. `tg:-1234567890` for Telegram).

To find your group's JID, check `store/messages.db`:
```bash
sqlite3 nanoclaw/store/messages.db "SELECT DISTINCT chat_jid FROM messages LIMIT 20"
```

### `LOG_WATCHER_PATTERNS`
Comma-separated list of regex patterns. A line is flagged if it matches **any** pattern. Default covers common error keywords across Node.js, Python, and Ruby logs.

### `LOG_WATCHER_COOLDOWN_MS`
Minimum milliseconds between alert messages. Prevents flooding the chat during error storms. Default: `30000` (30 seconds).

### `LOG_WATCHER_BUFFER_MS`
How long to accumulate matching lines before sending a single alert. Batches bursts of errors into one message. Default: `3000` (3 seconds).

### `LOG_WATCHER_MAX_LINES`
Maximum number of matching lines to include in a single alert. Overflow is indicated with `(+N more)`. Default: `10`.

## Alert format

```
⚠️ *app.log*
```
[ERROR] 2026-03-27T14:00:00Z Something went wrong
[FATAL] 2026-03-27T14:00:01Z Process crashed
```
(+3 more)
```

## Watching NanoClaw's own logs (macOS launchd)

To watch NanoClaw's own stdout/stderr log:

```env
LOG_WATCHER_PATH=/tmp/nanoclaw.log
LOG_WATCHER_CHAT_JID=tg:-YOUR_GROUP_JID
```

Make sure your `com.nanoclaw.plist` has `StandardOutPath` and `StandardErrorPath` pointing to `/tmp/nanoclaw.log`.

## Watching a Supabase / Docker application log

```env
LOG_WATCHER_PATH=/Users/you/projects/myapp/logs/server.log
LOG_WATCHER_CHAT_JID=tg:-YOUR_OPS_GROUP_JID
LOG_WATCHER_PATTERNS=ERROR,FATAL,Unhandled,uncaughtException
LOG_WATCHER_COOLDOWN_MS=60000
```

## Restart after configuration change

After editing `.env`:

```bash
launchctl kickstart -k gui/$(id -u)/com.nanoclaw
```
