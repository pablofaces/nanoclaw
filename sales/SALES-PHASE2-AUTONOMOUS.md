# OOH OS Sales — Phase 2 Autonomous Build
# Branch: main @ 7dee21ab9 | All SP-01–SP-10 complete
# Load: CLAUDE.md + nanoclaw/SALES-MASTER-INDEX.md + this file
# Cursor: run start to finish without stopping. Skip guards on every task.
# pnpm typecheck after every file edit. Never stop on a skip — continue immediately.

---

## EXECUTION RULES

```
1. Read each task. Check the skip condition first.
   If skip condition is true — print "SKIP: {task-id} already done" and move on immediately.
2. Never ask for confirmation between tasks or sprints.
3. Never stop for a typecheck failure — fix it inline and continue.
4. Run pnpm typecheck after every file you create or modify.
5. Run vitest run --testPathPattern=sales at the end of each sprint section.
   If a test fails — fix it before moving to the next sprint.
6. git commit at the end of each sprint section (not after each task).
7. When all sprints complete — run the final verification block.
```

---

## PHASE 2 SPRINT MAP

```
P2-01  Silent data loss fixes          ~1 day   P0 blockers from wiring audit
P2-02  Hook → service routing (tier 1) ~2 days  Mutation hooks through services
P2-03  Hook → service routing (tier 2) ~2 days  Remaining service methods
P2-04  Error boundaries + UI polish    ~1 day   Resilience and mobile
P2-05  Config UI completeness          ~1 day   SQL-only settings surfaced
P2-06  Test coverage                   ~1 day   8 untested services
P2-07  CLAUDE.md v7.0 + final audit   ~half day Ground truth sync
```

---
---

# SPRINT P2-01 — Silent Data Loss Fixes
# Goal: Zero fake save buttons anywhere in the Sales module.
# Gate: Every Save/Create/Submit calls a real Supabase operation.
# Commit: "fix(sales): P2-01 — eliminate all fake saves and stubs [P2-01]"

---

## P2-01-T01 — BookingAmendmentPanel four fake saves

SKIP IF: handleSubmitAmendment in BookingAmendmentPanel.tsx calls
         BookingService or a Supabase operation (not just toast()).

File: src/sales/src/components/booking/BookingAmendmentPanel.tsx

Read: BookingService.ts — find amendBooking(), amendBookingDates(),
      or equivalent methods. Show their signatures.
      Also read useAmendBookingMutation hook — confirm it exists.

Current state (confirmed): handleSubmitAmendment is a pure switch→toast.
All 4 amendment types (date_change, add_lines, remove_lines, cancellation)
show a success toast but write nothing to DB.

Fix each amendment type:

DATE_CHANGE:
  Call BookingService.amendBookingDates(bookingId, {
    new_start_date, new_end_date, amendment_reason
  }) or equivalent.
  If method doesn't exist on BookingService — create it:
    Updates sales_booking start_date, end_date.
    Writes to sales_booking_amendment table if it exists,
    or appends to notes field if not.
    Emits sales.booking.amended EventBus event.
    Non-fatal EventBus wrapper.

ADD_LINES:
  Call ProposalService or BookingService method to add frames.
  If no method exists — create addLinesToBooking():
    Inserts sales_booking_schedule rows for new frames.
    Recalculates booking total_value.
    Emits sales.booking.amended.

REMOVE_LINES:
  Call removeLineFromBooking(bookingId, lineId):
    Marks schedule row as removed or deletes it.
    Recalculates total_value.
    Emits sales.booking.amended.

CANCELLATION:
  Call BookingService.cancelBooking(bookingId, tenantId, reason):
    This method likely already exists — read it first.
    If it exists: wire directly.
    If not: create it following the existing cancel pattern.

For all 4 paths:
  Show loading state on submit button.
  Success toast only after promise resolves.
  Error toast in catch — never bare catch {}.
  Invalidate queries: ['sales','bookings', tenantId] on success.

---

## P2-01-T02 — Rate card versioning stubs

SKIP IF: createVersion and activateVersion mutations in RateCardsPage
         or usePricing hook call real Supabase operations.

Files: src/sales/src/pages/RateCardsPage.tsx
       src/sales/src/hooks/usePricing.ts

Current state: createVersion shows "Draft version created" toast with
no DB write. activateVersion shows "Rate card activated" with no DB write.

