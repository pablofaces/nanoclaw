#!/usr/bin/env node
/**
 * apply-model-tiers.mjs — assign model + effort to known scheduled tasks.
 *
 * Run once after upgrading nanoclaw to a build that includes the
 * `scheduled_tasks.model` + `scheduled_tasks.effort` columns. Idempotent:
 * re-running produces the same final state.
 *
 * Tier mapping (3-tier strategy, 2026-04-25):
 *   - CI watchdog            → claude-haiku-4-5 / low
 *   - Migration check        → claude-haiku-4-5 / low
 *   - Morning briefing       → claude-sonnet-4-6 / medium
 *
 * Tasks are matched by prompt-prefix (the human label of each task is
 * not stored separately). New tasks created later inherit no override
 * unless the operator sets it explicitly.
 *
 * Usage:
 *   node scripts/apply-model-tiers.mjs              # dry-run (default)
 *   node scripts/apply-model-tiers.mjs --apply      # actually write
 */

import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB_PATH = path.join(ROOT, 'store', 'messages.db');

const apply = process.argv.includes('--apply');

// Mapping: each entry's `match` is a prefix string we look for at the
// start of the prompt. First-match wins.
const TIER_MAPPING = [
  {
    label: 'CI watchdog',
    match: 'You are a CI watchdog for OOH OS',
    model: 'claude-haiku-4-5',
    effort: 'low',
  },
  {
    label: 'Migration check',
    match: 'Check for unapplied migrations in OOH OS',
    model: 'claude-haiku-4-5',
    effort: 'low',
  },
  {
    label: 'Morning briefing',
    match: 'Morning briefing for OOH OS',
    model: 'claude-sonnet-4-6',
    effort: 'medium',
  },
];

const db = new Database(DB_PATH);

// Safety: the columns are added by db.ts on nanoclaw startup, but if this
// script is run before nanoclaw has been restarted on the new build,
// run the ALTERs ourselves. Idempotent — try/catch swallows "already exists".
try {
  db.exec('ALTER TABLE scheduled_tasks ADD COLUMN model TEXT');
  console.log('(added column scheduled_tasks.model)');
} catch (_) { /* exists */ }
try {
  db.exec('ALTER TABLE scheduled_tasks ADD COLUMN effort TEXT');
  console.log('(added column scheduled_tasks.effort)');
} catch (_) { /* exists */ }

const tasks = db
  .prepare("SELECT id, prompt, model, effort FROM scheduled_tasks WHERE status = 'active'")
  .all();

const update = db.prepare(
  'UPDATE scheduled_tasks SET model = ?, effort = ? WHERE id = ?',
);

const planned = [];
for (const t of tasks) {
  const tier = TIER_MAPPING.find((m) => t.prompt.startsWith(m.match));
  if (!tier) {
    planned.push({
      id: t.id,
      label: '(unmatched — leaving as SDK default)',
      currentModel: t.model,
      currentEffort: t.effort,
      newModel: t.model,
      newEffort: t.effort,
      change: false,
    });
    continue;
  }
  const change = t.model !== tier.model || t.effort !== tier.effort;
  planned.push({
    id: t.id,
    label: tier.label,
    currentModel: t.model,
    currentEffort: t.effort,
    newModel: tier.model,
    newEffort: tier.effort,
    change,
  });
  if (apply && change) {
    update.run(tier.model, tier.effort, t.id);
  }
}

console.log(`\n=== Scheduled task tier audit (${apply ? 'APPLY' : 'DRY-RUN'}) ===\n`);
for (const p of planned) {
  const arrow = p.change ? '→' : '=';
  const cur = `${p.currentModel ?? '(default)'} / ${p.currentEffort ?? '(default)'}`;
  const next = `${p.newModel ?? '(default)'} / ${p.newEffort ?? '(default)'}`;
  console.log(`  [${p.label}]  ${p.id}`);
  console.log(`    ${cur}  ${arrow}  ${next}`);
}
console.log('');
if (!apply) {
  console.log('Re-run with --apply to write the changes.');
}
db.close();
