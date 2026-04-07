# OOH OS — Technical Debt Register
# Version: 1.0 | Created: 2026-04-07 | Source: Full module audit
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

OPEN   TD-003  All 54 Edge Functions have verify_jwt = false in config.toml
       Every function accepts unauthenticated requests including: finance-stripe-webhook,
       salesforce-sync-processor, ai-gateway, sales-confirm-booking, sales-create-booking.
       Action: Audit each function — set verify_jwt = true for all except webhooks/crons that
       use internal service keys. Webhooks (Stripe, Resend, Twilio, Meta) legitimately need false.
       Cron functions use SALES_INTERNAL_SERVICE_SECRET — could keep false with secret validation.
       Effort: 2-4 hours (config change + test each function).

OPEN   TD-004  Supabase types only cover public schema — 314 files use (supabase as any)
       Generated types.ts (1.5MB) includes only public + graphql_public schemas.
       Missing: ooh_sales, ooh_finance, ooh_agents, ooh_analytics.
       Root cause of 314 (supabase as any) casts and 270+ untyped RPC calls.
       Fix: Regenerate types with --schema flag for all custom schemas.
       Command: supabase gen types typescript --project-id gwtzedkvcnnnlbeidzar --schema public,ooh_sales,ooh_finance,ooh_agents,ooh_analytics,ooh_cms,ooh_comms,ooh_dms > src/integrations/supabase/types.ts
       Effort: 1 hour to generate + 2-3 days to remove as any casts incrementally.
       Impact: Highest-leverage type safety improvement in the entire codebase.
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
2026-04-07  TD-001  Hardcoded credentials in signatures + ApiDocs (FIXED)
2026-04-07  TD-002  .env removed from git tracking, .gitignore updated (FIXED)
2026-04-07  TD-013  Finance module verified merged to main (CONFIRMED)
2026-04-07  TD-020  Service refactor complete: 76→18 root services (DONE)
2026-04-07  DMS "stub" label in CLAUDE.md (CORRECTED — 19 services, active)
2026-04-07  CMS test count discrepancy flagged in CLAUDE.md §3
2026-04-07  Sales EF count corrected 14→16, service count 12→14
2026-04-07  Site-Dev file/service counts corrected (44→56, 16→21)
2026-04-07  Ever-boarding file/service counts corrected (36→45, 12→11)
2026-04-07  Marketplace status clarified as Design Phase
2026-04-07  97 superseded docs bannered across codebase
2026-04-07  Sentry Vite plugin: dev mode disabled (production-only with auth token)
2026-04-07  esbuild postinstall: pnpm.onlyBuiltDependencies configured
2026-04-07  toast export: standalone function exported from use-toast.ts
2026-04-07  erasableSyntaxOnly: 3 enum declarations converted to const objects
2026-04-07  @supabase/auth-helpers-react: 6 imports replaced with standard client
2026-04-07  Finance AccountingSyncService: schema fix + await fix + ModuleId fix
2026-04-07  Sales: useSaveBookingFlights + SHARED_GOAL_STATUS_VARIANT added
2026-04-07  TaxPage.tsx: stray JSX brace removed
```

---
# END TECH DEBT REGISTER
# Review at sprint planning. Update when items are resolved or new debt is discovered.
