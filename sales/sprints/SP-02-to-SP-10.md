# SP-02 — Transactional Completeness
# Goal: Proposal lifecycle correct end-to-end. WON cascade complete. PO flow behavioural.
# Schema: CLAUDE.md §6.7 (booking state machine), §16.6 (proposal tables)
# Gate: No proposal reaches WON from an invalid state. PO-required booking starts at pending_po.
# Commit: "feat(sales): transactional completeness — state machine, WON cascade, PO [SP-02]"

---

## TASKS

### T01 — ProposalStatus typed enum [ ]
```
Action:  Define ProposalStatus enum (or const object) in src/sales/src/types/ or ProposalService.ts
         States: draft | sent | viewed | negotiating | won | lost | expired | withdrawn
         Export and use throughout. Remove all bare string status assignments.
         DB CHECK must match — current constraint has 16 values.
Migration: supabase/migrations/20260408000010_proposal_status_enum.sql
  ALTER TABLE ooh_sales.sales_proposal
    DROP CONSTRAINT IF EXISTS sales_proposal_status_check;
  ALTER TABLE ooh_sales.sales_proposal
    ADD CONSTRAINT sales_proposal_status_check
    CHECK (status IN ('draft','sent','viewed','negotiating','won','lost','expired','withdrawn'));
Update: CLAUDE.md §6.7 — replace 18-status list with 8-status list after sprint
Verify: grep -rn "status = 'penciled'\|status = 'intent_signalled'" src/sales/ → 0 results
```

### T02 — VALID_TRANSITIONS guard map [ ]
```
File:    src/sales/src/services/ProposalService.ts
Add:     private static readonly VALID_TRANSITIONS: Record<string, string[]>
         draft→[sent] | sent→[viewed,won,lost,expired,withdrawn,availability_stale]
         viewed→[negotiating,won,lost,withdrawn] | negotiating→[won,lost,withdrawn]
         won→[] | lost→[] | expired→[] | withdrawn→[] | availability_stale→[sent,withdrawn]
         private assertValidTransition(from, to, id): void — throws on invalid
         Call assertValidTransition() at start of markWon() and markLost()
Verify:  markWon() on a 'lost' proposal throws. markLost() on 'won' proposal throws.
```

### T03 — Wire viewed and negotiating transitions [ ]
```
Files:   src/portal/ (proposal viewer) + ProposalService.ts
A)  Portal opens proposal → call ProposalService.markViewed(id, tenantId)
    markViewed: assertValidTransition + update status + emit sales.proposal.viewed
B)  portal_signal_proposal_intent RPC fires → ProposalService.markNegotiating(id, tenantId)
    markNegotiating: assertValidTransition + update status + emit sales.proposal.accepted
EventBus: nanoclaw/sales/ref/EVENTBUS-CONTRACTS.md or CLAUDE.md §16.14
```

### T04 — WON cascade — competing proposals [ ]
```
File:    src/sales/src/services/BookingService.ts
Method:  emitBookingConfirmedSideEffects() or WON cascade
After WON: find proposals sharing a frame+period with the confirmed booking
           status IN ('sent','viewed','negotiating') → mark 'lost'
           reason: 'inventory_confirmed_to_competing_booking'
           Non-fatal — wrap in try/catch, log warn on failure
Verify:  Booking A confirms on Frame X → active proposals for Frame X → 'lost'
```

### T05 — WON cascade — Everboarding notification [ ]
```
File:    src/sales/src/services/BookingService.ts
Add:     Emit 'sales.account.booking_confirmed' after booking.confirmed fires
         payload: { account_id, booking_id, tenant_id }
         Allows Everboarding to advance lifecycle stage on first booking
         Non-fatal wrapper
```

### T06 — PO flow — pending_po initial status [ ]
```
File:    src/sales/src/services/BookingService.ts
Fix:     createBooking() — if po_required = true → initial status = 'pending_po'
         NOT 'pending_signature'
         recordPurchaseOrder() — after writing po_number, transition pending_po → pending_signature
         Schema: CLAUDE.md §6.7 (booking status flow with PO branch)
Verify:  PO-required booking created → status = pending_po
         After recordPurchaseOrder() → status = pending_signature
```

### T07 — Fix penciled filter in ProposalsListPage [ ]
```
File:    src/sales/src/pages/ProposalsListPage.tsx
Fix:     Remove 'penciled' filter option (sets on availability rows, not proposals)
         Replace with: "Has pencilled lines" — join through sales_classic_availability
         WHERE status = 'penciled' (frame-level, not proposal-level)
```

