# SP-01 — Platform Integrity
# Goal: Zero runtime crashes. Zero fake saves. Every action works or shows an error.
# Schema ref: CLAUDE.md §16 (Sales schema), §6.7 (proposal lifecycle)
# Pattern ref: nanoclaw/sales/ref/PATTERNS.md (error handling, mutation pattern)
# Gate: pnpm typecheck passes. All tasks DONE. No new bare catch {} blocks.
# Commit: "fix(sales): platform integrity — crashes, silent failures, env vars [SP-01]"

---

## CONTEXT

Not feature gaps. Broken platform states affecting every user every session.
Fix in order. Do not start SP-02 until all tasks pass verification.
Crashes compound — a broken Delivery tab undermines every delivery reporting feature above it.

---

## TASKS

### T01 — Verify DeliveryService three methods [ ]
```
File:    src/sales/src/services/DeliveryService.ts
Check:   getPacingStatus(), getDailyDelivery(), getFrameDelivery() all exist
         getDailyDelivery selects 'impressions' column from sales_proof_of_play
         If impressions column missing:
           Migration: supabase/migrations/20260408000001_pop_impressions.sql
           ALTER TABLE ooh_sales.sales_proof_of_play
             ADD COLUMN IF NOT EXISTS impressions INTEGER NOT NULL DEFAULT 0;
Schema:  CLAUDE.md §16.13 (delivery tables)
Verify:  pnpm typecheck on DeliveryService.ts. useDeliveryInsights hook loads without error.
```

### T02 — Verify sales_commission_setting migration [ ]
```
Migration: supabase/migrations/20260405000001_sales_commission_setting.sql
Must have: id, tenant_id, user_id, commission_type, rate_pct, monthly_target,
           annual_target, valid_from, valid_to, created_at, updated_at
           RLS: tenant_isolation + service_role_all policies
Pattern:   nanoclaw/sales/ref/PATTERNS.md#rls-policy
If missing: create the migration following RLS pattern
Verify:    useCommissionSettings.ts loads without runtime error
```

### T03 — Fix usePostingCalendar table name [ ]
```
File:    src/sales/src/hooks/usePostingCalendar.ts
Fix:     Replace 'sales_period' → 'sales_posting_period' everywhere in this file
Check:   Column names in query match actual sales_posting_period columns
         Schema: CLAUDE.md §16.5 (posting periods)
Verify:  grep -n "sales_period'" src/sales/src/hooks/usePostingCalendar.ts → 0 results
```

### T03b — Fix sales_booking_schedule_classic phantom table [ ]
```
Files:   src/sales/src/hooks/useBookingFrames.ts:36
         src/sales/src/hooks/useBookingFlightFrames.ts:83
Check:   Both hooks query sales_booking_schedule_classic — no migration creates this table.
         Only sales_booking_schedule_digital exists.
Action:  Read both hooks. If data can come from an existing table — use correct name.
         If no equivalent exists — create migration:
         supabase/migrations/20260409000001_sales_booking_schedule_classic.sql
         Columns: id, tenant_id, booking_id, frame_id, period_id,
                  posting_start DATE, posting_end DATE, spots_allocated INTEGER,
                  status TEXT DEFAULT 'scheduled', created_at, updated_at
         RLS: tenant_isolation + service_role_all (pattern: PATTERNS.md#rls-policy)
         Index: (tenant_id, booking_id)
Verify:  Both hooks load without runtime error.
```

### T03c — Fix sales_programmatic_transaction table name [ ]
```
File:    src/sales/src/hooks/useProgrammaticDeals.ts:64
Problem: Queries sales_programmatic_transaction — actual table is marketplace_transaction
Action:  Read the hook. Check column names against marketplace_transaction migration.
         Update query to use marketplace_transaction with correct column names.
Verify:  grep -n "sales_programmatic_transaction" src/sales/src/hooks/ → 0 results
```

### T04 — Verify POWorkflowPanel save wiring [ ]
```
File:    src/sales/src/components/booking/POWorkflowPanel.tsx
Must:    handleSavePO calls bookingService.recordPurchaseOrder(booking.id, poInput, tenantId)
         saving state: button disabled while in flight
         Success toast only after promise resolves
         Error toast in catch — no bare catch {}
Pattern: nanoclaw/sales/ref/PATTERNS.md#mutation-pattern
Verify:  Save calls recordPurchaseOrder. Error shows destructive toast.
```

