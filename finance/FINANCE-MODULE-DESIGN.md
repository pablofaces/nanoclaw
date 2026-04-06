# OOH OS — Finance Module Design
# Version: 1.0 | April 2026
# Based on: Platform financial discovery @ main/30394db51
# Purpose: Design authority for P3-02b sprint and Phase 4 Finance sprints.
#          Read this before writing any Finance sprint file.

---

## MODULE PURPOSE

Finance is the cash layer beneath every commercial module.
It does not replace the financial logic in Sales, CMMS, or Ever-boarding.
It owns the consequence of commercial events — the invoice, the payment,
the commission release, the credit limit enforcement, the tax calculation.

Design principle:
  Sales creates the commercial event (booking confirmed).
  Finance executes the financial consequence (generate invoice,
  track payment, release commission when paid, flag overdue).

This mirrors the existing Sales/CMS split exactly:
  Sales records commercial intent.
  CMS executes delivery.
  Finance executes the cash cycle.

---

## DISCOVERY FINDINGS THAT CHANGE THE DESIGN

### Finding 1 — Stripe schema exists, Stripe API does not
stripe_customer_id, stripe_subscription_id, stripe_payment_intent_id
exist in the remote_schema migration across multiple tables.
Zero Stripe API calls anywhere. Zero Stripe env vars in .env.example.
→ Finance implements Stripe against an existing data model.
  This is wiring, not designing from scratch.

### Finding 2 — Five portal payment tables are orphaned
portal_payments, portal_scheduled_payments, portal_transactions,
portal_transaction_documents, billing_events — full schema, zero service code.
→ Finance writes services against these existing tables.
  Do not create new portal financial tables — use what exists.

### Finding 3 — CMMS has richer financial infrastructure than expected
CostTrackingEngine, CapitalPlanningService, EnergyManagementService,
depreciation columns, landlord payments, cost centres, utility billing.
→ Finance does not rebuild CMMS financial logic.
  Finance subscribes to CMMS financial events and aggregates them.
  Frame profitability = Finance aggregation, not CMMS calculation.

### Finding 4 — Dual credit system
Ever-boarding: credit_applications, credit_agreements (onboarding UX)
src/services/: creditDecisionService.ts, creditGatedOperationsService.ts
Sales: check_credit_limit RPC
public: brand_commission_rates (duplicates ooh_sales.sales_commission_setting)
→ Consolidate: credit decision logic → Finance
  Credit application UX stays in Ever-boarding
  brand_commission_rates → deleted, consolidated into sales_commission_setting
  check_credit_limit RPC stays but calls Finance service

### Finding 5 — FinanceCommercialKnowledgeAgent Malta violation
Agent system prompt references "Malta VAT regulations" specifically.
→ Fix in P3-F01: update prompt to reference tenant's configured tax jurisdiction.

### Finding 6 — Missing EventBus events (documented but never emitted)
sales.payment.received — documented in CLAUDE.md §18.1, not implemented
sales.invoice.overdue — documented in CLAUDE.md §16.14, not implemented
→ Finance emits both of these correctly.

---

## OPEN QUESTIONS — RESOLVED

```
1. Invoice sequential numbering
   → Create finance.next_invoice_number RPC (tenant-scoped atomic sequence).
     Does not share the Sales RPC.

2. Stripe customer identity
   → stripe_customer_id on finance_credit_account (one per client account).
     Self-serve advertisers get stripe_customer_id on their auth profile.

3. Commission for self-serve bookings
   → No commission on self-serve.
     finance_commission.self_serve BOOLEAN to distinguish.

4. Multi-currency
   → Phase 3: each invoice in a single currency, no conversion.
     Operators configure base currency in tenant_business_rules.

5. Credit note numbering
   → Same sequence as invoices. Prefix CN- for credit notes, INV- for invoices.
```

---

## WHAT STAYS IN ORIGINATING MODULES