### T08 — Wire 2 dead pages to routes [ ]
```
Pages:   src/sales/src/pages/ProposalsListPage.tsx (253 lines — not routed)
         src/sales/src/pages/MarketplaceOpsPage.tsx (208 lines — not routed)
Action:  Find Sales router. Add routes.
         ProposalsListPage → /sales/proposals
         MarketplaceOpsPage → /sales/marketplace
Verify:  Both pages load without crashes.
```

---

## SPRINT GATE
```
[ ] ProposalStatus enum used throughout — no bare string status assignments
[ ] markWon('lost-id') throws — confirmed
[ ] WON cascade marks competing proposals lost
[ ] PO-required booking starts at pending_po
[ ] Both dead pages routed and load without error
[ ] pnpm typecheck — exit 0
[ ] Update CLAUDE.md §6.7 — 8-status model, VALID_TRANSITIONS, PO status flow
[ ] SALES-MASTER-INDEX.md: SP-02 → [x] COMPLETE
```

---
---

# SP-03 — Client Portal Experience
# Goal: Client can receive proposal, view it, submit creative, see delivery. No "coming soon".
# Schema: CLAUDE.md §16 (portal RPCs), §6.9 (creative), §16.13 (delivery)
# Gate: End-to-end client journey without ops team involvement.
# Commit: "feat(portal): complete client experience — viewer, delivery, creative [SP-03]"

---

## TASKS

### T01 — Portal proposal viewer — pricing trace [ ]
```
File:    src/portal/components/campaigns/OperatorCommercialSheet.tsx
Action:  Import PricingTrace from src/sales/src/components/pricing/PricingTrace.tsx
         Render per line if pricing_trace exists (now written to DB — fixed prior sprint)
         Collapsed by default. Shows: list price, discount %, final price, expandable steps.
Ref:     CLAUDE.md §6.12 (pricing derivation trace)
```

### T02 — Portal delivery report [ ]
```
File:    src/portal/pages/CampaignsPage.tsx (~line 264)
Check:   Does portal_get_my_delivery_summary RPC exist in migrations?
If not:  Create migration: supabase/migrations/20260408000020_portal_delivery_rpcs.sql
         RPC definition: nanoclaw/sales/ref/SCHEMA.md#portal-delivery-rpc
Replace: "Coming soon" with DeliveryReportView:
         Table: Frame | Booked | Delivered | % | Status (shadcn Table)
         Pacing summary line above table
         Collapsible proof-of-play section (dates + spots from getDailyDelivery)
         Empty state: "Delivery reporting will appear once your campaign goes live."
         Follow FinancialsPage.tsx for component pattern
Also:    Replace Inventory tab "Coming soon" with booking frame list
```

### T03 — Auto-invitation on booking confirmation [ ]
```
File:    src/sales/src/services/BookingService.ts
Add:     private invitePortalContactIfNew(bookingId, tenantId): Promise<void>
         1. Get primary contact email: booking → account → sales_contact
         2. Check: user_invitations row exists for email+tenant (any status)
         3. Check: profiles row exists for this email
         4. If neither: INSERT user_invitations (role:'member', client_id, token, expires_at:+7d)
         5. Emit: sales.portal.invitation_sent (non-fatal)
         Call at end of emitBookingConfirmedSideEffects() — non-fatal, try/catch wrapper
Schema:  CLAUDE.md §6.4 (portal auth and user_invitations)
Verify:  Confirmed booking for new client → user_invitations row created
```

### T04 — Creative submission portal side [ ]
```
File:    src/portal/pages/CampaignsPage.tsx (or new component)
Action:  For confirmed bookings: file input + notes textarea + submit button
         If no portal creative RPC:
           Migration: supabase/migrations/20260408000021_portal_creative_upload.sql
           SECURITY DEFINER fn: portal_submit_creative(p_booking_id, p_notes)
           Returns creative_id. Status = pending_review. Emits sales.creative.pending_approval.
         Client sees status: Pending review / Approved / Revision requested
Verify:  Client submits creative → ops sees it in BookingDetail CreativeTab
```

---

## SPRINT GATE
```
[ ] Client receives proposal email with working portal link
[ ] Portal shows pricing trace per line item
[ ] Portal Reports tab shows real delivery data
[ ] New client auto-invited on booking confirmation
[ ] Client can submit creative from portal
[ ] pnpm typecheck — exit 0
[ ] SALES-MASTER-INDEX.md: SP-03 → [x] COMPLETE
```