Fix createVersion:
  INSERT into sales_rate_card with:
    name: `${currentCard.name} v${nextVersion}`
    status: 'draft'
    tenant_id
    based_on_rate_card_id: currentCard.id
  Copy all sales_rate rows from the source card to the new card.
  Invalidate rate card queries on success.

Fix activateVersion:
  This likely already exists as activateRateCard mutation — check usePricing.
  If it exists and works: wire the UI button to it.
  If the mutation is also a stub: implement it:
    UPDATE sales_rate_card SET status = 'active' WHERE id = cardId
    UPDATE sales_rate_card SET status = 'superseded'
      WHERE id != cardId AND tenant_id = tenantId AND status = 'active'
    Emit sales.rate_card.activated if that event is documented.

---

## P2-01-T03 — Config section fake saves (5 remaining)

SKIP IF: Each section already has a real Supabase call in its save handler.
Check each before touching it.

Files:
  src/sales/src/components/config/InvoiceTimingSection.tsx
  src/sales/src/components/config/OccupancyTiersSection.tsx
  src/sales/src/components/config/POWorkflowSection.tsx
  src/sales/src/components/config/ProposalTemplatesSection.tsx
  src/sales/src/components/config/TerminologySection.tsx

For each file:
  Read the save handler. If it only calls setSaved(true) or toast()
  with no DB call — fix it.

Pattern for all 5 (they all write to tenant_business_rules):
  const { error } = await supabase
    .from('tenant_business_rules')
    .upsert({
      platform_tenant_id: tenantId,
      {relevant_key}: value,
      updated_at: new Date().toISOString()
    }, { onConflict: 'platform_tenant_id' });
  if (error) throw error;

  Wrap in useMutation following PATTERNS.md#mutation-pattern.
  Success toast: only in onSuccess.
  Error toast: always in onError.
  Invalidate: ['tenant-business-rules', tenantId].

Specific key per section:
  InvoiceTimingSection   → invoice_timing_rules JSONB key
  OccupancyTiersSection  → occupancy_tier_thresholds JSONB key
  POWorkflowSection      → po_workflow_enabled boolean key
  ProposalTemplatesSection → proposal_template_config JSONB key
  TerminologySection     → terminology_rules JSONB key

---

## P2-01-T04 — SalesErrorBoundary mounting

SKIP IF: SalesModule.tsx or the Sales route tree is already wrapped
         in SalesErrorBoundary or any ErrorBoundary component.

File: src/sales/src/SalesModule.tsx (or wherever the Sales route tree is defined)

The purpose-built SalesErrorBoundary exists at:
  src/sales/src/components/shared/ErrorBoundary.tsx
but zero components use it.

Read the ErrorBoundary component to understand its props and render.

Wrap the entire Sales route tree:
  <SalesErrorBoundary
    fallback={<SalesErrorFallback />}
    onError={(error, info) => console.error('[Sales]', error, info)}
  >
    {/* existing route tree */}
  </SalesErrorBoundary>

If SalesErrorFallback doesn't exist — create a minimal one:
  A card showing "Something went wrong in the Sales module."
  with a "Reload" button that calls window.location.reload().

Also wrap the portal route tree in its own ErrorBoundary
(check if it already has one — the audit found councils portal
is wrapped but sales portal may not be).

---

## P2-01-T05 — Query invalidation after key mutations

SKIP IF: these specific flows already invalidate their queries.
Check each before touching it.

5 flows that fire but leave the UI stale:

A) confirmBooking — after confirmation, proposals list doesn't update
   File: src/sales/src/hooks/useConfirmBookingMutation.ts
   Add after success:
     queryClient.invalidateQueries({ queryKey: ['sales','proposals', tenantId] })
     queryClient.invalidateQueries({ queryKey: ['sales','bookings', tenantId] })

B) sendProposal — after send, proposal status stays stale in list
   File: src/sales/src/hooks/useProposal.ts or ProposalService caller
   Add after success:
     queryClient.invalidateQueries({ queryKey: ['sales','proposals', tenantId] })

C) recordPurchaseOrder — PO gate checklist doesn't update
   File: wherever recordPurchaseOrder is called from UI
   Add after success:
     queryClient.invalidateQueries({ queryKey: ['sales','bookings', tenantId] })

D) createBookingFromProposal — proposal→won but list stays stale
   File: src/sales/src/hooks/useCreateBookingFromProposal.ts
   Add to existing invalidation (it invalidates bookings but not proposals):
     queryClient.invalidateQueries({ queryKey: ['sales','proposals', tenantId] })

