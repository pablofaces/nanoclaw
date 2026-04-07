# OOH OS — Technical Debt Register
# Version: 2.0 | Updated: 2026-04-07 | Source: Full module audit + Supabase audit + UI smoke test
# Load: only when planning sprints or investigating infrastructure issues.

---

## SEVERITY LEVELS

```
P0  Security / data integrity risk. Fix before next deploy.
P1  Architectural gap blocking future modules. Fix within current phase.
P2  Code quality / maintainability. Schedule into sprints.
P3  Nice-to-have cleanup. Backlog.
```

---

## P0 — SECURITY / DATA INTEGRITY

```
FIXED  TD-001  Hardcoded Supabase project ID + anon key in src/signatures/api/client.ts
       Fixed 2026-04-07: removed hardcoded fallbacks, now requires VITE_SUPABASE_URL env var.
       Also fixed: src/pages/SignDocumentPage.tsx, src/pages/ApiDocs.tsx (same pattern).
       OpenAPI YAML files (5) still contain project ID in server URL — acceptable for API spec docs.

FIXED  TD-002  .env with live API keys committed to git
       Fixed 2026-04-07: .env and .env.test removed from git tracking, added to .gitignore.
       .env.example exists with placeholder values. Supabase anon key is public by design.
       ACTION REQUIRED: Rotate VITE_COMMUNICATIONS_HUB_API_KEY and VITE_EXTERNAL_EMAIL_API_KEY
       (these were exposed in git history — rotation needed even though file is now untracked).

CLOSED TD-003  Edge Functions verify_jwt — audit complete, config is correct
       Audited 2026-04-07: config.toml lists 41 functions with verify_jwt=false.
       All are legitimately exempt: cron/scheduled (78), webhooks (13), service-role internal (110+),
       internal-secret (9 sales functions with X-Sales-Internal-Service-Secret).
       Remaining ~200+ functions NOT in config default to verify_jwt=true (Supabase default).
       No changes needed.

PARTIAL TD-004  Supabase types regenerated — 7 of 8 custom schemas now typed
       Fixed 2026-04-07: types.ts regenerated (58,121 lines) with schemas:
       public, ooh_sales, ooh_agents, ooh_analytics, ooh_cms, ooh_comms, ooh_dms.
       Missing: ooh_finance (schema not yet applied to remote DB — migrations pending push).
       314 (supabase as any) casts can now be incrementally removed module-by-module.
       Next: Push finance migrations to remote, then regenerate to include ooh_finance.
       Then: Incremental as-any removal (2-3 weeks, module-by-module).
```

---

## P1 — ARCHITECTURAL GAPS

```
OPEN   TD-010  EventBus: 40+ events emitted with zero subscribers
       Modules: Sales (sales.booking.created, sales.lead.created, sales.delivery.shortfall, etc.)
                CMS (cms.delivery.campaign_complete, cms.proof_of_play.report_ready, cms.static.posting_required, etc.)
                Assets (assets.frame.activated, assets.frame.decommissioned, etc.)
                DMS (dms.document.queued, dms.document.extracted, etc.)
                Compliance (compliance.frame.restricted, compliance.frame.restriction_lifted)
       Risk: Either dead code or missing integration wiring.
       Action: Classify each event as (a) future-proofing (document and keep), (b) dead code (remove), or (c) missing subscriber (wire).
       Effort: 2-3 days analysis + wiring.

OPEN   TD-011  EventBus: 5 subscribed events never emitted
       CMS subscribes to: sales.booking.creative_assigned, sales.booking.takeover_confirmed (never emitted by Sales).
       CMS subscribes to: cmms.asset.offline, cmms.asset.back_online (verify CMMS emits these).
       Action: Either add emitters in Sales/CMMS or remove dead subscribers.
       Effort: 1 day.

OPEN   TD-012  DMS uses separate dmsEventBus (src/cmms/src/lib/dms/eventBus.ts)
       DMS intelligence agents (CL1, AN1, L1, L2) use a lightweight in-process pub/sub separate from main AgentHub EventBus.
       Events: dms.document.extracted, dms.classification.mismatch, dms.approval.completed.
       Risk: Events invisible to main EventBus subscribers. Comms Hub and Analytics cannot react to DMS events.
       Action: Evaluate migrating DMS events to main EventBus or adding a bridge.
       Effort: 1-2 days.

FIXED  TD-013  Finance module: verified merged to main
       Confirmed 2026-04-07: src/finance/ exists in both parent and submodule repos.
       15 services, events handler, pages, hooks, adapters, ports all present.
       AccountingSyncService.ts fixed (getOohSalesSchema, await-in-map, ModuleId type).

OPEN   TD-014  CMS tests: 181 claimed, 0 found
       CLAUDE.md changelog claims "181 unit tests passing" across 6 CMS sprints.
       No test files found in src/cms/ or tests/unit/cms/.
       Action: Verify if tests were deleted, moved, or exist on a different branch. Re-create if lost.
       Effort: 1-3 days if re-creation needed.
```