```
Sales:
  Pricing engine (11-step) — stays in Sales
  Rate cards, rates, seasons, discounts — stays in Sales
  Proposal and booking financial fields — stays in Sales
  Programmatic transaction logging — stays in Sales
  sales_invoice CREATION trigger — Sales calls Finance.createInvoice()
  sales_commission CREATION trigger — Sales calls Finance.calculateCommission()

CMMS:
  CostTrackingEngine — stays in CMMS, emits finance events
  CapitalPlanningService — stays in CMMS, publishes to Finance
  LandlordPaymentsTab UI — stays in CMMS (operational ownership)
  Landlord payment EXECUTION — Finance processes payment
  Asset depreciation COLUMNS — stay in CMMS
  Depreciation SCHEDULER — Finance cron recalculates periodically
  Utility billing CONFIG — stays in CMMS
  Utility cost ACCOUNTING — Finance records ledger entries

Ever-boarding:
  Credit application UI and onboarding flow — stays in Ever-boarding
  credit_applications, credit_agreements tables — stays in Ever-boarding
  Credit application Edge Functions — stay in Ever-boarding
  Credit DECISION logic — migrates to Finance.CreditService
  Credit LIMIT management — migrates to Finance.CreditService

Audience:
  CPM calculations, impression pricing — stays in Audience
  These are pricing inputs, not financial operations

Analytics:
  Financial materialised views — stay in Analytics
  Analytics consumes Finance module data via EventBus or direct read
```

---

## FINANCE MODULE SCHEMA

### Schema: ooh_finance

All new Finance tables go in ooh_finance schema.
Existing orphaned portal tables (portal_payments etc) stay in public
but Finance services write against them.

