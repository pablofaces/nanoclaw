# Finance module — master index

**Design authority:** [FINANCE-MODULE-DESIGN.md](./FINANCE-MODULE-DESIGN.md)  
**Platform context:** CLAUDE.md Section 20 (Finance module)  
**Sprint log:** [sprints/P3-02b-finance-core.md](./sprints/P3-02b-finance-core.md)

## Status (2026-04-11)

| Area | State |
|------|--------|
| Schema `ooh_finance` | Migrated — invoices, payments, commissions, credit, tax config, subscriptions, reconciliation, counters |
| Commission payment gate | Implemented — `calculated` → `payable` only when gate invoice paid |
| Invoice numbering | `next_finance_invoice_number` — not shared with Sales; CN- shares sequence with INV- |
| Stripe | Edge: `finance-stripe-create-intent`, `finance-stripe-create-customer`, `finance-stripe-webhook` |
| Credit limit bridge | `ooh_sales.check_credit_limit` uses `finance_credit_account` when present |
| Crons | `finance-dunning-processor`, `finance-subscription-billing` |
| Portal RPCs | `portal_get_my_invoices`, `portal_get_my_payments`, `portal_get_my_credit_balance` (balance stub) |
| Portal data hook | `src/portal/hooks/useFinancePortal.ts` — `usePortalInvoices`, `usePortalPayments`, `usePortalCreditBalance` |
| Dunning | `DunningService.processOverdueInvoices` live — step-ladder 1-5 with dedup, credit suspend at step 4 |
| Subscription billing | `SubscriptionBillingService.generateMonthlyInvoices` live — drains `finance_subscription_invoice` draft rows |
| Ops UI | `/finance/*` — all 5 pages live: Dashboard (MTD KPIs + aged receivables), Invoices (filter/mark-paid/void), Commissions (payable workflow), Tax (CRUD + CSV export), Reconciliation (match-to-invoice). Hook: `src/finance/hooks/useFinanceOps.ts` |
| Client UI | `/portal/financials` — real data via portal RPCs; invoices, payments, credits tabs wired |
| Unit tests | `tests/unit/finance/` — 9 files, 40 tests |

## Key files

| Path | Role |
|------|------|
| `src/lib/oohFinanceClient.ts` | `getOohFinanceSchema()` |
| `src/finance/services/*.ts` | Domain services |
| `src/finance/events/registerFinanceEventHandlers.ts` | EventBus wiring |
| `src/finance/lib/parseBookingSnapshotForCommission.ts` | `sales.booking.confirmed` → `BookingForCommission` snapshot |
| `supabase/migrations/20260411*.sql` | RPCs, crons, portal, credit bridge |

## EventBus (Finance)

### Inbound handlers (`registerFinanceEventHandlers`)

| Event | Handler action |
|---|---|
| `sales.booking.confirmed` | Wait for booking invoice → `CommissionService.calculateCommission` (snapshot-first, skips Sales read when payload is complete) |
| `sales.booking.cancelled` | Void open booking invoices (`voidInvoice`) → void `calculated`/`payable` commission rows → emit `finance.commission.voided` |
| `sales.booking.financials_amended` | Insert adjustment line on active booking invoice → update invoice subtotal/total → restate commission basis on `calculated` rows → emit `finance.invoice.amended` |
| `finance.invoice.paid` | `CommissionService.releaseCommission` → `CreditService.updateCreditUtilisation` |
| `platform.tenant.created` | `TaxService.seedDefaultTaxConfig` |
| `finance.invoice.written_off` | `CreditService.suspendCredit` |

### Stripe webhook (`finance-stripe-webhook`)
After `finance_apply_payment_to_invoice` RPC succeeds, calls `hub-notifications` directly with `finance.invoice.paid` event type so Comms Hub fires payment-received notifications. RPC handles DB consequences (commission gate, credit) atomically — no double-processing risk.

### Payload contract (`sales.booking.confirmed`)
`BookingService` emits `tenant_id`, `booking_id`, `account_id`, `total_value`, `currency_code`, `booking_mode`, `proposal_id`. `parseBookingSnapshotForCommission` builds a `BookingForCommission` when those fields validate; `CommissionService.calculateCommission` skips `getBookingForCommission` call when snapshot is valid.

### Outbound events emitted
`finance.invoice.created`, `finance.invoice.paid`, `finance.invoice.voided`, `finance.invoice.overdue`, `finance.invoice.amended`, `finance.commission.voided`, `sales.payment.received`, `sales.invoice.overdue`

## Verification (P3-F11)

Run from repo root:

- `pnpm typecheck`
- `pnpm exec vitest run tests/unit/finance`
- `rg "getOohSalesSchema" src/finance/services` → **0** (Sales access via `financeSalesReadAdapter` only).
- `rg "getOohSalesSchema" src/finance/adapters/financeSalesReadAdapter.ts` → **1** (expected).