---

## P2 — CODE QUALITY / MAINTAINABILITY

```
DONE   TD-020  Root-level services (src/services/) — was 76, now 18
       Phase 1 DONE: 15 zero-consumer dead services → src/services/_archived/.
       Phase 2 DONE: 25 everboarding services → src/lifecycle/services/.
       Phase 3 DONE: 14 services → finance (2), compliance (4), signatures (1), portal (1), lifecycle (2), integrations (4).
       Remaining 18: 12 genuinely shared/cross-cutting + index.ts + subdirs.
       communicationsHubService (38 consumers) stays at root until Comms Hub extraction.

OPEN   TD-021  2,547 "as any" type casts across codebase
       Concentrated in: Sales, CMS, Portal, CMMS.
       242 double-casts (as unknown as) indicating type definition gaps.
       Only 3 @ts-ignore directives (good — team avoids suppression).
       Action: Define strict types for EventBus payloads and cross-module boundaries first.
              Then incrementally replace `as any` module-by-module.
       Effort: 2-3 weeks incremental. Start with EventBus payload types (highest leverage).

OPEN   TD-022  12 of 19 modules have zero test files
       Modules with tests: Sales (2), CMMS (18), Assets (1), Audience (2), Comms Hub (1), DMS (4).
       Modules with zero tests: CMS, Portal, Ever-boarding, Partners, Site-Dev, Helpdesk,
              E-signatures, Compliance, Analytics, AgentHub, Design System, Auth.
       Action: Prioritise by business criticality:
              1. CMS (scheduling, rebalancing — complex business logic)
              2. Portal (client-facing — regression risk)
              3. Helpdesk (SLA enforcement)
              4. Sales (expand from 2 files — booking gates, pricing engine)
       Effort: 1-2 days per module for baseline coverage.

OPEN   TD-023  Compliance module: Audience proximity TODO
       src/compliance/services/FrameEligibilityService.ts has 2 TODOs:
       "Wire to actual audience.getComplianceProximity() when Audience module is available"
       Audience module IS available (SalesAudienceAdapter live). Wire the proximity check.
       Effort: 2-4 hours.

OPEN   TD-024  Sales DMS adapter: 3 unwired TODOs
       src/sales/src/adapters/SalesDMSAdapter.ts has 3 TODOs: "Wire to DMS module when scoped"
       DMS module IS active (19 services). Wire the adapter.
       Effort: 4-8 hours.

OPEN   TD-025  Comms Hub: 22 TODO comments for unwired UI components
       NotificationPreferences.tsx: "Wire to Supabase when notification preferences table is created"
       TeamCollaboration.tsx: "Wire to Supabase when teams/comments tables are created"
       EmailAnalytics.tsx: "Wire to Supabase when email analytics tables are created"
       And 19 more.
       Action: Create tables or remove placeholder UI.
       Effort: 3-5 days.
```

---

## P3 — CLEANUP / NICE-TO-HAVE