E) creative approval/rejection — BookingDetail gate checklist doesn't update
   File: wherever CreativeService.approveCreative / rejectCreative is called
   Add after success:
     queryClient.invalidateQueries({ queryKey: ['sales','bookings', tenantId] })
     queryClient.invalidateQueries({ queryKey: ['sales','creatives', tenantId] })

---

## P2-01 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] vitest run --testPathPattern=sales — 0 failures
[ ] BookingAmendmentPanel: all 4 amendment types call real service methods
[ ] Rate card createVersion/activateVersion write to DB
[ ] 5 config sections write to tenant_business_rules on save
[ ] SalesErrorBoundary mounted in Sales route tree
[ ] 5 query invalidation gaps closed
[ ] nanoclaw/SALES-MASTER-INDEX.md: add P2-01 [x] COMPLETE
```

```
git add -A
git commit -m "fix(sales): P2-01 — fake saves, error boundary, query invalidation [P2-01]"
```

---
---

# SPRINT P2-02 — Hook → Service Routing (Tier 1: Mutations)
# Goal: All mutation hooks route through service classes.
#       EventBus fires on every state change. No direct Supabase writes in hooks.
# Gate: Writes (insert/update/delete/upsert) in mutation hooks route through services.
#       Read-only supabase.from in hooks is allowed (corrected from strict "0 supabase.from").
# Commit: "refactor(sales): P2-02 — mutation hooks through services tier 1 [P2-02]"

---

## CONTEXT

The audit found 73% of service methods are DEAD — hooks bypass services
and write directly to Supabase. This means EventBus never fires,
agents never receive signals, and commissions/cascades never run.

Tier 1 covers mutation hooks only — hooks that write data.
Read hooks (queries) are addressed in P2-03.
Work through one hook at a time. pnpm typecheck after each.

---

## P2-02-T01 — useBookings write paths

SKIP IF: useBookings.ts has no direct supabase.from INSERT/UPDATE/DELETE calls.

File: src/sales/src/hooks/useBookings.ts

Read the full file. Find every mutation (INSERT, UPDATE, DELETE).
For each direct Supabase write:

  A) Identify which BookingService method owns this operation.
     Read BookingService.ts to find the exact method.

  B) Replace the direct Supabase call with the service method call:
     const bookingService = useMemo(() => new BookingService(), [])
     // then in mutationFn:
     await bookingService.{method}(params, tenantId)

  C) The service method handles: DB write + EventBus + validation + cascade.
     Do not duplicate any of that logic in the hook.

  D) If a required service method does not exist on BookingService:
     Create it following existing BookingService method patterns.
     Every new service method must:
       - Accept tenantId as a parameter
       - Filter all queries by tenant_id
       - Emit the relevant EventBus event (non-fatal wrapper)
       - Return the updated entity

Key mutations to route through BookingService:
  Any booking status update → BookingService (check cancelBooking, amendBooking)
  Any booking creation → BookingService.createBooking()
  Any booking financial amendment → BookingService.amendBookingFinancials()

---

## P2-02-T02 — useCreatives write paths

SKIP IF: useCreatives.ts has no direct supabase.from write calls.

File: src/sales/src/hooks/useCreatives.ts

Read the file. CreativeService exists with these methods:
  submitCreative(), approveCreative(), rejectCreative(),
  requestRevision(), listCreatives(), hasApprovedCreative()

Route every write through CreativeService:
  Upload/submit → CreativeService.submitCreative()
  Approve → CreativeService.approveCreative() — emits sales.creative.approved
  Reject → CreativeService.rejectCreative() — emits sales.creative.rejected
  Request revision → CreativeService.requestRevision()

Each approval/rejection must emit its EventBus event so the booking
gate checklist updates and the client portal reflects the new status.

---

## P2-02-T03 — useCommissions write paths

SKIP IF: useCommissions.ts routes writes through CommissionService.

File: src/sales/src/hooks/useCommissions.ts

CommissionService has: calculateCommissions(), getCommissionsByBooking(),
markPaid(), listForTenant(), getRepCommissionRate()

Route mark-paid and any other write through CommissionService:
  markPaid → CommissionService.markPaid(commissionId, tenantId)

Read queries can remain as direct Supabase calls for now.
Only writes must go through the service.

---

## P2-02-T04 — useMakeGoods write paths

SKIP IF: useMakeGoods.ts routes writes through MakeGoodService.

File: src/sales/src/hooks/useMakeGoods.ts

Read MakeGoodService.ts — list all public methods.
Route every write call through the corresponding service method.
Create service methods for any operation that lacks one,
following the existing MakeGoodService patterns.

---

## P2-02-T05 — useProgrammaticDeals write paths

SKIP IF: useProgrammaticDeals.ts routes writes through ProgrammaticService.

File: src/sales/src/hooks/useProgrammaticDeals.ts

ProgrammaticService has: createDeal(), recordTransaction(),
createSettlementBatch(), getDeals()

Route createDeal, recordTransaction, createSettlementBatch through service.
Read queries (getDeals) can remain direct if service method is read-only.

---

## P2-02-T06 — Wire 11 orphaned hooks to BookingDetail

SKIP IF: These hooks are already imported by a component.

Orphaned hooks that have no component consumer:
  useAmendBookingMutation     → wire to BookingAmendmentPanel (T01 above)
  useCancelBookingMutation    → wire to BookingDetail cancel action
  useConfirmBookingMutation   → wire to BookingDetail confirm button
  useCreateBookingFromProposal → wire to ProposalDetail "Convert" action
  useProposalRevisions        → wire to ProposalDetail revisions tab
  useSalesBookingConfirmationDispatchProcessor → wire to BookingDetail
    (this processes pending dispatch queue — call on BookingDetail mount)

For useLeadActivityLog, usePipelineForecast, useProximitySearch,
useTenantTerminology, useYieldRecommendations:
  Check if these are consumed by any of the new Phase 2 pages
  (DailyDriverPage, YieldDeskPage, AgentPerformanceDashboard).
  If yes: confirm they are imported correctly.
  If no: add them to the most relevant existing page.
    usePipelineForecast → DailyDriverPage section B (stale proposals)
    useYieldRecommendations → YieldDeskPage (yield recommendations panel)
    useProximitySearch → FrameSelector in proposal builder
    useTenantTerminology → read by any page that displays PO/IO labels
    useLeadActivityLog → LeadDetailPage or PipelinePage

---

## P2-02 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] vitest run --testPathPattern=sales — 0 failures
[ ] useBookings write paths go through BookingService
[ ] useCreatives write paths go through CreativeService
[ ] useCommissions markPaid goes through CommissionService
[ ] useMakeGoods write paths go through MakeGoodService
[ ] useProgrammaticDeals write paths go through ProgrammaticService
[ ] All 11 orphaned hooks have at least one component consumer
[ ] nanoclaw/SALES-MASTER-INDEX.md: add P2-02 [x] COMPLETE
```