---
---

# SP-04 — Pricing Engine
# Goal: All 11 steps operational. All config createable from UI. Occupancy live.
# Schema: CLAUDE.md §6.12 (PricingRulesEngine), §16.4 (pricing tables)
# Gate: New operator with zero seed data generates a proposal with non-zero price.
# Commit: "feat(pricing): engine complete — CPM live, occupancy, config CRUD [SP-04]"

---

## TASKS

### T01 — Verify Step 6 CPM end-to-end [ ]
```
Check:   price = Math.round(cpmPrice * 100) / 100 present in Step 6
         SalesAudienceAdapter injected into PricingService constructor in ProposalService
         (see inventoryListingFactory.ts for injection pattern)
Test:    cpm_rate=5.00, impressions=10000 → Step 6 output = 50.00
Verify:  pnpm jest --testPathPattern=pricingService — all 11 step tests pass
```

### T02 — Verify occupancy columns and cron [ ]
```
Check:   sales_classic_availability and sales_digital_availability have:
           occupancy_pct NUMERIC(5,2) and occupancy_tier TEXT columns
         sales-update-occupancy Edge Function exists in supabase/functions/
         Cron: 'sales-update-occupancy' registered at daily 03:00
If missing:
  Migration: supabase/migrations/20260408000030_occupancy_columns.sql
    ALTER TABLE ooh_sales.sales_classic_availability
      ADD COLUMN IF NOT EXISTS occupancy_pct NUMERIC(5,2),
      ADD COLUMN IF NOT EXISTS occupancy_tier TEXT
        CHECK (occupancy_tier IN ('low','medium','high','peak'));
    (same for sales_digital_availability)
  Edge Function: compute fill rate per frame → write occupancy_tier
    <40%=low, 40-70%=medium, 70-90%=high, >90%=peak
  Cron: SELECT cron.schedule('sales-update-occupancy','0 3 * * *',...)
Schema:  CLAUDE.md §6.12c (occupancy-driven pricing)
Verify:  Both columns exist. Cron registered. Step 7 now has data to read.
```

### T03 — Pricing config CREATE completeness [ ]
```
Check each table for UI CREATE capability:
  sales_rate_card, sales_rate, sales_season, sales_event,
  sales_discount_rule, sales_buying_strategy_modifier,
  sales_digital_rate, sales_commercial_agreement, sales_pricing_corridor

Schema:  CLAUDE.md §16.4 (all pricing table definitions)
For any table without CREATE:
  Add useMutation INSERT to relevant hook in src/sales/src/hooks/usePricing.ts
  Pattern: nanoclaw/sales/ref/PATTERNS.md#mutation-pattern
  Each INSERT must include tenant_id from useSalesAuth()
Verify:  New operator can create: 1 rate card, 1 rate, 1 season, 1 discount rule from UI
```

### T04 — Step 11 corridor enforcement [ ]
```
File:    src/sales/src/services/PricingService.ts
Fix:     If frame.programmatic_enabled = true and no corridor configured:
         throw new Error('marketplace_eligible frame requires a pricing corridor')
         Current behaviour (log warning + uncapped) is a security gap for programmatic.
Verify:  Programmatic frame without corridor throws on pricing evaluation.
```

---

## SPRINT GATE
```
[ ] cpm_rate=5 + impressions=10000 → price=50.00 in Step 6
[ ] Occupancy columns in both availability tables. Cron registered.
[ ] All 9 pricing tables have UI CREATE path
[ ] Step 11 throws on missing corridor for programmatic frames
[ ] pnpm typecheck — exit 0
[ ] Update CLAUDE.md §6.12 — occupancy status: LIVE, Step 6 CPM: LIVE
[ ] SALES-MASTER-INDEX.md: SP-04 → [x] COMPLETE
```

---
---

# SP-05 — EventBus 20/20
# Goal: All 20 documented Sales events emitted. Phantom subscribers resolved.
# Contracts: nanoclaw/sales/ref/EVENTBUS-CONTRACTS.md (load fully this sprint)
# Gate: grep count of documented events emitted ≥ 19 (programmatic.win deferred to SP-08).
# Commit: "feat(sales): EventBus 20/20 — all documented events wired [SP-05]"

---

## TASKS

