---
name: autonomy-setup
description: Bootstrap Kai's default recurring tasks — CI watchdog, morning briefing, and migration sentinel. Run when first setting up Kai or after a clean reset. Idempotent — checks for existing tasks before creating.
---

# /autonomy-setup — Bootstrap Default Recurring Tasks

Set up the three default autonomous monitors for OOH OS. This is idempotent — always check what's already scheduled before creating anything.

## Step 1: Check existing tasks

Call `mcp__nanoclaw__list_tasks` and note which of these task types already exist:
- A CI watchdog (runs every 15 min, checks `gh run list`)
- A morning briefing (runs at 8:30am Mon-Fri)
- A migration sentinel (runs at 9am daily, checks for unapplied migrations)

Skip creating any task that already exists. Only create the ones that are missing.

## Step 2: Create missing tasks

For each missing task, call `mcp__nanoclaw__schedule_task` with the parameters below.

---

### CI Watchdog

```
prompt: "You are a CI watchdog for OOH OS. Run: gh run list --limit 5 --json status,createdAt,name,headBranch in /workspace/project. If any run has status 'failure' or 'cancelled' and was created within the last 30 minutes, call mcp__nanoclaw__send_message with: '❌ CI failure: [run name] on [branch]. Check gh run view.' Otherwise do nothing and send no message. Wrap all reasoning in <internal> tags."
schedule_type: "cron"
schedule_value: "*/15 7-22 * * *"
context_mode: "isolated"
```

---

### Morning Briefing

```
prompt: "Morning briefing for OOH OS. Run in /workspace/project: (1) git log --oneline -5, (2) gh pr list --limit 5, (3) gh run list --limit 3 --json status,name,conclusion. Then call mcp__nanoclaw__send_message with a concise *Morning Briefing* using Telegram format (*bold* only, no ## headers, max 4 bullets). Always send — even if everything is quiet, a 'all quiet' message is useful. Include: recent commits, open PRs, CI status."
schedule_type: "cron"
schedule_value: "30 8 * * 1-5"
context_mode: "isolated"
```

---

### Migration Sentinel

```
prompt: "Check for unapplied migrations in OOH OS. In /workspace/project: (1) list files in supabase/migrations/ sorted by name, (2) use the postgres MCP to run: SELECT version FROM supabase_migrations ORDER BY inserted_at DESC LIMIT 5. Compare the newest migration file timestamp prefix against the last applied version. If any .sql migration file is newer than the last applied row, call mcp__nanoclaw__send_message: '⚠️ Unapplied migration detected: [filename]. Run supabase db push from your machine.' Otherwise stay completely silent. Wrap all reasoning in <internal> tags."
schedule_type: "cron"
schedule_value: "0 9 * * *"
context_mode: "isolated"
```

---

## Step 3: Confirm what was done

After creating the tasks, call `mcp__nanoclaw__list_tasks` again and send a summary message via `mcp__nanoclaw__send_message`:

```
✅ *Autonomy setup complete*

Active monitors:
• CI Watchdog — every 15 min (7am–10pm)
• Morning Briefing — 8:30am Mon–Fri
• Migration Sentinel — 9am daily

[Note any that were already running / skipped]
```

## Notes

- All three tasks use `context_mode: "isolated"` — they run in a fresh session with no conversation history. All necessary context is in the prompt itself.
- The CI watchdog and migration sentinel are silent by default — they only send a message when something requires attention.
- The morning briefing always sends, even if everything is quiet.
- Tasks persist across container restarts — they are stored by NanoClaw on the host.
