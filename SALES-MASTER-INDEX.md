# OOH OS — Sales Module Master Index
# Version: 1.0 | Audit baseline: 2026-04-04 @ 943cac6b4
# NanoClaw: load this file + ONE sprint file per session. No other files unless task says so.
# Cursor: loaded via .kai/pending-ui-task.md dispatch. Read CLAUDE.md §16 for full schema.
# Claude Code: auto-loads CLAUDE.md. Load this additionally for sprint context.

---

## LOADING PROTOCOL

```
Every session:
  1. CLAUDE.md                              ← auto-loaded (architecture, schema, agents)
  2. nanoclaw/SALES-MASTER-INDEX.md         ← this file (sprint state, platform state)
  3. nanoclaw/sales/sprints/SP-{n}.md       ← current sprint only. ONE sprint per session.
  4. nanoclaw/sales/ref/{file}.md           ← only when task explicitly references it

Never load more than one sprint file.
Never load all ref files — only the one a task needs.
Ref files link to CLAUDE.md sections. They never restate schema or architecture.
```

---

## PLATFORM STATE
# Full schema and architecture: CLAUDE.md §6, §7, §16
# Module statuses: CLAUDE.md §3

```
Composite score:  9.0 / 10  (Phase 2 complete; 9.2+ when live SSP + multi-tenant ops maturity fully proven)
Transactional:    9.2   (SP-02 + P2 hook→service)    Pricing:        9.2   (SP-04 + P2 config UI)
Programmatic:     7.2   (SP-08 — inventory listing + bid handler + SSP push EF; live SSP tenant-configured)
AI & Auto:        8.8   (SP-05 + P2 tests)    Ops Tooling:    9.0   (SP-07 + P2 yield/settings)

Faces Displays (Tenant 0):  LIVE — ~1,000 screens, Malta
Tenant 1 (next):            NOT YET — gate: different market, validates multi-market arch
EventBus coverage:          20/20 documented Sales events (SP-08; `sales.programmatic.win` live)
pnpm typecheck:             PASSING
Phase 2 complete. Next: operator 2 onboarding in a different market (CLAUDE.md §20.2).
Finance module (P3-02b): InvoiceService + CommissionService migrated to ooh_finance. Sales retains transition views. See CLAUDE.md §21.
```

---

## ARCHITECTURAL DECISIONS THIS ROADMAP ADDS
# Core architecture: CLAUDE.md §1, §2, §4, §5

```
RM-01  ProposalStatus is a typed union (`PROPOSAL_STATUSES` in `src/sales/src/types/ProposalStatus.ts`)
       matching the DB CHECK (extended set incl. penciled, intent_signalled, …). Never assign status without
       `assertValidTransition()` / `ProposalService` setters. See SP-02 + CLAUDE.md §6.7 (SP-02 note).

RM-02  All portal data through SECURITY DEFINER RPCs only.
       Portal never queries ooh_sales tables directly. See CLAUDE.md §6 portal RPCs.

RM-03  Pricing derivation MUST be persisted. addLine() and createRevision() both
       write pricing_derivation JSONB to sales_proposal_line. Fixed in prior sprint.

RM-04  Agent approvals: ≤2 clicks. Auto-log to operational_memory. No extra steps.

RM-05  device_registry table (public schema) persists per-device hardware metadata.
       Dynascan provision() upserts here. Telemetry updates last_seen_at. See SP-06.

RM-06  Win/loss data captured on every markLost() call via sales_win_loss_event table.
       Feeds WinLossAgent → PricingRulesEngine feedback loop. See SP-07.
```

---

## KNOWN RUNTIME CRASHES — DO NOT INTRODUCE MORE
# Full gap list: nanoclaw/sales/ref/AUDIT-STATE.md