### T01 — Emit sales.delivery.updated [ ]
```
File:    src/sales/src/handlers/cmmsEventHandlers.ts
Where:   After DeliveryService.updateDeliverySummary() call
Add:     eventBus.emit({ type: 'sales.delivery.updated', ... booking_id, delivery_pct ... })
         Non-fatal wrapper. Pattern: nanoclaw/sales/ref/PATTERNS.md#eventbus-emit
         Full payload: nanoclaw/sales/ref/EVENTBUS-CONTRACTS.md#sales.delivery.updated
```

### T02 — Consolidate dual EventBus in ProposalService [ ]
```
File:    src/sales/src/services/ProposalService.ts
Find:    Every call to module-level eventBus singleton
Replace: With this.eventBus (constructor-injected instance)
         Confirm constructor stores: private readonly eventBus: EventBus
Verify:  grep -n "^import.*eventBus" ProposalService.ts → only constructor param, no singleton
```

### T03 — Resolve 9 phantom subscribers [ ]
```
Full list: nanoclaw/sales/ref/EVENTBUS-CONTRACTS.md#phantom-subscribers
For each:
  Option A — emit the event at its logical trigger point
  Option B — document as deferred with TODO comment in subscriber
  Option C — remove subscriber if wrong

Work through each. A or B for every phantom — none left unresolved.
Update: nanoclaw/sales/ref/EVENTBUS-CONTRACTS.md with resolution status per phantom
```

### T04 — Full 20-event coverage check [ ]
```
Command: grep -rn "eventBus.emit\|EventBus.emit" src/sales/src/ --include="*.ts" \
         | grep "sales\." | sed "s/.*type: '//;s/'.*//" | sort | uniq
Cross-check: nanoclaw/sales/ref/EVENTBUS-CONTRACTS.md#all-20-events
For any documented event missing → add emission at the correct trigger point
Target:  19/20 minimum (programmatic.win → SP-08)
```

---

## SPRINT GATE
```
[ ] sales.delivery.updated emitted in cmmsEventHandlers
[ ] ProposalService uses only constructor-injected eventBus
[ ] All 9 phantom subscribers resolved (A, B, or C)
[ ] 19/20 documented events emitted
[ ] pnpm typecheck — exit 0
[ ] Update CLAUDE.md §16.14 — EventBus coverage: 19/20, phantom resolutions noted
[ ] SALES-MASTER-INDEX.md: SP-05 → [x] COMPLETE
```

---
---

# SP-06 — Dynascan Integration
# Goal: Device registry live. Bulk import cascades. End-to-end demo ready.
# Schema: nanoclaw/sales/ref/SCHEMA.md#device-registry + CLAUDE.md §6.10f (Dynascan)
# Gate: provision → telemetry → proof-of-play → portal delivery in one live flow.
# Commit: "feat(dynascan): device registry, bulk import events, shared client [SP-06]"

---

## CONTEXT
Both Dynascan adapters fully implemented (CMS 225 lines, CMMS 517 lines).
Telemetry pipeline live. Proof-of-play pipeline live.
Three gaps prevent the demo and partnership formalisation.

---

## TASKS

### T01 — Device registry migration [ ]
```
Migration: supabase/migrations/20260407000001_device_registry.sql
Schema:    nanoclaw/sales/ref/SCHEMA.md#device-registry (full CREATE TABLE + RLS + indexes)
Verify:    Table queryable by manufacturer. Filters by tenant_id.
```

### T02 — Upsert to device_registry on provision [ ]
```
File:    src/cmms/src/lib/iot/adapters/DynascanAdapter.ts  method: provision()
After:   Successful POST /devices/register → upsert to device_registry
         Fields: tenant_id, device_id, manufacturer:'dynascan', model, serial_number,
                 firmware_version, protocol, provisioned_at, last_seen_at
         onConflict: 'tenant_id,device_id'
         Non-fatal — provision must succeed even if registry write fails
```

### T03 — Update last_seen_at on telemetry [ ]
```
File:    supabase/functions/cmms-ingest-device-telemetry/index.ts
After:   Writing telemetry_readings row → update device_registry
         .update({ last_seen_at: now, last_telemetry_at: now })
         .eq('tenant_id', tenantId).eq('device_id', deviceId)
         Non-fatal wrapper
```

### T04 — Hardware columns on sales_screen [ ]
```
Migration: supabase/migrations/20260407000002_sales_screen_hardware_cols.sql
Columns:   screen_code, manufacturer, model, serial_number, brightness_nits,
           pixel_pitch_mm, orientation (landscape|portrait), is_active (default true),
           firmware_version
Index:     (tenant_id, manufacturer)
Schema:    CLAUDE.md §16.1 (sales_screen — missing columns noted)
```

