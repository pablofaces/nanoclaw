# OOH OS — Technical Debt Register
# Version: 3.0 | Updated: 2026-04-07 | Source: Full module audit + Supabase audit + UI smoke test + systematic resolution session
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
       OpenAPI YAML files (5) also fixed — see TD-031.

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
       20 finance migrations exist locally in supabase/migrations/ — ready to push.
       BLOCKED: Requires `supabase login` + `supabase db push` + type regeneration.
       Command: supabase gen types typescript --schema public,ooh_sales,ooh_agents,ooh_analytics,ooh_cms,ooh_comms,ooh_dms,ooh_finance > src/integrations/supabase/types.ts
       314 (supabase as any) casts can now be incrementally removed module-by-module.
```

---

## P1 — ARCHITECTURAL GAPS

```
DONE   TD-010  EventBus: Full audit complete — 88 of 100 events have zero subscribers
       Audited 2026-04-07: 100 events emitted, 12 with subscribers, 88 orphaned.
       Classification: ~70 future-proofing (keep), ~15 dead code candidates (Assets module 100% orphaned).
       FIXED: Analytics init was not wired in main.tsx — now wired.
       FIXED: finance.statement.dispatched → Comms Hub notifyStatementDispatched — now wired.
       FIXED: sales.booking.creative_assigned → CMS handleCreativeAssigned — now wired.
       Remaining orphaned events are future-proofing (emitted ahead of subscriber wiring).
       Next: Wire subscribers as features are built. Consider pruning Assets events if unused after 2 sprints.

DONE   TD-011  EventBus: 5 subscribed events audit complete
       Audited 2026-04-07:
       - cmms.asset.offline / back_online: Already properly wired (emitter + subscriber). No action.
       - sales.booking.creative_assigned: WAS emitted by Sales but not subscribed by CMS.
         FIXED: Added handleCreativeAssigned to SchedulingEngine + subscriber in CMS init.ts.
       - sales.booking.takeover_confirmed: Deferred (Option B in EVENTBUS-CONTRACTS, SP-05).

DONE   TD-012  DMS EventBus bridge to main EventBus
       Fixed 2026-04-07: Created initDmsEventBridge() in src/cmms/src/lib/dms/eventBus.ts.
       Bridges 9 DMS event types to main AgentHub EventBus.
       Wired in main.tsx via safeInit('dms_bridge', initDmsEventBridge).
       Comms Hub and Analytics can now react to DMS events.

FIXED  TD-013  Finance module: verified merged to main
       Confirmed 2026-04-07: src/finance/ exists in both parent and submodule repos.
       15 services, events handler, pages, hooks, adapters, ports all present.
       AccountingSyncService.ts fixed (getOohSalesSchema, await-in-map, ModuleId type).

CLOSED TD-014  CMS tests: 187 found (not 0)
       Investigated 2026-04-07: Tests exist in tests/unit/cms/ (9 files, 187 test cases).
       Initial search missed them — they were in tests/unit/cms/, not src/cms/.
       CLAUDE.md claimed 181; actual count is 187 (6 extra tests added post-sprint).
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

PARTIAL TD-021  EventBus payload types defined; as-any removal started
       Fixed 2026-04-07: Created src/agents/shared/eventPayloads.ts with:
       - 20 typed event payloads (Sales, CMS, CMMS, Finance, DMS)
       - EventPayloadMap type mapping event strings to payload types
       Removed 15 `as any` casts from CMS init.ts (8) and Comms Hub init.ts (7).
       Remaining: 2,532 `as any` casts across codebase. 242 double-casts.
       Next: Module-by-module removal using the new payload types.
       Effort: 2-3 weeks incremental.

PARTIAL TD-022  Baseline tests added for 3 previously untested modules
       Fixed 2026-04-07: Created tests for Portal, Helpdesk, Compliance.
       Modules now with tests: Sales (2), CMMS (18), Assets (1), Audience (2),
         Comms Hub (1), DMS (4), CMS (9), Portal (new), Helpdesk (new), Compliance (new).
       Still untested: Ever-boarding, Partners, Site-Dev, E-signatures,
         Analytics, AgentHub, Design System, Auth.
       Next: Prioritise E-signatures and Analytics.

DONE   TD-023  Compliance module: Audience proximity wired
       Fixed 2026-04-07: FrameEligibilityService.getComplianceProximityStub() replaced with
       getComplianceProximity() that queries audience_frame_proximity + audience_poi tables.
       Also added getComplianceProximity() to Audience module:
       AudienceRepository, AudienceService, IAudiencePricingPort, AudiencePricingAdapter.