```sql
-- ─────────────────────────────────────────────
-- CORE INVOICE AND PAYMENT
-- ─────────────────────────────────────────────

CREATE TABLE ooh_finance.finance_invoice (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL,
  invoice_number          TEXT NOT NULL, -- sequential per tenant via RPC
  invoice_type            TEXT NOT NULL CHECK (invoice_type IN (
                            'booking','subscription','commission_advance',
                            'credit_note','adjustment','marketplace_payout')),
  status                  TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
                            'draft','issued','paid','partially_paid',
                            'overdue','void','written_off','disputed')),
  -- Financial amounts
  subtotal                NUMERIC(12,2) NOT NULL,
  tax_amount              NUMERIC(12,2) NOT NULL DEFAULT 0,
  total                   NUMERIC(12,2) NOT NULL,
  paid_amount             NUMERIC(12,2) NOT NULL DEFAULT 0,
  outstanding_amount      NUMERIC(12,2) GENERATED ALWAYS AS
                            (total - paid_amount) STORED,
  currency_code           CHAR(3) NOT NULL,
  -- Tax detail
  tax_rate_pct            NUMERIC(5,2),
  tax_code                TEXT, -- VAT, GST, SALES_TAX, ZERO_RATED, EXEMPT
  tax_jurisdiction        TEXT, -- MT, GB, AE, AU etc
  -- Relationships
  booking_id              UUID REFERENCES ooh_sales.sales_booking(id),
  account_id              UUID REFERENCES ooh_sales.sales_account(id),
  subscription_id         UUID,
  -- Provider references
  stripe_payment_intent_id TEXT,
  stripe_invoice_id        TEXT,
  -- Dates
  issued_at               TIMESTAMPTZ,
  due_at                  TIMESTAMPTZ,
  paid_at                 TIMESTAMPTZ,
  overdue_at              TIMESTAMPTZ,
  -- Document
  pdf_url                 TEXT,
  pdf_generated_at        TIMESTAMPTZ,
  -- Metadata
  notes                   TEXT,
  created_by              UUID REFERENCES public.profiles(id),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, invoice_number)
);

CREATE TABLE ooh_finance.finance_invoice_line (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id              UUID NOT NULL REFERENCES ooh_finance.finance_invoice(id),
  tenant_id               UUID NOT NULL,
  line_type               TEXT NOT NULL CHECK (line_type IN (
                            'booking_schedule','programmatic_impression',
                            'subscription_period','agent_pro_period',
                            'credit_consumed','adjustment','discount')),
  description             TEXT NOT NULL,
  quantity                NUMERIC(10,4) NOT NULL DEFAULT 1,
  unit_price              NUMERIC(12,2) NOT NULL,
  subtotal                NUMERIC(12,2) NOT NULL,
  tax_amount              NUMERIC(12,2) NOT NULL DEFAULT 0,
  total                   NUMERIC(12,2) NOT NULL,
  currency_code           CHAR(3) NOT NULL,
  booking_schedule_id     UUID,
  frame_id                UUID REFERENCES ooh_sales.sales_frame(id),
  period_start            DATE,
  period_end              DATE,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ooh_finance.finance_payment (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL,
  invoice_id              UUID NOT NULL REFERENCES ooh_finance.finance_invoice(id),
  amount                  NUMERIC(12,2) NOT NULL,
  currency_code           CHAR(3) NOT NULL,
  payment_method          TEXT NOT NULL CHECK (payment_method IN (
                            'card','sepa_debit','bank_transfer',
                            'direct_debit','manual','credit_note')),
  payment_provider        TEXT CHECK (payment_provider IN (
                            'stripe','gocardless','manual','internal')),
  provider_transaction_id TEXT,
  provider_reference      TEXT,
  status                  TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                            'pending','confirmed','failed',
                            'refunded','partially_refunded','disputed')),
  paid_at                 TIMESTAMPTZ,
  reconciled_at           TIMESTAMPTZ,
  reconciled_by           UUID REFERENCES public.profiles(id),
  failure_reason          TEXT,
  refund_amount           NUMERIC(12,2),
  refunded_at             TIMESTAMPTZ,
  notes                   TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────
-- COMMISSION
-- ─────────────────────────────────────────────

CREATE TABLE ooh_finance.finance_commission (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL,
  booking_id              UUID NOT NULL REFERENCES ooh_sales.sales_booking(id),
  invoice_id              UUID REFERENCES ooh_finance.finance_invoice(id),
  commission_type         TEXT NOT NULL CHECK (commission_type IN (
                            'rep','agency','holding_company','referral')),
  rep_id                  UUID REFERENCES public.profiles(id),
  agency_id               UUID REFERENCES ooh_sales.sales_account(id),
  basis_amount            NUMERIC(12,2) NOT NULL,
  rate_pct                NUMERIC(5,2) NOT NULL,
  commission_amount       NUMERIC(12,2) NOT NULL,
  currency_code           CHAR(3) NOT NULL,
  self_serve              BOOLEAN NOT NULL DEFAULT false,
  status                  TEXT NOT NULL DEFAULT 'calculated' CHECK (status IN (
                            'calculated','approved','payable','paid','void','disputed')),
  payment_gate_invoice_id UUID REFERENCES ooh_finance.finance_invoice(id),
  gate_cleared_at         TIMESTAMPTZ,
  gate_cleared_by         TEXT DEFAULT 'system',
  calculated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at             TIMESTAMPTZ,
  approved_by             UUID REFERENCES public.profiles(id),
  paid_at                 TIMESTAMPTZ,
  payment_reference       TEXT,
  notes                   TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────
-- CREDIT MANAGEMENT
-- ─────────────────────────────────────────────

CREATE TABLE ooh_finance.finance_credit_account (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL,
  account_id              UUID NOT NULL REFERENCES ooh_sales.sales_account(id),
  credit_limit            NUMERIC(12,2) NOT NULL DEFAULT 0,
  credit_utilised         NUMERIC(12,2) NOT NULL DEFAULT 0,
  credit_available        NUMERIC(12,2) GENERATED ALWAYS AS
                            (credit_limit - credit_utilised) STORED,
  currency_code           CHAR(3) NOT NULL,
  payment_terms_days      INTEGER NOT NULL DEFAULT 30,
  credit_status           TEXT NOT NULL DEFAULT 'pending' CHECK (credit_status IN (
                            'pending','approved','suspended','declined')),
  risk_grade              TEXT CHECK (risk_grade IN ('A','B','C','D','UNRATED')),
  stripe_customer_id      TEXT,
  last_reviewed_at        TIMESTAMPTZ,
  next_review_at          TIMESTAMPTZ,
  credit_agreement_id     UUID,
  notes                   TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, account_id)
);

CREATE TABLE ooh_finance.finance_credit_ledger (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL,
  transaction_type        TEXT NOT NULL CHECK (transaction_type IN (
                            'purchase','consumption','expiry',
                            'refund','monthly_included','adjustment')),
  credits_delta           INTEGER NOT NULL,
  balance_after           INTEGER NOT NULL,
  description             TEXT NOT NULL,
  related_output_type     TEXT,
  stripe_charge_id        TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────
-- TAX CONFIGURATION
-- ─────────────────────────────────────────────

CREATE TABLE ooh_finance.finance_tax_config (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL,
  market_id               UUID,
  tax_type                TEXT NOT NULL CHECK (tax_type IN (
                            'vat','gst','sales_tax','none')),
  rate_pct                NUMERIC(5,2) NOT NULL,
  tax_code                TEXT NOT NULL,
  applies_to              TEXT NOT NULL DEFAULT 'all' CHECK (applies_to IN (
                            'subscription','booking','marketplace','all')),
  is_reverse_charge       BOOLEAN NOT NULL DEFAULT false,
  is_zero_rated           BOOLEAN NOT NULL DEFAULT false,
  is_exempt               BOOLEAN NOT NULL DEFAULT false,
  tax_number_required     BOOLEAN NOT NULL DEFAULT false,
  effective_from          DATE NOT NULL,
  effective_to            DATE,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────
-- SUBSCRIPTION BILLING
-- ─────────────────────────────────────────────

CREATE TABLE ooh_finance.finance_subscription_invoice (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL,
  subscription_id         UUID NOT NULL,
  period_start            DATE NOT NULL,
  period_end              DATE NOT NULL,
  face_count              INTEGER NOT NULL,
  tier                    TEXT NOT NULL,
  base_rate_per_face      NUMERIC(8,4) NOT NULL,
  base_amount             NUMERIC(12,2) NOT NULL,
  agent_pro_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,
  credits_amount          NUMERIC(12,2) NOT NULL DEFAULT 0,
  overage_amount          NUMERIC(12,2) NOT NULL DEFAULT 0,
  total                   NUMERIC(12,2) NOT NULL,
  currency_code           CHAR(3) NOT NULL,
  invoice_id              UUID REFERENCES ooh_finance.finance_invoice(id),
  stripe_invoice_id       TEXT,
  status                  TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
                            'draft','issued','paid','void')),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────
-- RECONCILIATION
-- ─────────────────────────────────────────────

CREATE TABLE ooh_finance.finance_reconciliation_item (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL,
  source                  TEXT NOT NULL CHECK (source IN (
                            'stripe_webhook','bank_feed','manual','gocardless')),
  provider_reference      TEXT NOT NULL,
  amount                  NUMERIC(12,2) NOT NULL,
  currency_code           CHAR(3) NOT NULL,
  received_at             TIMESTAMPTZ NOT NULL,
  matched_invoice_id      UUID REFERENCES ooh_finance.finance_invoice(id),
  matched_payment_id      UUID REFERENCES ooh_finance.finance_payment(id),
  match_status            TEXT NOT NULL DEFAULT 'unmatched' CHECK (match_status IN (
                            'matched','unmatched','partial','disputed','written_off')),
  match_confidence        NUMERIC(3,2),
  matched_at              TIMESTAMPTZ,
  matched_by              UUID REFERENCES public.profiles(id),
  notes                   TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## SERVICES ARCHITECTURE

### src/finance/services/

```
InvoiceService.ts             MIGRATE + EXTEND from src/sales/src/services/
CommissionService.ts          MIGRATE + EXTEND from src/sales/src/services/
CreditService.ts              MIGRATE from src/services/creditDecisionService.ts
                              + creditGatedOperationsService.ts