```
git add -A
git commit -m "refactor(sales): P2-02 — mutation hooks through services [P2-02]"
```

---
---

# SPRINT P2-03 — Hook → Service Routing (Tier 2: Read Paths + Accounts)
# Goal: AccountService fully wired. InvoiceService read paths exposed.
#       ESignaturesService accessible from UI.
# Gate: AccountService and ESignaturesService have at least one UI caller each.
# Commit: "refactor(sales): P2-03 — service routing tier 2 [P2-03]"

---

## P2-03-T01 — AccountService wiring

SKIP IF: useAccounts.ts imports and calls AccountService methods.

File: src/sales/src/hooks/useAccounts.ts

AccountService has 12 methods — the most of any service.
The hook currently bypasses all of them.

Priority methods to wire through AccountService:

  createAccount() — if hook has a create mutation, route through service.
    AccountService.createAccount() handles: DB insert + EventBus + portal setup.

  updateAccount() — if hook has update mutations, route through service.

  resolvePoRequired() — this is a business logic method (not just a query).
    It is already called by BookingService at booking creation.
    Ensure it is not duplicated in any hook.

  getAgencyCommissionRate() — used by CommissionService.
    Should not be called directly from any hook.

Read-only methods (getAccount, listAccounts, searchAccounts):
  These can remain as direct Supabase queries in the hook.
  Only write operations must route through the service.

---

## P2-03-T02 — InvoiceService read exposure

SKIP IF: useInvoices.ts exposes getInvoicesByBooking() or
         equivalent service method output.

File: src/sales/src/hooks/useInvoices.ts

InvoiceService has: generateInvoice(), getInvoicesByBooking(),
markInvoicePaid(), getInvoicePdf(), ensureInvoiceForBooking()

The hook currently bypasses all of these.

Wire:
  markInvoicePaid → InvoiceService.markInvoicePaid() (write — must go through service)
  generateInvoice → expose as a manual trigger mutation for edge cases
    (auto-generation is already wired via EventBus, but ops needs a manual button)