```
FIXED (prior sprints):
  ✓ DeliveryService: getPacingStatus/getDailyDelivery/getFrameDelivery
  ✓ useCommissionSettings: migration added
  ✓ usePostingCalendar: sales_period → sales_posting_period
  ✓ POWorkflowPanel: save calls recordPurchaseOrder()
  ✓ 5 config components: real Supabase mutations wired
  ✓ Portal URL: VITE_CLIENT_PORTAL_URL (not VITE_COUNCIL_PORTAL_URL)
  ✓ PricingService Step 6: price = cpmPrice assignment present
  ✓ PricingService Step 3: premium_multiplier from DB, fallback 1.0
  ✓ 8 junction table tenant isolation bypasses: fixed
  ✓ Gate 3 Everboarding: get_everboarding_gate_for_account RPC

Remaining open → see sprint files:
  ✓ sales.delivery.updated (SP-05)
  ✓ sales.programmatic.win (SP-08)
  ✓ Portal Campaigns: inventory + creative submit + proposal PricingTrace (SP-03)
  ✓ device_registry + Dynascan provision upsert + telemetry last_seen (SP-06)
  ✓ assets-bulk-import emits assets.screen.registered (SP-06)
  ✓ ProposalStatus + VALID_TRANSITIONS (SP-02)
```

---

## SPRINT STATUS

```
SP-01  integrity        [x] COMPLETE   ~2 days
SP-02  transactional    [x] COMPLETE   ~3 days
SP-03  client-portal    [x] COMPLETE   ~3 days
SP-04  pricing          [x] COMPLETE   ~2 days
SP-05  eventbus         [x] COMPLETE   ~2 days
SP-06  dynascan         [x] COMPLETE   ~2 days
SP-07  intelligence     [x] COMPLETE   ~5 days
SP-08  programmatic     [x] COMPLETE   ~5 days
SP-09  agents           [x] COMPLETE   ~3 days
SP-10  saas-ready       [x] COMPLETE   ~4 days
```

---

## PHASE 2 (Sales hardening) — P2-01…P2-07

See `nanoclaw/sales/SALES-PHASE2-AUTONOMOUS.md`.

```
P2-01  Silent data loss fixes          [x] COMPLETE   (booking amendments, rate card versioning, tenant_business_rules config,
                                                      SalesErrorBoundary, query invalidation incl. creatives bulk + review panel)
P2-02  Hook → service routing (tier 1) [x] COMPLETE
P2-03  Hook → service routing (tier 2) [x] COMPLETE
P2-04  Error boundaries + UI polish    [x] COMPLETE
P2-05  Config UI completeness          [x] COMPLETE
P2-06  Test coverage                   [x] COMPLETE   (6 service test files; Creative, Account, MakeGood, Programmatic, ESignatures, Attribution)
P2-07  CLAUDE.md v7.0 + final audit   [x] COMPLETE
```

---

## SCORE TARGETS

```
After SP-02:  Transactional  7.1 → 8.2
After SP-04:  Pricing        7.8 → 8.8
After SP-05:  AI & Auto      6.8 → 7.8
After SP-06:  Ops Tooling    7.0 → 8.2   (Dynascan demo-ready)
After SP-07:  Ops Tooling    8.2 → 8.8   (daily workflow built)
After SP-08:  Programmatic   5.2 → 7.2   (SSP live)
After SP-10:  Composite      → 9.0+  (only if Programmatic reaches 7.2 with live SSP; else ~7.8 with SSP deferred)
```

---

## COMMIT FORMAT
# Follows existing repo convention observed in git log

```
{type}({scope}): {description} [SP-{nn}]
Types:  fix | feat | refactor | migration | test | docs
Scopes: sales | portal | pricing | cmms | dynascan | agents | eventbus

Examples:
  fix(sales): wire invoice auto-generation on booking.confirmed [SP-01]
  feat(portal): delivery report view replacing coming-soon [SP-03]
  migration(sales): device_registry table with RLS [SP-06]
```

---

## UPDATE PROTOCOL

```
After each sprint gate passes:
  1. Mark SP-{n} → [x] COMPLETE in this file
  2. Update platform state scores
  3. Update CLAUDE.md — the section(s) that sprint touched (§3 module status, §7.3 agents, §16.14 EventBus)
  4. Next session: load this file + next sprint file
```

---
# END MASTER INDEX
# SP-02–SP-10: all COMPLETE. Next backlog TBD (Layer 2 / Tenant 2 / Marketplace per CLAUDE.md §20).