PaymentService.ts             NEW — Stripe + Manual
ReconciliationService.ts      NEW — bank feed matching
TaxService.ts                 NEW — multi-market VAT engine
DunningService.ts             NEW — overdue detection + reminder sequence
SubscriptionBillingService.ts NEW — operator subscription invoicing
```

### src/finance/ports/
```
IPaymentProvider.ts     — interface for Stripe, GoCardless, Manual
IAccountingExport.ts    — interface for Xero, QuickBooks (Phase 4)
```

### src/finance/adapters/
```
StripeAdapter.ts        — implements IPaymentProvider
ManualPaymentAdapter.ts — implements IPaymentProvider
```

---

## EVENTBUS EVENTS

### Finance emits:
```
finance.invoice.created        → Comms Hub: send invoice email to client
finance.invoice.paid           → CommissionService: release commission gate
                               → CreditService: reduce credit utilisation
finance.invoice.overdue        → DunningService: start dunning sequence
finance.invoice.voided         → CommissionService: void related commission
finance.invoice.written_off    → CreditService: suspend account credit
finance.commission.released    → Comms Hub: notify rep commission payable
finance.commission.paid        → Comms Hub: notify rep payment processed
finance.payment.confirmed      → InvoiceService: mark invoice paid
finance.payment.failed         → Comms Hub: alert ops, alert client
finance.credits.low            → Comms Hub: alert operator (< 50 credits)
finance.credits.exhausted      → disable premium output generation
finance.subscription.invoice   → Comms Hub: send subscription invoice
finance.tax.report_ready       → DMS: store tax report document
```

### Finance subscribes to:
```
sales.booking.confirmed        → create booking invoice (if auto-invoicing on)
sales.booking.cancelled        → void invoice, void commission
sales.booking.financials_amended → update invoice, recalculate commission
platform.tenant.created        → create default tax config for tenant market
platform.subscription.renewed  → generate subscription invoice
```

---

## MIGRATION PLAN (Phase 3 — P3-02b)

```
Step 1:  Create ooh_finance schema
Step 2:  Create all Phase 3 tables
Step 3:  Migrate sales_invoice → finance_invoice
         (keep sales_invoice as VIEW for transition)