Add "Generate Invoice" button to BookingDetail if invoice is missing:
  If booking is confirmed but no invoice exists → show button
  Button calls InvoiceService.generateInvoice(bookingId, tenantId)
  Non-fatal if invoice already exists (ensureInvoiceForBooking handles this)

---

## P2-03-T03 — ESignaturesService UI exposure

SKIP IF: ESignaturesService is imported by any component or hook.

File: src/sales/src/services/ESignaturesService.ts

Currently not imported anywhere outside its own file.
The e-signature flow works end-to-end via Edge Functions but
ops has no way to manually trigger or resend a signature request.

Create useESignatures hook:
  createSigningRequest(bookingId, tenantId) — calls ESignaturesService
  resendSignatureRequest(requestId, tenantId) — resends the OTP link
  voidSignatureRequest(requestId, tenantId) — cancels the request

Wire to BookingDetail signature section:
  "Send for signature" button → createSigningRequest()
  "Resend link" button → resendSignatureRequest()
  "Void request" button → voidSignatureRequest()
  Show current signature request status and signer progress

---

## P2-03-T04 — LeadService dead methods

SKIP IF: qualifyLead, disqualifyLead, convertToProposal are
         called from any component.

File: src/sales/src/services/LeadService.ts
Dead methods: qualifyLead(), disqualifyLead(), convertToProposal()

These are core CRM operations with no UI trigger.

Wire to LeadDetailPage or PipelineKanban:
  qualifyLead → "Qualify" action button on lead card
  disqualifyLead → "Disqualify" with reason dialog
  convertToProposal → "Convert to Proposal" button
    opens proposal builder pre-populated with lead data

Create useLeadActions hook that wraps these three methods.
Import in the lead detail component or pipeline kanban card.

---

## P2-03 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] vitest run --testPathPattern=sales — 0 failures
[ ] AccountService create/update paths called through service
[ ] InvoiceService markPaid and manual generate exposed in UI
[ ] ESignaturesService accessible via useESignatures hook
[ ] LeadService qualifyLead/disqualifyLead/convertToProposal wired
[ ] nanoclaw/SALES-MASTER-INDEX.md: add P2-03 [x] COMPLETE
```

```
git add -A
git commit -m "refactor(sales): P2-03 — service routing tier 2, accounts, esig [P2-03]"
```

---
---

# SPRINT P2-04 — Error Boundaries + Mobile + UI Polish
# Goal: No Sales crash takes down the whole module. 3 list pages mobile-ready.
# Gate: SalesErrorBoundary wraps all routes. Mobile audit passes.
# Commit: "feat(sales): P2-04 — resilience, mobile, dead file cleanup [P2-04]"

---

## P2-04-T01 — Verify SalesErrorBoundary fully mounted

SKIP IF: SalesModule.tsx already wraps routes in SalesErrorBoundary (done in P2-01).

Confirm P2-01-T04 landed correctly.
Check: does the portal route tree also have an error boundary?
If not — add one following the same pattern.

---

## P2-04-T02 — Mobile support for 3 list pages

SKIP IF: ProposalsListPage, BookingManagementPage, and AccountsPage
         already import SalesMobileList.

Files:
  src/sales/src/pages/ProposalsListPage.tsx
  src/sales/src/pages/BookingManagementPage.tsx
  src/sales/src/pages/AccountsPage.tsx

SalesMobileList is already built and used by 6 other list pages.
Read one of the working implementations (e.g. LeadsPage) to see
the pattern — it renders SalesMobileList on mobile, the standard
table on desktop, using a useMediaQuery or Tailwind responsive check.

Apply the same pattern to each of the 3 pages.
Map the relevant entity fields to the SalesMobileList card format.

---

## P2-04-T03 — Delete dead ProposalListPage file

SKIP IF: ProposalListPage.tsx (NOT ProposalsListPage.tsx) does not exist.

File: src/sales/src/pages/ProposalListPage.tsx (404 lines — dead file)

This file:
  - Is NOT registered in any router
  - Has mobile support via SalesMobileList (unlike the active file)
  - Is a source of confusion for AI agents

Action:
  1. Extract the SalesMobileList integration pattern from this file
     and use it in T02 above for ProposalsListPage.
  2. Delete ProposalListPage.tsx.
  3. Confirm no import references the deleted file.

Verify: grep -rn "ProposalListPage" src/ → 0 results after deletion.

---

## P2-04-T04 — BookingStateMachineStepper responsive fix

SKIP IF: BookingStateMachineStepper has a horizontal scroll wrapper
         or is responsive below 600px width.

File: find BookingStateMachineStepper in src/sales/src/components/

The audit found min-w-[600px] without a scroll wrapper — medium risk
on tablet viewports.

Wrap the stepper in:
  <div className="overflow-x-auto">
    <div className="min-w-[600px]">
      {/* existing stepper */}
    </div>
  </div>

---

## P2-04 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] vitest run --testPathPattern=sales — 0 failures
[ ] SalesErrorBoundary wraps Sales and portal route trees
[ ] ProposalsListPage, BookingManagementPage, AccountsPage have mobile views
[ ] ProposalListPage.tsx deleted — 0 import references remain
[ ] BookingStateMachineStepper wrapped in scroll container
[ ] nanoclaw/SALES-MASTER-INDEX.md: add P2-04 [x] COMPLETE
```