### T05 — Bulk import EventBus emission [ ]
```
File:    Find bulk import Edge Function: grep -rn "assets.screen.registered\|TODO.*Emit" supabase/functions/
Action:  After each successful screen upsert, emit assets.screen.registered per row
         payload: { screen_id, tenant_id, frame_id, device_id, manufacturer, source:'bulk_import' }
         Non-fatal — failed emit must not rollback the import row
         Verify: Sales subscriber to assets.screen.registered creates sales_screen correctly
```

### T06 — Shared DynascanClient extraction [ ]
```
File:    src/shared/dynascan/DynascanClient.ts  (new)
Extract: HTTP request helper, metric key mapping (12 keys), auth token caching
Update:  Both adapters import shared utilities from DynascanClient.ts
Comment: // CMS adapter → Total Control Cloud API (Bearer token)
         // CMMS adapter → Dynascan Cloud API (API key with caching)
         // Different Dynascan API surfaces — do not merge adapters.
Verify:  pnpm typecheck — both adapters compile
```

---

## SPRINT GATE
```
[ ] device_registry table with RLS created
[ ] provision() upserts to device_registry (non-fatal)
[ ] Telemetry updates last_seen_at
[ ] sales_screen has hardware columns
[ ] Bulk import emits assets.screen.registered per row
[ ] DynascanClient.ts shared utilities extracted
[ ] Full flow: provision → telemetry → playlog → portal delivery works
[ ] pnpm typecheck — exit 0
[ ] Update CLAUDE.md §6.10f — Dynascan integration status: DEMO READY
[ ] SALES-MASTER-INDEX.md: SP-06 → [x] COMPLETE
```

---
---

# SP-07 — Intelligence Layer
# Goal: Rep daily workflow surface. Yield desk. Win/loss feeds agents.
# Schema: CLAUDE.md §7 (agent registry), §16.10 (pipeline data)
# Gate: Rep opens OOH OS Monday morning and sees full action queue.
# Commit: "feat(sales): intelligence layer — daily driver, yield desk, win/loss [SP-07]"

---

## TASKS

### T01 — Rep daily driver page [x]
```
File:    src/sales/src/pages/DailyDriverPage.tsx  (new)
Route:   /sales/today
Data:    All from existing services/hooks — no new Edge Functions
  Follow-up queue: proposals in sent|viewed status > 48h with no activity
  Stale proposals: availability_stale status
  Live campaign pacing: getPacingStatus() — flag 'behind' in red
  Renewals: bookings with end_date ≤ 60 days, no renewal opportunity linked
  PO actions: bookings where po_required=true and po_number IS NULL
Layout: 5 count cards + unified priority-sorted action list
        Each action: entity, action needed, days since last activity, quick-action button
Pattern: Follow PipelinePage.tsx layout approach
```

### T02 — Yield desk page [x]
```
File:    src/sales/src/pages/YieldDeskPage.tsx  (new)
Route:   /sales/yield
Data:
  Frame availability: sales_classic/digital_availability grouped by week × frame
  Revenue gap: confirmed booking value vs monthly budget target (tenant_business_rules)
  Dark inventory: frames with no bookings in any of next 4 weeks
Display:
  A) 12-week estate fill rate grid (recharts — existing dependency)
     Cell colour: empty=red, <40%=amber, 40-70%=yellow, >70%=green, >90%=blue
  B) Revenue gap to budget — current + next 2 months
  C) Dark inventory alert list + "Create proposal" quick action per row
Schema:  CLAUDE.md §16.3 (availability tables), §16.10 (revenue data)
```

### T03 — Win/loss capture on markLost() [x]
```
Migration: supabase/migrations/20260409000010_sales_win_loss_event.sql
Table:     ooh_sales.sales_win_loss_event
           id, tenant_id, proposal_id, outcome (won|lost),
           lost_to_competitor, competitor_price, client_stated_reason,
           internal_assessment, rep_id, created_at
           RLS: tenant_isolation + service_role_all

File:    src/sales/src/services/ProposalService.ts  method: markLost()
Extend:  Accept optional winLossData?: { lost_to_competitor?, competitor_price?,
          client_stated_reason?, internal_assessment? }
         Write to sales_win_loss_event + emit sales.proposal.lost with win_loss_data
UI:      Add optional fields to "Mark Lost" dialog — do not block loss if empty
```