Step 4:  Migrate sales_commission → finance_commission
         (keep sales_commission as VIEW for transition)
Step 5:  Wire sales_invoice creation → Finance.InvoiceService
Step 6:  Wire commission payment gate on finance.invoice.paid
Step 7:  Update portal_payments service layer
Step 8:  Create Stripe webhook handler Edge Function
Step 9:  Create dunning cron (daily)
Step 10: Create subscription billing cron (monthly)
```

---

## PORTAL FINANCIAL PAGES

Current: FinancialsPage.tsx, MoneyPage.tsx, BillingPage.tsx — fragmented, read orphaned tables.

Finance consolidates to:
  UnifiedFinancialsPage.tsx
    Tab 1 — Invoices: list, status, due date, pay button
    Tab 2 — Payments: history, Stripe payment form
    Tab 3 — Credits: balance, purchase, consumption history
    Tab 4 — Statements: monthly downloadable statements

---

## FINANCE DASHBOARD (ops-facing)

```
src/finance/pages/FinanceDashboardPage.tsx  — overview, receivables, commission liability
src/finance/pages/InvoicesPage.tsx          — full invoice management
src/finance/pages/ReconciliationPage.tsx    — unmatched payments, manual match
src/finance/pages/CommissionsPage.tsx       — approval workflow, payment processing
src/finance/pages/TaxPage.tsx               — tax config, VAT return data
```

---

## DEFERRED TO PHASE 4

```
CMMS financial integration (maintenance cost, asset register, energy)
Frame profitability report
Depreciation scheduler
Accounting GL export (Xero, QuickBooks)
GoCardless direct debit
Multi-currency exchange rate management
Financial year-end close
Revenue recognition
AssetRegisterPage.tsx
```

---
# END OF FINANCE MODULE DESIGN v1.0
# Sprint file: nanoclaw/finance/sprints/P3-02b-finance-core.md