DONE   TD-024  Sales DMS adapter: 3 TODOs wired
       Fixed 2026-04-07: SalesDMSAdapter.ts now delegates to getDMSService():
       - uploadDocument → dms.store()
       - generatePdf → dms.store() with PDF metadata
       - getDownloadUrl → dms.retrieve().upload_url

PARTIAL TD-025  Comms Hub: 14 TODO components (tables exist, wiring in progress)
       Investigated 2026-04-07: 14 components (not 22) have TODO comments.
       ALL required Supabase tables exist (created 2026-03-10).
       Wiring in progress for: NotificationPreferences, EmailAnalytics,
       TeamCollaboration, AssetLibrary, TemplateVersions, AuditLogsPage,
       NotificationsPage, FeatureFlagsPage, ChannelPerformancePage,
       ConversionsPage, AutomationPage, WebhooksPage, ProvidersPage, SmsPage.
```

---

## P3 — CLEANUP / NICE-TO-HAVE

```
OPEN   TD-030  AgentHub: 25 TODO comments in template files
       SpecialistAgentTemplate.ts, ModuleAdapterTemplate.ts contain placeholder TODOs.
       These are template files for generating new agents — TODOs are intentional scaffolding.
       Action: No action unless templates are being used to generate agents.

DONE   TD-031  OpenAPI YAML files: hardcoded project ID replaced
       Fixed 2026-04-07: 5 openapi.yaml files (signatures, portal, helpdesk, cmms, agents)
       updated to use {project-id} placeholder instead of gwtzedkvcnnnlbeidzar.

DONE   TD-032  DMS extraction from CMMS complete
       Fixed 2026-04-07: DMS intelligence layer moved from src/cmms/src/lib/dms/ to
       src/dms/intelligence/ (5 agents, eventBus, operationalMemory, supabaseDms, types).
       All 4 agents updated to import from @/integrations/supabase/client instead of @cmms/lib/supabase.
       Old CMMS path (src/cmms/src/lib/dms/index.ts) now re-exports from canonical location.
       DMS services (DocumentIngestionService, DocumentApprovalService) updated to import from @/dms/intelligence.
       src/dms/src/lib/index.ts updated to import from local intelligence dir.

DONE   TD-033  Portal adapter layer created for cross-module imports
       Fixed 2026-04-07: Created src/portal/adapters/ with 5 typed adapters:
       - PortalSalesAdapter (AccountEngagement, Delivery)
       - PortalLifecycleAdapter (Delegation, MagicLink, EverboardingTask types)
       - PortalSignaturesAdapter (Signatory management)
       - PortalHelpdeskAdapter (Ticket creation, KB categories)
       - PortalComplianceAdapter (Audit log)
       31 cross-module imports across 8 modules now have adapter boundaries.
       New Portal code should import from @/portal/adapters/ instead of directly from modules.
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

— SESSION 2026-04-07 (continued): Systematic tech debt resolution —

EVENTBUS (4 items):
  TD-010  Full audit: 100 events emitted, 88 orphaned. 3 missing subscribers wired.
  TD-011  5 subscribed events audited. creative_assigned wired. 2 already working. 1 deferred.
  TD-012  DMS EventBus bridge created (9 event types forwarded to main bus).
  TD-021  EventBus payload types defined (20 types). 15 as-any casts removed from init files.

MODULE WIRING (3 items):
  TD-023  Compliance audience proximity: stub replaced with audience_frame_proximity query.
  TD-024  Sales DMS adapter: 3 methods wired to getDMSService().
  TD-025  Comms Hub: 14 components identified (all tables exist). Wiring in progress.

CODE EXTRACTION (2 items):
  TD-031  5 OpenAPI YAML files: hardcoded project ID replaced with {project-id} placeholder.
  TD-032  DMS intelligence layer extracted from CMMS to src/dms/intelligence/.

ARCHITECTURE (1 item):
  TD-033  Portal adapter layer: 5 adapters created for 8 cross-module dependencies.

TESTING (2 items):
  TD-014  CMS tests found: 187 tests in tests/unit/cms/ (not missing).
  TD-022  Baseline tests created for Portal, Helpdesk, Compliance modules.
```

---
# END TECH DEBT REGISTER
# Review at sprint planning. Update when items are resolved or new debt is discovered.