### T04 — Win/loss feed to WinLossAgent [x]
```
File:    src/agents/specialists/WinLossAgent/
Check:   WinLossAgent subscribes to sales.proposal.lost event (CLAUDE.md §7.3)
If not:  Add subscription in AgentHub registration
Agent:   On loss — analyse win_loss_data vs recent wins for same frame/market
         If competitor_price < list_price by >15% → flag rate review in operational_memory
Verify:  WinLossAgent triggered on loss. Writes recommendation to operational_memory.
```

### T05 — R&F estimates on proposal [x]
```
File:    src/sales/src/components/proposal/ProposalSummary.tsx (or ProposalBuilder)
Add:     After frame selection: R&F estimate block
         reach = sum of audience_impressions from PricingDerivation Step 4 per line
         frequency = reach / (campaign_days * loop_frequency_per_day)
         Show: "Est. 45,000 weekly reach · 2.3x avg frequency"
         Hide block entirely if all lines have no audience data (never show 0)
Schema:  CLAUDE.md §8 (Audience module integration)
```

---

## SPRINT GATE
```
[x] /sales/today loads with all 5 action categories
[x] /sales/yield loads with estate grid and dark inventory alerts
[x] markLost() captures win/loss data
[x] WinLossAgent triggered on loss events
[x] R&F estimate in proposal builder when data available
[x] pnpm typecheck — exit 0
[x] SALES-MASTER-INDEX.md: SP-07 → [x] COMPLETE
```

---
---

# SP-08 — Programmatic
# Goal: InventoryListingAPI data quality fixed. Hivestack live. 20/20 events.
# Schema: CLAUDE.md §17.6 (InventoryListingAPI), §16.10 (programmatic tables)
# Gate: Real SSP bid received and processed end-to-end.
# Commit: "feat(programmatic): Hivestack live, inventory quality, win event [SP-08]"

---

## TASKS

### T01 — Audience in InventoryListingAPI [x]
```
File:    supabase/functions/sales-inventory-listing/index.ts
Fix:     searchFrames + getFrameDetail: call SalesAudienceAdapter.getFrameImpressions()
         Populate reach, composition, index in response
         If unavailable: return audience: null (not {})
Schema:  CLAUDE.md §8 (Audience module), §13 (InventoryListingAPI)
```

### T02 — Three InventoryListingAPI data gaps [x]
```
File:    supabase/functions/sales-inventory-listing/index.ts
A) openooh_enum_id null: join sales_frame to resolve openooh_parent → enum ID
B) floor_price null in list: add floor_price_cpm + currency from sales_screen to searchFrames
C) Daypart filter: unify GET and POST routes — both must filter by daypart_id identically
Schema:  CLAUDE.md §13.2 (InventoryListingAPI response shape)
Verify:  searchFrames: openooh_enum_id non-null, floor_price non-null, daypart consistent
```

### T03 — Hivestack live connection [x]
```
Files:   supabase/functions/sales-push-to-hivestack/index.ts  (new)
         src/sales/src/services/ProgrammaticService.ts
A) Read Hivestack credentials from integration_configurations table
B) Push eligible inventory: programmatic_enabled=true, marketplace_eligible=true
   Use InventoryListingAPI data (post T01/T02) as source
C) Confirm sales-process-bid-request writes wins to sales_programmatic_transaction
D) On win: emit sales.programmatic.win (T04 below)
Cron:    Register hourly to refresh inventory push
Ref:     CLAUDE.md §13.1 (ProgrammaticGateway), §13.3 (SSP integration)
Note:    If Hivestack credentials not yet in DB — build integration + document setup
         Do not hardcode credentials. Use integration_configurations.
```

### T04 — Emit sales.programmatic.win [x]
```
File:    supabase/functions/sales-process-bid-request/index.ts
After:   Writing win to sales_programmatic_transaction → emit sales.programmatic.win
         payload: { screen_id, deal_id, win_price_cpm, ssp:'hivestack', tenant_id }
         Full payload: nanoclaw/sales/ref/EVENTBUS-CONTRACTS.md#sales.programmatic.win
Verify:  EventBus coverage reaches 20/20
```

---