```
git add -A
git commit -m "feat(sales): P2-04 — error boundaries, mobile, dead file cleanup [P2-04]"
```

---
---

# SPRINT P2-05 — Config UI Completeness
# Goal: Every platform setting configurable from UI. Zero SQL-only settings.
# Gate: New operator can configure all operational settings without DB access.
# Commit: "feat(sales): P2-05 — config UI completeness, SQL-only settings [P2-05]"

---

## CONTEXT

5 critical settings are SQL-only — ops must run raw DB queries to configure:
  default_rep_commission_pct  (zero commissions if not set)
  default_tax_rate            (wrong invoices if not set)
  monthly_revenue_target      (YieldDesk shows no budget gap)
  default_currency            (pricing engine fallback broken)
  SLA rules (non-pencil)      (various operational timeouts)

---

## P2-05-T01 — Commission rate admin UI

SKIP IF: A UI exists for setting default_rep_commission_pct.

Add to existing commission admin section or SalesSettingsPage:

  Commission settings panel:
    Default rep commission rate (%) — number input → tenant_business_rules
    Default agency commission rate (%) — number input
    Per-rep overrides — table showing sales_commission_setting rows
      with add/edit/delete per row

  Warning banner if default_rep_commission_pct is not configured:
    "Commission rate not set. Reps will receive 0% commission on bookings."

  Wire through CommissionService or direct tenant_business_rules upsert.

---

## P2-05-T02 — Tax rate and invoice settings UI

SKIP IF: A UI exists for setting default_tax_rate.

Add to invoice/billing settings section:

  Tax rate (%) — number input, stored as default_tax_rate in tenant_business_rules
  Invoice prefix — text input (e.g. "INV-")
  Invoice due days — number input (default 30)
  Invoice footer text — textarea

  Wire to tenant_business_rules upsert.
  Show current value on load.

---

## P2-05-T03 — Revenue target and currency UI

SKIP IF: YieldDeskPage has a "Set budget target" button that works,
         and a currency selector exists somewhere in settings.

YieldDesk already shows "Set budget target" prompt when no target exists.
Wire the prompt to an editable input:

  Monthly revenue target — currency input
  → writes to tenant_business_rules.monthly_revenue_target
  Show per-market if multi-market, or single value if single market.

Default currency selector:
  Dropdown of ISO 4217 currency codes.
  → writes to tenant_business_rules.default_currency
  Warning: "Changing the default currency affects new proposals only.
  Existing proposals retain their original currency."

---

## P2-05-T04 — SLA rules admin UI

SKIP IF: A UI exists for SLA rules beyond pencil hold durations.

Add to SalesSettingsPage or a new SLASettingsSection:

  Proposal expiry days — number input (default 30)
    → sla_rules.proposal_expiry_days
  Signature request expiry days — number input (default 7)
    → sla_rules.signature_request_expiry_days
  Make-good SLA days — number input
    → sla_rules.make_good_resolution_days
  Booking activation lead time hours — number input
    → sla_rules.booking_activation_lead_hours

  Each field: show current value, save individually or as a group.
  Wire to tenant_business_rules upsert.
  Pattern: nanoclaw/sales/ref/PATTERNS.md#mutation-pattern

---

