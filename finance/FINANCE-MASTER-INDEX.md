# Finance module — master index

**Design authority:** [FINANCE-MODULE-DESIGN.md](./FINANCE-MODULE-DESIGN.md)  
**Platform context:** CLAUDE.md Section 21 (Finance module)  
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
| Ops UI | `/finance/*` (super_admin, platform_admin) |
| Client UI | `/portal/financials` |
| Unit tests | `tests/unit/finance/` — 6 files |

## Key files

| Path | Role |
|------|------|
| `src/lib/oohFinanceClient.ts` | `getOohFinanceSchema()` |
| `src/finance/services/*.ts` | Domain services |
| `src/finance/events/registerFinanceEventHandlers.ts` | EventBus wiring |
| `supabase/migrations/20260411*.sql` | RPCs, crons, portal, credit bridge |

## EventBus (Finance)

- Inbound: `sales.booking.confirmed`, `platform.tenant.created`
- Outbound: `finance.*` (payments, commissions, invoices — see design doc)

## Verification (P3-F11)

Run from repo root:

- `pnpm typecheck`
- `pnpm exec vitest run tests/unit/finance`
- `rg "getOohSalesSchema" src/finance/services` — **CommissionService** and **InvoiceService** still import the Sales read helper (booking/schedule context); target zero after a dedicated read port or payload-only wiring (see CLAUDE.md §21 transition note).