## SPRINT GATE
```
[x] searchFrames: audience non-null, openooh_enum_id non-null, floor_price non-null
[x] Daypart filter consistent across GET and POST
[x] Hivestack integration built (credentials configured or setup documented)
[x] sales.programmatic.win emitted on wins
[x] EventBus: 20/20
[x] pnpm typecheck — exit 0
[x] Update CLAUDE.md §13 — programmatic status: Hivestack LIVE
[x] Update CLAUDE.md §16.14 — EventBus: 20/20 COMPLETE
[x] SALES-MASTER-INDEX.md: SP-08 → [x] COMPLETE
```

---
---

# SP-09 — Agent Readiness
# Goal: Agent approval frictionless. Performance visible. Track records accumulating.
# Schema: CLAUDE.md §7 (agent registry, autonomy ladder, operational_memory)
# Gate: ProposalAgent suggestion approved in ≤2 clicks.
# Commit: "feat(agents): approval UX, performance dashboard, autonomy visibility [SP-09]"

---

## TASKS

### T01 — Agent approval UX audit [ ]
```
Find all L1 agent approval UI surfaces. Count clicks per approval.
Target: ≤2 clicks (1 review, 1 approve). No modal, no confirmation for standard approvals.
Key agents: ProposalAgent, LeadScoringAgent, FollowUpAgent, DiscountApprovalAgent
Fix:    Inline approve button on suggestion card
        One-click fires: apply suggestion + log to operational_memory + dismiss card
Pattern: nanoclaw/sales/ref/PATTERNS.md#agent-approval
```

### T02 — Auto-log outcomes to operational_memory [ ]
```
File:    src/agents/specialists/ — each agent's outcome handling
Each approve/reject must auto-log:
  { agent_id, tenant_id, outcome: 'approved'|'rejected'|'modified',
    suggestion_type, suggestion_data, outcome_data, rep_id, created_at }
No extra click. Fires as part of approve/reject handler.
Ref:     CLAUDE.md §7.2 (operational_memory structure)
Verify:  10 approvals → 10 operational_memory records
```

### T03 — Agent performance dashboard [ ]
```
File:    src/sales/src/components/agents/AgentPerformanceDashboard.tsx  (new)
Route:   /sales/agents
Data per agent (from operational_memory):
  approval_rate (last 30 days) | suggestion_count | current tier
  outcomes_accumulated | days_to_L2 (30+ outcomes, >70% approval, 30+ days active)
Display: Card per agent — name, tier badge, approval rate bar, outcome count, L2 countdown
         Read-only monitoring surface. No actions.
Ref:     CLAUDE.md §7.3 (agent registry with current tiers)
```

### T04 — Advance eligible agents to L2 [ ]
```
Criteria: 30+ outcomes in operational_memory, >70% approval rate, 30+ days operating
Eligible: Review YieldAgent, ProgrammaticAgent, DeliveryOptimisationAgent, AccountHealthAgent
          (already L2 in code per audit — verify current tiers match CLAUDE.md §7.3)
Action:   For any newly eligible: update default_tier in agent registration
Do not:   Advance DiscountApprovalAgent beyond L2 (financial risk)
          Advance ProgrammaticAgent beyond L2 without explicit review
Update:   CLAUDE.md §7.3 — agent tier table after any advancements
```

### T05 — Remove duplicate agent prompt files [ ]
```
Problem: Prompts in two locations:
  src/agents/specialists/{Agent}/prompts/   ← AgentHub loads here (authoritative)
  src/sales/src/agents/{Agent}/prompts/     ← duplicates
Action:  Confirm AgentHub loads from src/agents/specialists/ (show loading code)
         Delete duplicate files under src/sales/src/agents/
         Add .gitkeep to empty directories
         Add comment to agent loading code confirming authoritative path
Ref:     CLAUDE.md §7.1 (AgentHub prompt loading)
```

---

## SPRINT GATE
```
[ ] Every L1 agent approval ≤2 clicks
[ ] Approvals auto-log to operational_memory
[ ] Agent performance dashboard loads with real data
[ ] CLAUDE.md §7.3 agent tiers updated if any advanced
[ ] Duplicate prompt files removed
[ ] pnpm typecheck — exit 0
[ ] SALES-MASTER-INDEX.md: SP-09 → [x] COMPLETE
```

---
---

# SP-10 — SaaS Readiness
# Goal: New operator onboards and prices proposals without SQL or developer help.
# Schema: CLAUDE.md §1.2 (multi-tenant config), §6.1 (market/format/frame hierarchy)
# Gate: Fresh tenant with no seed data creates a non-zero-price proposal from UI alone.
# Commit: "feat(saas): operator onboarding wizard, CLAUDE.md v6.23 sync [SP-10]"