## P2-05 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] vitest run --testPathPattern=sales — 0 failures
[ ] Commission rate configurable from UI — no SQL needed
[ ] Tax rate and invoice settings configurable from UI
[ ] Revenue target editable from YieldDesk prompt
[ ] Default currency selectable from UI
[ ] SLA rules (4 settings) configurable from UI
[ ] nanoclaw/SALES-MASTER-INDEX.md: add P2-05 [x] COMPLETE
```

```
git add -A
git commit -m "feat(sales): P2-05 — config UI — commission, tax, currency, SLA [P2-05]"
```

---
---

# SPRINT P2-06 — Test Coverage
# Goal: Every service has at least basic test coverage.
# Gate: 8 previously untested services each have at least 3 passing tests.
# Commit: "test(sales): P2-06 — service test coverage [P2-06]"

---

## CONTEXT

8 services have zero test coverage:
  CreativeService, AccountService, AccountEngagementService,
  MakeGoodService, ProgrammaticService, ESignaturesService,
  complianceService, AttributionService

For each: write minimum 3 tests covering:
  1. The happy path of the most important method
  2. Tenant isolation (wrong tenant_id returns empty/throws)
  3. Error handling (DB error propagates correctly)

Follow the pattern of existing test files in tests/unit/sales/.
Use the same mock setup as bookingService.test.ts or proposalService.test.ts.

---

## P2-06-T01 — CreativeService tests

File to create: tests/unit/sales/creativeService.test.ts

Test:
  submitCreative() — happy path returns creative with pending_review status
  approveCreative() — transitions status to approved, emits event
  Tenant isolation — wrong tenantId returns empty or throws

---

## P2-06-T02 — AccountService tests

File to create: tests/unit/sales/accountService.test.ts

Test:
  createAccount() — happy path, account created with correct tenant_id
  resolvePoRequired() — BU override takes precedence over account default
  getAgencyCommissionRate() — returns configured rate or default

---

## P2-06-T03 — MakeGoodService tests

File to create: tests/unit/sales/makeGoodService.test.ts

Test:
  assessUnderDelivery() — below threshold triggers make-good creation
  Tenant isolation
  Error propagation

---

## P2-06-T04 — ProgrammaticService tests

File to create: tests/unit/sales/programmaticService.test.ts

Test:
  createDeal() — happy path, deal created with correct SSP fields
  recordTransaction() — writes to marketplace_transaction (not old table name)
  Tenant isolation

---

## P2-06-T05 — ESignaturesService tests

File to create: tests/unit/sales/eSignaturesService.test.ts

Test:
  createSigningRequest() — creates request and recipients
  Provider resolution — correct provider returned per tenant config
  Error handling — invalid booking ID throws descriptively

---

## P2-06-T06 — AttributionService tests

File to create: tests/unit/sales/attributionService.test.ts

Test:
  Whatever the primary attribution method is — happy path
  Tenant isolation
  Error handling

---

## P2-06 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] vitest run — all new tests pass
[ ] 0 new test failures introduced in existing tests
[ ] Each of the 6 new test files has at least 3 passing tests
[ ] nanoclaw/SALES-MASTER-INDEX.md: add P2-06 [x] COMPLETE
```

```
git add -A
git commit -m "test(sales): P2-06 — service test coverage for 6 untested services [P2-06]"
```

---
---

# SPRINT P2-07 — CLAUDE.md v7.0 + Final Verification
# Goal: Ground truth sync. Every doc matches code. Platform score confirmed.
# Gate: CLAUDE.md reflects all Phase 2 changes. Final audit passes.
# Commit: "docs: CLAUDE.md v7.0 — Phase 2 complete, ground truth sync [P2-07]"

---

## P2-07-T01 — CLAUDE.md v7.0 update

File: CLAUDE.md

Update every section touched by Phase 2:

§3 Module statuses:
  Sales: PRODUCTION — Phase 2 complete. Score: 9.0+
  All modules: verify status is current.

§6.7 Proposal lifecycle:
  Confirm 8-status model is documented (not 18).
  VALID_TRANSITIONS documented.
  PO status flow documented.

§7.3 Agent registry:
  All 4 agents at correct tiers (YieldAgent L2, ProgrammaticAgent L2, etc.)
  WinLossAgent → sales.proposal.lost subscription confirmed.

§13 Programmatic:
  sales-push-inventory-to-ssp Edge Function documented.
  Hivestack integration status.
  marketplace_transaction as the correct table name.

§16.1 sales_screen:
  Add missing columns from SP-06 migration.

§16.4 Pricing tables:
  Confirm all CREATE mutations exist.

§16.14 EventBus:
  All 20 events: EMITTED.
  Phase 2 additions noted (creative events, amendment events).

§16 generally:
  Add sales_win_loss_event table (SP-07).
  Add sales_booking_schedule_classic table (pre-sprint fix).
  Add device_registry table (SP-06).
  Confirm marketplace_transaction vs sales_programmatic_transaction.