```
OPEN   TD-030  AgentHub: 25 TODO comments in template files
       SpecialistAgentTemplate.ts, ModuleAdapterTemplate.ts contain placeholder TODOs.
       These are template files for generating new agents — TODOs are intentional scaffolding.
       Action: No action unless templates are being used to generate agents.

OPEN   TD-031  OpenAPI YAML files contain hardcoded project ID
       5 openapi.yaml files (signatures, portal, helpdesk, cmms, agents) reference
       gwtzedkvcnnnlbeidzar.supabase.co as server URL.
       Risk: Low — these are API spec docs, not runtime code.
       Action: Replace with environment variable placeholder or parameterised URL if publishing specs.
       Effort: 30 min.

OPEN   TD-032  CMMS module size: 1,827 files, 306K lines
       Largest module by far. Contains DMS intelligence layer co-located at src/cmms/src/lib/dms/.
       DMS services (18) already migrated to src/dms/ but agents remain in CMMS.
       Action: Complete DMS extraction — move intelligence agents to src/dms/agents/.
       Effort: 1 day.

OPEN   TD-033  Cross-module imports in Portal
       Portal imports from: @/sales, @/cmms, @/compliance, @/helpdesk, @/agents.
       This is expected for a consumer module but creates tight coupling.
       Action: Consider typed API boundaries (ports/adapters) for Portal ↔ module interfaces.
       Effort: 2-3 weeks (architectural, not urgent).
```

---

## RESOLVED

```
— SESSION 2026-04-07: Documentation reconciliation + module audit + infrastructure fixes —

DOCUMENTATION (26 items):
  CLAUDE.md v6.4→v8.0: Sales doc map (§5.0), Finance §20/§21, module counts corrected across 12 modules
  Sales doc reconciliation: 13 plan/audit docs superseded, stub/live status aligned
  97 redundant root docs bannered (completion snapshots, phase status, debug reports)
  DMS "stub" label corrected (19 services, active)
  Marketplace status: "Planned" → "Design Phase — zero code"
  SALES-MASTER-INDEX.md v1.1, SALES-PHASE2-AUTONOMOUS.md marked complete
  docs/ai/sales-architecture.md + docs/ai/schema.md: derived-from headers added
  .cursorrules: finance_ prefix + vertical module added
  CLAUDE.ai.md: version synced

SECURITY (3 items):
  TD-001  Hardcoded Supabase credentials removed from 3 files (signatures, SignDocumentPage, ApiDocs)
  TD-002  .env + .env.test removed from git tracking, .gitignore updated
  TD-003  verify_jwt audit: 41 functions correctly exempt, ~200+ default to true — no changes needed

TYPE SAFETY + BUILD (9 items):
  TD-004  Supabase types regenerated: 7 custom schemas, 58K lines (was 40K public-only)
  erasableSyntaxOnly: 3 enum→const conversions (capacitor-camera, AssetMap)
  Sales: InventoryListingService + ReportingService constructor property fix
  Finance: AccountingSyncService — getOohSalesSchema, await-in-map, ModuleId type fixes
  Finance: TaxPage.tsx stray JSX brace, useBillingSettings auth-helpers import
  @supabase/auth-helpers-react: 6 imports replaced (1 finance, 1 portal, 4 CMMS mobile)

DEV SERVER (4 items):
  Sentry Vite plugin: production-only with SENTRY_AUTH_TOKEN guard
  esbuild: pnpm.onlyBuiltDependencies configured in package.json
  toast: standalone export added to use-toast.ts
  Sales: useSaveBookingFlights hook + SHARED_GOAL_STATUS_VARIANT constant added

CODE ORGANISATION (3 items):
  TD-020  Service refactor: 76→18 root services (Phase 1: 15 archived, Phase 2: 25→lifecycle, Phase 3: 14→modules)
  TD-013  Finance module verified in both repos, AccountingSyncService synced
  15 dead services archived to src/services/_archived/

UI FIXES (1 item):
  Assets: CreateLocationDialog added — "Add Location" button was navigating to nonexistent route
```

---
# END TECH DEBT REGISTER
# Review at sprint planning. Update when items are resolved or new debt is discovered.