---

## TASKS

### T01 — Operator inventory setup wizard [ ]
```
File:    src/pages/admin/OperatorSetupWizard.tsx  (new)
Route:   /admin/setup
Steps:
  1. Market: name, currency_code, timezone, tax_rate_pct, posting period template
  2. Formats: billboard/digital/street furniture with dimensions
  3. Locations: address, geo coordinates, council area
  4. Frames: assign format to location, operating hours, screen config for digital
  5. OpenOOH: taxonomy tag per frame (dropdown from openooh_enum values)
Each step: real INSERT for operator's tenant_id. Multi-item per step. Progress indicator.
Final:    "Your inventory is ready. Create your first proposal →"
Schema:   CLAUDE.md §6.1 (location hierarchy) + §6.10 (screen/frame config)
```

### T02 — Pricing wizard completeness (verify post SP-04) [ ]
```
Check:   PricingSetupWizard covers: rate card, rates, seasons, discounts, events
         buying modifiers, digital rates, corridors
If gaps: Add missing steps
Final step: Live price preview using configured data
  "A 10-second spot on [Frame] during [Season]: €XXX"
Verify:  After both wizards: proposal created with non-zero pricing
```

### T03 — Setup detection and prompt [ ]
```
File:    Sales dashboard landing page
Check:   On load — do any sales_frame rows exist for this tenant?
         None → show "Complete setup" banner with /admin/setup link
         Frames exist but no rate card → show "Add pricing" banner
         Do not auto-redirect — banner only
```

### T04 — Multi-market validation [ ]
```
Check:   grep -rn "'EUR'\|'Malta'\|'MT'" src/sales/src/ --include="*.ts" --include="*.tsx"
         Review each match — seed files OK, application code must be fixed
All config from tenant_business_rules or sales_market:
  currency, tax_rate, pencil_hold duration, commission rate
Ref:     CLAUDE.md §1.2 (three-layer tenant configuration)
Report:  List any hardcoded values found and fix applied
```

### T05 — CLAUDE.md v6.23 full sync [ ]
```
This sprint closes the doc-code drift accumulated across SP-01 through SP-09.
Update each section that changed:

§6.7 Proposal lifecycle:
  8-status model (SP-02). VALID_TRANSITIONS. PO status flow.

§6.12 Pricing engine:
  11-step sequence with correct names. Step 7 occupancy: LIVE (SP-04).
  Derivation trace persistence: FIXED.

§7.3 Agent registry:
  Correct all four agent tiers that were wrong (YieldAgent, ProgrammaticAgent,
  DeliveryOptimisationAgent, AccountHealthAgent → L2).
  Update any agents advanced in SP-09.

§13 Programmatic:
  Hivestack status: LIVE (SP-08).

§16.14 EventBus:
  All 20 events: EMITTED. Phantom subscriber resolutions noted.

§3 Module statuses:
  Sales: PRODUCTION — 10 sprints. Score: 9.0+
  Site Dev: BUILT (currently listed as Planned — stale)

Commit separately: "docs: CLAUDE.md v6.23 — ground truth sync post SP-01 to SP-09 [SP-10]"
```

### T06 — Orphaned tables triage document [ ]
```
File:    docs/audits/orphaned-tables-triage-2026-04.md
Tables:  sales_frame_targeting, sales_event_frame, sales_pool_availability,
         sales_agency_relationship, sales_proposal_template, sales_order_confirmation,
         sales_creative_dco_variant, sales_screen_pool, sales_screen_pool_member,
         sales_lead_routing_rule, sales_daypart, sales_structure
Per table: read migration, assign verdict: KEEP | WIRE | REVIEW | DROP
Format:    | Table | Purpose | Verdict | Action | Horizon |
Do not drop — document only. Drops in a separate cleanup sprint.
```

---

## SPRINT GATE
```
[ ] Fresh tenant completes inventory setup from UI — no SQL
[ ] Fresh tenant completes pricing setup — non-zero proposals
[ ] Setup prompt visible for new tenants
[ ] CLAUDE.md v6.23 committed — all known drift corrected
[ ] Zero hardcoded market values in src/sales/src/ application code
[ ] Orphaned tables triage document created in docs/audits/
[ ] pnpm typecheck — exit 0
[ ] SALES-MASTER-INDEX.md: SP-10 → [x] COMPLETE — composite score target: 9.0+
```