Commit the CLAUDE.md update separately:
  git add CLAUDE.md
  git commit -m "docs: CLAUDE.md v7.0 — Phase 2 ground truth sync [P2-07]"

---

## P2-07-T02 — nanoclaw master index final update

File: nanoclaw/SALES-MASTER-INDEX.md

Update:
  All P2-01 through P2-07 → [x] COMPLETE
  Platform state scores:
    Composite:     9.0+
    Transactional: 9.2
    Pricing:       9.2
    Programmatic:  7.2  (architecture live, 1 SSP when credentials configured)
    AI & Auto:     8.8  (20/20 events, agents fed, track records accumulating)
    Ops Tooling:   9.0  (all config from UI, daily driver, yield desk)
  EventBus: 20/20
  Note: "Phase 2 complete. Next: operator 2 onboarding in a different market."

---

## P2-07-T03 — Final health verification

Run and report:

  pnpm typecheck
  → Must exit 0. Zero errors.

  vitest run 2>&1 | tail -20
  → Target: zero Sales failures. CMMS pre-existing failures acceptable.

  grep -rn "supabase\.from" src/sales/src/hooks/ --include="*.ts" \
  | grep -v "\.test\." | grep -v "// " | wc -l
  → Report count. This is the remaining direct-query surface.
  → Target: < 30 (reads only — no writes)

  grep -rn "setSaved(true)\|setTimeout.*setSaved" \
  src/sales/src/components/ --include="*.tsx" | wc -l
  → Must be 0. No fake saves remaining.

  grep -rn "catch {}" src/sales/src/ --include="*.ts" --include="*.tsx" \
  | wc -l
  → Must be 0. No silent error swallowing.

  grep -rn "'EUR'" src/sales/src/services/ --include="*.ts"
  → Must be 0. No hardcoded currency.

  git log --oneline -10
  → Shows clean commit history through P2-07.

---

## P2-07 Sprint Gate and Final Commit

```
[ ] pnpm typecheck — exit 0
[ ] vitest — 0 Sales failures
[ ] CLAUDE.md v7.0 committed
[ ] nanoclaw master index updated with all Phase 2 scores
[ ] All verification checks pass
```

```
git add -A
git commit -m "docs: P2-07 — CLAUDE.md v7.0, nanoclaw index, final verification [P2-07]"
```

---
---

# FINAL VERIFICATION BLOCK
# Run after P2-07 completes. Report all results.

```bash
echo "=== FINAL PLATFORM HEALTH CHECK ==="

echo "--- TypeScript ---"
pnpm typecheck && echo "PASS" || echo "FAIL"

echo "--- Tests ---"
vitest run 2>&1 | tail -5

echo "--- Fake saves ---"
COUNT=$(grep -rn "setSaved(true)\|setTimeout.*setSaved" \
  src/sales/src/components/ --include="*.tsx" | wc -l)
echo "Fake saves remaining: $COUNT (target: 0)"

echo "--- Silent catches ---"
COUNT=$(grep -rn "catch {}" src/sales/src/ \
  --include="*.ts" --include="*.tsx" | wc -l)
echo "Silent catches: $COUNT (target: 0)"

echo "--- EUR hardcoding ---"
grep -rn "'EUR'" src/sales/src/services/ --include="*.ts" \
  | wc -l | xargs -I{} echo "EUR hardcodes in services: {} (target: 0)"

echo "--- EventBus coverage ---"
grep -rn "type: 'sales\." src/sales/src/ supabase/functions/ \
  --include="*.ts" 2>/dev/null \
  | sed "s/.*type: '//;s/'.*//" | sort | uniq | wc -l \
  | xargs -I{} echo "Unique sales.* events emitted: {} (target: 20)"

echo "--- Direct Supabase writes in hooks ---"
grep -rn "supabase\.from.*\.insert\|supabase\.from.*\.update\|supabase\.from.*\.delete" \
  src/sales/src/hooks/ --include="*.ts" \
  | grep -v "\.test\." | wc -l \
  | xargs -I{} echo "Direct writes in hooks: {} (target: 0)"

echo "--- Git state ---"
git log --oneline -8
git status
```

Report every number. Flag any that miss their target.
If any target is missed — fix inline before reporting complete.

---
# END OF PHASE 2 AUTONOMOUS BUILD DOCUMENT
# Total sprints: 7 (P2-01 through P2-07)
# Estimated duration: ~8 days
# On completion: platform score target 9.0+, ready for Tenant 2 onboarding