### T05 — Verify 5 config component mutations [ ]
```
Files:
  src/sales/src/components/config/HoldDurationsSection.tsx
  src/sales/src/components/config/NetworksSection.tsx
  src/sales/src/components/config/PackagesSection.tsx
  src/sales/src/components/config/PostingPeriodsSection.tsx
  src/sales/src/components/config/EventsSection.tsx

Each must have:
  [ ] Real Supabase INSERT or UPDATE in Save/Create handler
  [ ] Success toast only in onSuccess (after resolution)
  [ ] Error toast in onError — no bare catch {}
  [ ] Loading state disables button during flight

EventsSection: confirm INSERT includes max_impact_radius_m and distance_decay_factor
               Schema: CLAUDE.md §16.4 (sales_event columns)
Pattern:       nanoclaw/sales/ref/PATTERNS.md#mutation-pattern
Verify:        Each component persists to DB and handles errors visibly
```

### T06 — Verify portal URL env var [ ]
```
File:    src/sales/src/services/ProposalService.ts  (~line 322)
Must:    portalUrl uses VITE_CLIENT_PORTAL_URL or VITE_APP_URL
         NOT VITE_COUNCIL_PORTAL_URL
         .env.example has VITE_CLIENT_PORTAL_URL entry with explanatory comment
Verify:  grep -n "COUNCIL_PORTAL" src/sales/src/services/ProposalService.ts → 0 results
```

### T07 — Verify PricingService Step 6 CPM assignment [ ]
```
File:    src/sales/src/services/PricingService.ts
Check:   Step 6 block has: price = Math.round(cpmPrice * 100) / 100
         sellingFired = true only inside the CPM branch
         CPM condition: cpmRate != null && isCpmSelling && impressionsForCpm > 0
Engine:  CLAUDE.md §6.12 (PricingRulesEngine — 11-step sequence)
Test:    cpm_rate=5.00, impressions=10000 → Step 6 output = 50.00 not list_price
Verify:  pnpm jest --testPathPattern=pricingService → passes
```

### T08 — Verify PricingService Step 3 event premium [ ]
```
File:    src/sales/src/services/PricingService.ts
Check:   Step 3 loop: Number(e.premium_multiplier ?? 1.0) — fallback 1.0 NOT 1.2
Migration: supabase/migrations/20260401000002_sales_event_premium_multiplier_default.sql
  ALTER TABLE ooh_sales.sales_event ALTER COLUMN premium_multiplier SET DEFAULT 1.0;
Verify:  grep -n "1\.2" Step 3 block → 0 results
```

### T09 — Verify 8 junction table tenant isolation fixes [ ]
```
Methods to verify (read each, confirm tenant guard present):
  PricingRepository.ts      getEvents()
  ProgrammaticRepository.ts getDealScreens(), assignScreenToDeal(), removeScreenFromDeal()
  FrameRepository.ts        findByNetwork()
  CampaignRepository.ts     getCampaignBookings(), addBookingToCampaign(), removeBookingFromCampaign()
  PipelineReportService.ts  getPipelineByRep() — profiles query has platform_tenant_id filter

Pattern:  nanoclaw/sales/ref/PATTERNS.md#tenant-isolation
          (junction tables: verify parent belongs to tenant first, then query junction)
Verify:   No method returns data without a tenant-scoped check
```

### T10 — Verify Gate 3 Everboarding real implementation [ ]
```
File:    src/sales/src/services/BookingService.ts (~line 101)
Must:    Calls get_everboarding_gate_for_account RPC — NOT hardcoded passed: true
         Has sla_rules.booking_everboarding_gate_enforced === false bypass path
Schema:  CLAUDE.md §6.7 (booking gate checks)
If RPC missing in migrations: nanoclaw/sales/ref/SCHEMA.md#everboarding-rpc
Verify:  Account with incomplete onboarding fails Gate 3
         unless booking_everboarding_gate_enforced === false in tenant config
```

### T11 — Fix remaining bare catch blocks [ ]
```
Scope:   src/sales/src/ only
Find:    grep -rn "catch {}\|catch (e) {}\|catch (_" src/sales/src/ --include="*.ts" --include="*.tsx"
Fix each:
  Non-fatal (EventBus, registry): add console.warn('[Class] context', err)
  Should surface to user: add error toast (pattern: nanoclaw/sales/ref/PATTERNS.md#error-handling)
Target:  Zero bare catch {} in src/sales/src/
```

---

## SPRINT GATE
```
[ ] pnpm typecheck — exit 0
[ ] pnpm jest --testPathPattern=sales — no new failures
[ ] grep -rn "COUNCIL_PORTAL" src/sales/ → 0 results
[ ] grep -rn "catch {}" src/sales/src/ → 0 results
[ ] useBookingFrames and useBookingFlightFrames load without error
[ ] useProgrammaticDeals queries correct table name
[ ] All 13 tasks marked DONE
[ ] SALES-MASTER-INDEX.md: SP-01 → [x] COMPLETE
[ ] CLAUDE.md §16 — no updates needed this sprint (integrity only)
```
