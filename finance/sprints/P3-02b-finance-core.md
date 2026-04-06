# OOH OS Finance Module — Phase 3 Autonomous Build
# Design authority: nanoclaw/finance/FINANCE-MODULE-DESIGN.md (read first)
# Base: main @ 033879bdf | Sales Phase 2 complete | T2-onboard complete
# Load: CLAUDE.md + nanoclaw/SALES-MASTER-INDEX.md + nanoclaw/finance/FINANCE-MODULE-DESIGN.md + this file
# Cursor: run start to finish without stopping.

---

## EXECUTION RULES

```
1. Read each task. Check the SKIP IF condition first.
   If true — print "SKIP: {task-id} already done" and move on immediately.
2. Never ask for confirmation between tasks or sprints.
3. Never stop for a typecheck failure — fix it inline and continue.
4. pnpm typecheck after every file you create or modify.
5. pnpm exec vitest run at the end of each sprint.
   If a test fails — fix it before moving to the next sprint.
6. git add -A && git commit at the end of each sprint using the message specified.
7. When all sprints complete — run the FINAL VERIFICATION BLOCK.
```

---

## SPRINT MAP

```
P3-F01  Schema + migrations           ~1 day   ooh_finance schema, all Phase 3 tables
P3-F02  InvoiceService migration      ~1 day   Migrate + extend from Sales
P3-F03  CommissionService migration   ~1 day   Migrate + payment gate
P3-F04  PaymentService + Stripe       ~2 days  Stripe integration, webhook handler
P3-F05  TaxService + CreditService    ~1 day   Multi-market tax, credit consolidation
P3-F06  DunningService + Sub billing  ~1 day   Overdue detection, subscription invoicing
P3-F07  EventBus wiring               ~1 day   All emits + subscriptions
P3-F08  Finance Dashboard pages       ~1 day   Ops-facing finance UI
P3-F09  Portal pages consolidation    ~1 day   UnifiedFinancialsPage
P3-F10  Tests                         ~1 day   All new services
P3-F11  CLAUDE.md v8.0 + final audit  ~half day Ground truth sync
```

---
---

# SPRINT P3-F01 — Schema + Migrations
# Goal: ooh_finance schema exists with all Phase 3 tables. RLS enforced.
# Commit: "feat(finance): P3-F01 — ooh_finance schema and Phase 3 tables [P3-F01]"

---

## P3-F01-T01 — Create ooh_finance schema and tables

SKIP IF: ooh_finance schema already exists in supabase/migrations/.

File to create: supabase/migrations/20260407000010_ooh_finance_schema.sql

Create the ooh_finance schema.
Create all tables from nanoclaw/finance/FINANCE-MODULE-DESIGN.md exactly as specified:
  finance_invoice
  finance_invoice_line
  finance_payment
  finance_commission
  finance_credit_account
  finance_credit_ledger
  finance_tax_config
  finance_subscription_invoice
  finance_reconciliation_item

After each CREATE TABLE, apply RLS following the ooh_sales pattern:
  ALTER TABLE ooh_finance.{table} ENABLE ROW LEVEL SECURITY;

  CREATE POLICY "tenant_isolation" ON ooh_finance.{table}
    FOR ALL TO authenticated
    USING (tenant_id = get_user_platform_tenant_id());

  CREATE POLICY "service_role_all" ON ooh_finance.{table}
    FOR ALL TO service_role USING (true) WITH CHECK (true);

---

## P3-F01-T02 — next_invoice_number RPC

SKIP IF: a function finance.next_invoice_number or public.next_finance_invoice_number exists.

File: supabase/migrations/20260407000011_finance_invoice_number_rpc.sql

Create: public.next_finance_invoice_number(p_tenant_id uuid, p_prefix text DEFAULT 'INV-')

Pattern: atomic, uses a sequence per tenant stored in a small counter table
or uses a SELECT ... FOR UPDATE approach on a finance_invoice_counter table.

  CREATE TABLE IF NOT EXISTS ooh_finance.finance_invoice_counter (
    tenant_id   UUID PRIMARY KEY,
    last_number INTEGER NOT NULL DEFAULT 0
  );

  CREATE OR REPLACE FUNCTION public.next_finance_invoice_number(
    p_tenant_id uuid,
    p_prefix    text DEFAULT 'INV-'
  ) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE v_next INTEGER;
  BEGIN
    INSERT INTO ooh_finance.finance_invoice_counter (tenant_id, last_number)
    VALUES (p_tenant_id, 1)
    ON CONFLICT (tenant_id) DO UPDATE
      SET last_number = finance_invoice_counter.last_number + 1
    RETURNING last_number INTO v_next;
    RETURN p_prefix || LPAD(v_next::text, 6, '0');
  END;
  $$;

  GRANT EXECUTE ON FUNCTION public.next_finance_invoice_number(uuid, text)
    TO authenticated, service_role;

---

## P3-F01-T03 — Transition views (backwards compatibility)

SKIP IF: views ooh_sales.sales_invoice_v or ooh_finance.sales_invoice_compat exist.

After migration, Sales code still references ooh_sales.sales_invoice directly.
Create a compatibility view so Sales queries continue to work during the transition:

File: supabase/migrations/20260407000012_finance_transition_views.sql

  CREATE OR REPLACE VIEW ooh_sales.sales_invoice_v AS
    SELECT
      fi.id,
      fi.tenant_id,
      fi.booking_id,
      fi.invoice_number,
      fi.status,
      fi.subtotal,
      fi.tax_amount,
      fi.total,
      fi.paid_amount,
      fi.currency_code,
      fi.issued_at,
      fi.due_at,
      fi.paid_at,
      fi.pdf_url,
      fi.notes,
      fi.created_at,
      fi.updated_at
    FROM ooh_finance.finance_invoice fi
    WHERE fi.invoice_type = 'booking';

Note: existing sales_invoice table stays in place until CLAUDE.md §16 sync in P3-F11.
The view is additive — it does not remove any existing tables.

---

## P3-F01-T04 — Fix FinanceCommercialKnowledgeAgent Malta violation

SKIP IF: the agent prompt does not reference "Malta" or "Malta VAT" specifically.

Search: grep -rn "Malta VAT\|Malta tax\|18%" src/ supabase/functions/
For each match in an agent system prompt or prompt file:
  Replace "Malta VAT regulations" with:
    "the tax jurisdiction configured for the operator's market
     (see tenant finance_tax_config for applicable rate and jurisdiction)"
  Replace any hardcoded "18%" tax rate with:
    "the rate configured in finance_tax_config for this tenant's market"

---

## P3-F01 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] ooh_finance schema exists in migrations
[ ] All 9 tables created with RLS enabled
[ ] next_finance_invoice_number RPC created
[ ] sales_invoice_v view created
[ ] Malta agent violation fixed
```

```
git add -A
git commit -m "feat(finance): P3-F01 — ooh_finance schema and Phase 3 tables [P3-F01]"
```

---
---

# SPRINT P3-F02 — InvoiceService Migration
# Goal: Finance owns the invoice lifecycle. Sales calls Finance.
# Commit: "feat(finance): P3-F02 — InvoiceService migration and extension [P3-F02]"

---

## P3-F02-T01 — Create src/finance/ module structure

SKIP IF: src/finance/ directory already exists.

Create:
  src/finance/services/
  src/finance/ports/
  src/finance/adapters/
  src/finance/hooks/
  src/finance/pages/
  src/finance/types/
  src/finance/index.ts (barrel export)

Create src/finance/types/index.ts with TypeScript types matching all ooh_finance tables:
  FinanceInvoice, FinanceInvoiceLine, FinancePayment, FinanceCommission,
  FinanceCreditAccount, FinanceCreditLedger, FinanceTaxConfig,
  FinanceSubscriptionInvoice, FinanceReconciliationItem

---

## P3-F02-T02 — InvoiceService (finance)

SKIP IF: src/finance/services/InvoiceService.ts exists.

File: src/finance/services/InvoiceService.ts

Read src/sales/src/services/InvoiceService.ts in full before writing.
Migrate ALL existing methods into the Finance version.
Extend with the full lifecycle methods from the design doc.

Methods to implement:

createInvoice(params):
  Calls next_finance_invoice_number RPC for invoice_number.
  Calculates tax via TaxService (create TaxService stub if not yet written).
  INSERTs finance_invoice + finance_invoice_line rows.
  Does NOT emit EventBus here — caller is responsible (avoids double-emit).

generateBookingInvoice(bookingId, tenantId):
  Reads booking + schedule from ooh_sales.
  Builds line items: one per sales_booking_schedule row.
  Description: "{frame_name} — {posting_start} to {posting_end}".
  Calls createInvoice().
  Emits finance.invoice.created via non-fatal wrapper.

issueInvoice(invoiceId, tenantId):
  status: 'draft' → 'issued'.
  Sets issued_at, calculates due_at from tenant payment_terms_days.
  Emits finance.invoice.created (if not already emitted at creation).

markPaid(invoiceId, paymentId, tenantId):
  Updates paid_amount += payment.amount.
  If paid_amount >= total: status → 'paid', paid_at = now().
  Else: status → 'partially_paid'.
  Emits finance.invoice.paid.
  Emits sales.payment.received (the undocumented event from Finding 6).

voidInvoice(invoiceId, reason, tenantId):
  status → 'void'.
  If any confirmed payments exist: calls createCreditNote().
  Emits finance.invoice.voided.

createCreditNote(originalInvoiceId, tenantId):
  Calls createInvoice() with invoice_type='credit_note'.
  invoice_number uses prefix 'CN-'.
  Line items: negated copies of original invoice lines.

checkOverdue(tenantId):
  Finds issued invoices WHERE due_at < now() AND status NOT IN ('paid','void').
  Updates status → 'overdue', overdue_at = now().
  Emits finance.invoice.overdue for each.

generateSubscriptionInvoice(tenantId, period):
  Reads platform_subscriptions for tier + face_count.
  Builds subscription line items.
  Calls createInvoice() with invoice_type='subscription'.
  Creates finance_subscription_invoice row.

getInvoicesByBooking(bookingId, tenantId):
  Returns finance_invoice rows for a booking.

---

## P3-F02-T03 — Wire Sales to call Finance InvoiceService

SKIP IF: src/sales/src/services/InvoiceService.ts already imports from src/finance/.

Read src/sales/src/services/InvoiceService.ts.

The Sales service should delegate to Finance:
  import { InvoiceService as FinanceInvoiceService } from '@/finance/services/InvoiceService'

  // In generateInvoice() / ensureInvoiceForBooking():
  // Delegate to Finance.InvoiceService.generateBookingInvoice()
  // Keep the Sales method signature for backwards compatibility
  // but the implementation calls Finance

If this creates circular dependency issues:
  Use EventBus instead: Sales emits 'sales.invoice.generate_requested'
  Finance subscribes and generates the invoice.
  Document this in the method comment.

---

## P3-F02 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] src/finance/ module structure created
[ ] FinanceInvoice TypeScript types defined
[ ] Finance InvoiceService implements all 8 methods
[ ] Sales InvoiceService delegates to Finance
[ ] finance.invoice.created emitted on generateBookingInvoice
[ ] sales.payment.received emitted on markPaid (Finding 6 fixed)
```

```
git add -A
git commit -m "feat(finance): P3-F02 — InvoiceService migration and extension [P3-F02]"
```

---
---

# SPRINT P3-F03 — CommissionService Migration
# Goal: Finance owns commission lifecycle. Payment gate enforced.
# Commit: "feat(finance): P3-F03 — CommissionService with payment gate [P3-F03]"

---

## P3-F03-T01 — CommissionService (finance)

SKIP IF: src/finance/services/CommissionService.ts exists.

File: src/finance/services/CommissionService.ts

Read src/sales/src/services/CommissionService.ts in full before writing.
Migrate all existing methods. Add payment gate.

Methods:

calculateCommission(bookingId, tenantId):
  Reads booking.total_value as basis_amount.
  Resolves rep rate:
    1. sales_commission_setting for rep (read existing CommissionService logic)
    2. tenant_business_rules.commission_rules.default_rep_commission_pct
  Resolves agency rate:
    1. sales_commercial_agreement.base_discount_pct
    2. sales_agency_relationship.commission_pct
  If booking is self_serve (no rep assigned): skip commission creation.
  INSERTs finance_commission rows (status='calculated').
  Sets payment_gate_invoice_id to the booking's invoice id.
  Does NOT insert into ooh_sales.sales_commission — Finance is the source of truth.

releaseCommission(invoiceId, tenantId):
  Called by finance.invoice.paid EventBus subscriber.
  Finds finance_commission WHERE payment_gate_invoice_id = invoiceId
    AND status = 'calculated'.
  Updates status → 'payable', gate_cleared_at = now().
  Emits finance.commission.released for each.

approveForPayment(commissionId, approvedBy, tenantId):
  'payable' → 'approved'.
  Sets approved_at, approved_by.

markPaid(commissionId, paymentReference, tenantId):
  'approved' → 'paid'.
  Sets paid_at, payment_reference.
  Emits finance.commission.paid.

voidCommission(commissionId, reason, tenantId):
  Any status → 'void'.
  If status was 'payable' or 'approved': emit finance.commission.voided.

listForTenant(tenantId, filters?):
  Returns finance_commission rows with optional status filter.

getRepEarnings(repId, tenantId, period?):
  Returns finance_commission rows for a rep in a period.
  Grouped by status: calculated, payable, approved, paid.

---

## P3-F03-T02 — Wire Sales booking confirmation to commission calculation

SKIP IF: sales.booking.confirmed EventBus subscriber exists in Finance.

The subscriber will be created in P3-F07 (EventBus wiring).
For now: add a comment in CommissionService.calculateCommission():
  // Called by: EventBus subscriber on sales.booking.confirmed
  // Do not call directly from Sales — route through EventBus

---

## P3-F03 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] Finance CommissionService implements all 7 methods
[ ] Payment gate: commission is 'calculated' until invoice is paid
[ ] releaseCommission correctly transitions 'calculated' → 'payable'
[ ] self_serve bookings do not generate commission records
```

```
git add -A
git commit -m "feat(finance): P3-F03 — CommissionService with payment gate [P3-F03]"
```

---
---

# SPRINT P3-F04 — PaymentService + Stripe Integration
# Goal: Stripe PaymentIntents wired. Webhook handler live. Manual payments work.
# Commit: "feat(finance): P3-F04 — PaymentService, Stripe adapter, webhook handler [P3-F04]"

---

## P3-F04-T01 — IPaymentProvider port

SKIP IF: src/finance/ports/IPaymentProvider.ts exists.

File: src/finance/ports/IPaymentProvider.ts

```typescript
export interface IPaymentProvider {
  initiatePayment(params: InitiatePaymentParams): Promise<PaymentIntent>
  confirmPayment(providerRef: string): Promise<PaymentConfirmation>
  refundPayment(providerRef: string, amount: number): Promise<void>
  getCustomerId(tenantId: string, accountId: string): Promise<string>
  createCustomer(tenantId: string, accountId: string, email: string): Promise<string>
}
```

---

## P3-F04-T02 — StripeAdapter

SKIP IF: src/finance/adapters/StripeAdapter.ts exists.

File: src/finance/adapters/StripeAdapter.ts

Implements IPaymentProvider using Stripe API.
Read .env.example for existing Stripe env var names.
If none exist — use: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET.
Add these to .env.example with placeholder values and comments.

Methods:
  initiatePayment(): Creates Stripe PaymentIntent.
    amount in cents (multiply NUMERIC(12,2) by 100).
    metadata: { invoice_id, tenant_id, account_id }.
    Returns { paymentIntentId, clientSecret }.

  confirmPayment(): Retrieves PaymentIntent from Stripe, returns status.

  refundPayment(): Creates Stripe Refund for the PaymentIntent.

  getCustomerId(): Reads stripe_customer_id from finance_credit_account.
    Calls createCustomer() if null.

  createCustomer(): Creates Stripe Customer.
    Writes stripe_customer_id back to finance_credit_account.

---

## P3-F04-T03 — ManualPaymentAdapter

SKIP IF: src/finance/adapters/ManualPaymentAdapter.ts exists.

File: src/finance/adapters/ManualPaymentAdapter.ts

Implements IPaymentProvider for bank transfers, cheques.
  initiatePayment(): Creates finance_payment with status='pending'.
    Returns a reference number (not a Stripe client secret).
  confirmPayment(): Updates finance_payment status='confirmed'.
  refundPayment(): Creates a new finance_payment with negative amount.
  getCustomerId(): Returns accountId (manual has no customer registry).
  createCustomer(): No-op, returns accountId.

---

## P3-F04-T04 — PaymentService

SKIP IF: src/finance/services/PaymentService.ts exists.

File: src/finance/services/PaymentService.ts

Methods:

initiatePayment(params: { invoiceId, tenantId, amount, currency, method, accountId }):
  Resolves provider: 'card' | 'sepa_debit' → StripeAdapter.
  'bank_transfer' | 'manual' → ManualPaymentAdapter.
  Calls adapter.initiatePayment().
  Creates finance_payment row with status='pending'.
  Returns { paymentIntentId, clientSecret } for Stripe,
    { reference } for manual.

confirmPayment(providerRef, tenantId):
  Finds finance_payment by provider_transaction_id.
  Updates status='confirmed', paid_at = now().
  Calls InvoiceService.markPaid(invoiceId, paymentId, tenantId).
  Updates portal_payments row if one exists for this invoice.
  Emits finance.payment.confirmed.

handlePaymentFailed(providerRef, reason, tenantId):
  Finds finance_payment.
  Updates status='failed', failure_reason = reason.
  Emits finance.payment.failed.

recordManualPayment(params: { invoiceId, amount, method, reference, paidAt, tenantId }):
  Creates finance_reconciliation_item (unmatched).
  Calls ManualPaymentAdapter.initiatePayment() then confirmPayment().

---

## P3-F04-T05 — Stripe webhook Edge Function

SKIP IF: supabase/functions/finance-stripe-webhook/ exists.

File: supabase/functions/finance-stripe-webhook/index.ts

Handles these Stripe webhook events:
  payment_intent.succeeded:
    Calls PaymentService.confirmPayment(paymentIntentId, tenantId)
    tenantId extracted from PaymentIntent.metadata.tenant_id

  payment_intent.payment_failed:
    Calls PaymentService.handlePaymentFailed(paymentIntentId, reason, tenantId)

  customer.subscription.renewed (for SaaS billing):
    Calls InvoiceService.generateSubscriptionInvoice(tenantId, period)

Webhook signature verification:
  STRIPE_WEBHOOK_SECRET from Deno.env.get('STRIPE_WEBHOOK_SECRET')
  Use Stripe's constructEvent() equivalent for Deno.
  Return 400 if signature invalid.

Return 200 for all processed events (Stripe retries on non-2xx).

---

## P3-F04 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] IPaymentProvider port defined
[ ] StripeAdapter implements IPaymentProvider
[ ] ManualPaymentAdapter implements IPaymentProvider
[ ] PaymentService implements all 4 methods
[ ] finance-stripe-webhook Edge Function handles 3 event types
[ ] STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in .env.example
[ ] finance.payment.confirmed emitted on successful payment
[ ] finance.payment.failed emitted on failure
```

```
git add -A
git commit -m "feat(finance): P3-F04 — PaymentService, Stripe adapter, webhook handler [P3-F04]"
```

---
---

# SPRINT P3-F05 — TaxService + CreditService
# Goal: Per-market tax calculation. Credit system consolidated into Finance.
# Commit: "feat(finance): P3-F05 — TaxService, CreditService consolidation [P3-F05]"

---

## P3-F05-T01 — TaxService

SKIP IF: src/finance/services/TaxService.ts exists.

File: src/finance/services/TaxService.ts

Methods:

calculateTax(params: { amount, tenantId, marketId?, transactionType, buyerTaxNumber? }):
  Reads finance_tax_config for most specific match:
    1. tenant_id + market_id + applies_to = transactionType
    2. tenant_id + market_id + applies_to = 'all'
    3. tenant_id + market_id = null + applies_to = 'all'
  If no config: return { taxAmount: 0, taxRate: 0, taxCode: 'ZERO_RATED' }
  If buyerTaxNumber is provided AND is_reverse_charge = true:
    return { taxAmount: 0, taxRate: 0, taxCode: 'RC' }
  Returns { taxAmount: amount * (rate_pct / 100), taxRate: rate_pct, taxCode }

getTaxConfig(tenantId, marketId?):
  Returns applicable finance_tax_config rows for tenant.

seedDefaultTaxConfig(tenantId, marketId, countryCode):
  Called on platform.tenant.created.
  Seeds a sensible default based on countryCode:
    MT → VAT 18%, tax_code 'MT_VAT_18'
    GB → VAT 20%, tax_code 'GB_VAT_20'
    AE → VAT 5%, tax_code 'AE_VAT_5'
    Default for others → tax_type 'none', rate 0%
  Uses ON CONFLICT DO NOTHING (idempotent).

generateTaxReport(tenantId, period):
  Returns: total output tax by rate, by market, by transaction_type.
  Formatted for standard VAT return: Box 1 (output tax), Box 6 (net sales).
  Emits finance.tax.report_ready on completion.

---

## P3-F05-T02 — CreditService (consolidate)

SKIP IF: src/finance/services/CreditService.ts exists.

File: src/finance/services/CreditService.ts

Read src/services/creditDecisionService.ts and creditGatedOperationsService.ts in full.
Migrate all logic into Finance CreditService.

Methods:

checkCreditLimit(accountId, tenantId, proposedAmount):
  Reads finance_credit_account for account.
  Returns { approved: boolean, availableCredit, currentUtilisation, reason? }
  If no finance_credit_account row: return { approved: false, reason: 'no_credit_account' }
  — caller must interpret this as "credit not set up yet", not "credit denied".

updateCreditUtilisation(accountId, tenantId, delta):
  UPDATE finance_credit_account SET credit_utilised = credit_utilised + delta
  WHERE tenant_id = tenantId AND account_id = accountId.
  Negative delta = payment received, reducing utilisation.

setCreditLimit(accountId, tenantId, params):
  Upserts finance_credit_account.
  Called by Finance ops after credit_agreement is signed in Ever-boarding.

getAgedReceivables(tenantId):
  Returns finance_invoice rows grouped by age bucket:
    current: due_at > now()
    1-30:    due_at BETWEEN now() - 30 days AND now()
    31-60:   due_at BETWEEN now() - 60 days AND now() - 30 days
    61-90:   due_at BETWEEN now() - 90 days AND now() - 60 days
    90plus:  due_at < now() - 90 days
  Per account, per bucket.

suspendCredit(accountId, tenantId, reason):
  Sets credit_status = 'suspended'.
  Called on finance.invoice.written_off.

---

## P3-F05-T03 — Update check_credit_limit RPC to call Finance

SKIP IF: check_credit_limit RPC already delegates to Finance.

The existing check_credit_limit RPC is called from Sales booking gate.
It should read from finance_credit_account (not ooh_sales directly).

Migration: supabase/migrations/20260407000013_credit_limit_rpc_finance.sql

Update check_credit_limit RPC:
  Replace direct ooh_sales query with:
    SELECT credit_available FROM ooh_finance.finance_credit_account
    WHERE tenant_id = p_tenant_id AND account_id = p_account_id
  Return the same shape as before for backwards compatibility.

---

## P3-F05 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] TaxService calculateTax resolves from finance_tax_config
[ ] No hardcoded tax rates anywhere in Finance services
[ ] CreditService consolidates both creditDecisionService files
[ ] check_credit_limit RPC reads from finance_credit_account
[ ] brand_commission_rates table dropped or migration written to deprecate
```

```
git add -A
git commit -m "feat(finance): P3-F05 — TaxService, CreditService consolidation [P3-F05]"
```

---
---

# SPRINT P3-F06 — DunningService + SubscriptionBillingService
# Goal: Overdue invoices managed. Operator subscription invoiced monthly.
# Commit: "feat(finance): P3-F06 — DunningService, SubscriptionBillingService, crons [P3-F06]"

---

## P3-F06-T01 — DunningService

SKIP IF: src/finance/services/DunningService.ts exists.

File: src/finance/services/DunningService.ts

Methods:

processOverdueInvoices(tenantId?):
  If tenantId provided: process one tenant. Else: process all active tenants.
  Finds: invoices WHERE status = 'overdue'.
  For each invoice: calls getDunningStep() and triggerDunningCommunication().
  Called by daily cron.

getDunningStep(invoiceId):
  Reads overdue_at from finance_invoice.
  Days overdue = now() - overdue_at.
  Returns step:
    1–6:   step 1 — friendly reminder
    7–13:  step 2 — payment reminder
    14–29: step 3 — urgent notice
    30–59: step 4 — final notice + suspension warning
    60+:   step 5 — flag for manual review / write-off suggestion

triggerDunningCommunication(invoiceId, step, tenantId):
  Emits finance.invoice.overdue with { invoiceId, step, tenantId }.
  Comms Hub handles the communication.
  Does NOT send directly — always via Comms Hub.

suggestWriteOff(invoiceId, tenantId):
  Reads invoice age, amount, account payment history.
  Returns { recommend: 'write_off' | 'collections' | 'dispute', reason }.

executeWriteOff(invoiceId, reason, approvedBy, tenantId):
  status → 'written_off'.
  Emits finance.invoice.written_off.
  Calls CreditService.suspendCredit(accountId, tenantId, 'invoice_written_off').

---

## P3-F06-T02 — SubscriptionBillingService

SKIP IF: src/finance/services/SubscriptionBillingService.ts exists.

File: src/finance/services/SubscriptionBillingService.ts

Methods:

generateMonthlyInvoices():
  Called by monthly cron (first of month).
  Reads all active platform_subscriptions.
  For each tenant: calls InvoiceService.generateSubscriptionInvoice().
  Emits finance.subscription.invoice.

calculateSubscriptionAmount(tenantId, period):
  Reads platform_subscriptions: tier, face_count.
  Reads agent_subscriptions for Agent Pro add-ons.
  Reads finance_credit_ledger for credit consumption above included amount.
  Returns line item breakdown matching finance_subscription_invoice schema.

---

## P3-F06-T03 — Daily dunning cron

SKIP IF: supabase/migrations/ contains a dunning cron migration.

File: supabase/migrations/20260407000014_finance_dunning_cron.sql

  SELECT cron.schedule(
    'finance-daily-dunning',
    '0 8 * * *',  -- 08:00 UTC daily
    $$
    SELECT net.http_post(
      url := current_setting('app.supabase_url') || '/functions/v1/finance-dunning-processor',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || current_setting('app.service_role_key')
      ),
      body := '{}'::jsonb
    );
    $$
  );

File: supabase/functions/finance-dunning-processor/index.ts
  Calls DunningService.processOverdueInvoices() for all active tenants.
  Also calls InvoiceService.checkOverdue() to catch newly overdue invoices.

---

## P3-F06-T04 — Monthly subscription billing cron

SKIP IF: supabase/migrations/ contains a subscription billing cron migration.

File: supabase/migrations/20260407000015_finance_subscription_cron.sql

  SELECT cron.schedule(
    'finance-monthly-subscription-billing',
    '0 6 1 * *',  -- 06:00 UTC on 1st of month
    $$
    SELECT net.http_post(
      url := current_setting('app.supabase_url') || '/functions/v1/finance-subscription-billing',
      ...
    );
    $$
  );

File: supabase/functions/finance-subscription-billing/index.ts
  Calls SubscriptionBillingService.generateMonthlyInvoices().

---

## P3-F06 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] DunningService implements 5 methods
[ ] Dunning uses 5-step ladder based on days overdue
[ ] SubscriptionBillingService generates line items from subscription
[ ] Daily dunning cron migration created
[ ] Monthly subscription billing cron migration created
[ ] Both Edge Functions created
```

```
git add -A
git commit -m "feat(finance): P3-F06 — DunningService, SubscriptionBillingService, crons [P3-F06]"
```

---
---

# SPRINT P3-F07 — EventBus Wiring
# Goal: All Finance EventBus emits and subscriptions connected.
# Commit: "feat(finance): P3-F07 — EventBus wiring, all Finance events live [P3-F07]"

---

## P3-F07-T01 — Finance EventBus subscriber setup

SKIP IF: src/finance/events/ or equivalent Finance EventBus subscriber exists.

File: src/finance/events/FinanceEventSubscriber.ts

Create a subscriber class that registers handlers for all events Finance subscribes to:

sales.booking.confirmed:
  → CommissionService.calculateCommission(bookingId, tenantId)
  → If tenant has auto_invoicing = true in tenant_business_rules:
      InvoiceService.generateBookingInvoice(bookingId, tenantId)
      InvoiceService.issueInvoice(invoiceId, tenantId)

sales.booking.cancelled:
  → InvoiceService.voidInvoice(invoiceId, 'booking_cancelled', tenantId)
  → CommissionService.voidCommission(commissionId, 'booking_cancelled', tenantId)

sales.booking.financials_amended:
  → Update invoice line items to match amended booking value
  → Recalculate commission via CommissionService.calculateCommission()

finance.invoice.paid:
  → CommissionService.releaseCommission(invoiceId, tenantId)
  → CreditService.updateCreditUtilisation(accountId, tenantId, -paidAmount)

finance.invoice.written_off:
  → CreditService.suspendCredit(accountId, tenantId, reason)

platform.tenant.created:
  → TaxService.seedDefaultTaxConfig(tenantId, marketId, countryCode)

platform.subscription.renewed:
  → SubscriptionBillingService.generateMonthlyInvoices() for this tenant

---

## P3-F07-T02 — Register Finance subscriber

The subscriber must be mounted somewhere that runs server-side.
Check how existing EventBus subscribers are registered in the codebase.

If subscribers are registered in a server entry point or Edge Function:
  Register FinanceEventSubscriber there.

If subscribers are registered in a per-module index file:
  Create src/finance/index.ts that instantiates and registers the subscriber.
  Import src/finance/index.ts from the app entry point.

---

## P3-F07-T03 — Verify all Finance events are emitted

Run:
  grep -rn "finance\." src/finance/services/ --include="*.ts" | grep "emit(" | sort

Every event in the design doc's "Finance emits" table must have a corresponding emit call.
For any missing: add the emit call to the appropriate service method.

---

## P3-F07 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] FinanceEventSubscriber handles all 7 subscribed events
[ ] subscriber registered in app entry point
[ ] all Finance emit events have corresponding emit() calls
[ ] sales.payment.received emitted from InvoiceService.markPaid (P3-F02 check)
[ ] finance.invoice.overdue emitted from InvoiceService.checkOverdue
```

```
git add -A
git commit -m "feat(finance): P3-F07 — EventBus wiring, all Finance events live [P3-F07]"
```

---
---

# SPRINT P3-F08 — Finance Dashboard Pages
# Goal: Ops-facing finance UI. All key workflows accessible.
# Commit: "feat(finance): P3-F08 — Finance Dashboard, Invoices, Commissions, Tax pages [P3-F08]"

---

## P3-F08-T01 — FinanceDashboardPage

SKIP IF: src/finance/pages/FinanceDashboardPage.tsx exists.

File: src/finance/pages/FinanceDashboardPage.tsx

Sections:
  Revenue overview card: MTD invoiced, MTD collected, outstanding total.
  Receivables by age bucket (from CreditService.getAgedReceivables):
    Bar chart or table: current, 1–30, 31–60, 61–90, 90+ columns.
  Commission liability card: total payable, total approved, pending gate.
  At-risk accounts: finance_credit_account WHERE credit_status = 'suspended'
    or credit_utilised / credit_limit > 0.85.
  Recent activity feed: last 10 finance_invoice + finance_payment events.

Wire with React Query hooks in src/finance/hooks/:
  useFinanceDashboard — queries all above data for tenantId.

---

## P3-F08-T02 — InvoicesPage

SKIP IF: src/finance/pages/InvoicesPage.tsx exists.

File: src/finance/pages/InvoicesPage.tsx

Table: finance_invoice rows for tenant with filters:
  Status filter (multi-select), date range, account search.
  Columns: invoice_number, account, type, total, paid_amount, outstanding, status, due_at.

Row actions:
  View → InvoiceDetailDrawer (show lines, payment history).
  Mark paid (manual) → recordManualPayment dialog.
  Void → confirm dialog → InvoiceService.voidInvoice().
  Download PDF → pdf_url link.

Bulk actions:
  Send reminder for overdue selected → DunningService.triggerDunningCommunication().

---

## P3-F08-T03 — CommissionsPage

SKIP IF: src/finance/pages/CommissionsPage.tsx exists.

File: src/finance/pages/CommissionsPage.tsx

Table: finance_commission rows with status filter.
  Columns: rep/agency name, booking, basis_amount, rate_pct, commission_amount,
           status, gate_cleared_at.

Actions per row (based on status):
  payable → "Approve for payment" → CommissionService.approveForPayment().
  approved → "Mark paid" with reference input → CommissionService.markPaid().
  calculated → "Void" → CommissionService.voidCommission().

Summary card: total payable this month, total approved pending payment.

---

## P3-F08-T04 — TaxPage

SKIP IF: src/finance/pages/TaxPage.tsx exists.

File: src/finance/pages/TaxPage.tsx

Sections:
  Tax configuration:
    Table of finance_tax_config rows for tenant.
    Add/edit row: tax_type, rate_pct, tax_code, market, applies_to, effective_from.
    Save via direct supabase upsert (not through service — config is data).

  VAT report:
    Date range picker (quarter by default).
    "Generate report" → TaxService.generateTaxReport().
    Display: output tax by rate, net sales, report period.
    Download CSV button.

---

## P3-F08-T05 — ReconciliationPage

SKIP IF: src/finance/pages/ReconciliationPage.tsx exists.

File: src/finance/pages/ReconciliationPage.tsx

Table: finance_reconciliation_item WHERE match_status = 'unmatched'.
  Columns: source, provider_reference, amount, currency, received_at.

Match action:
  Select unmatched item → search invoices → confirm match.
  Calls: UPDATE finance_reconciliation_item SET matched_invoice_id = X,
    match_status = 'matched', matched_at = now(), matched_by = userId.
  Then: PaymentService.confirmPayment(providerRef, tenantId).

---

## P3-F08-T06 — Wire Finance routes

SKIP IF: /finance routes exist in the app router.

Add Finance routes to the main app router (not SalesModule — Finance is a top-level module):
  /finance          → FinanceDashboardPage (lazy)
  /finance/invoices → InvoicesPage (lazy)
  /finance/commissions → CommissionsPage (lazy)
  /finance/tax      → TaxPage (lazy)
  /finance/reconciliation → ReconciliationPage (lazy)

Add Finance nav item to the main navigation sidebar.
Role guard: finance_admin or platform_admin only.

---

## P3-F08 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] FinanceDashboardPage renders with aged receivables
[ ] InvoicesPage shows invoice list with row actions
[ ] CommissionsPage shows approval workflow
[ ] TaxPage shows tax config + report generator
[ ] ReconciliationPage shows unmatched items + match action
[ ] /finance routes registered and accessible
```

```
git add -A
git commit -m "feat(finance): P3-F08 — Finance Dashboard, Invoices, Commissions, Tax pages [P3-F08]"
```

---
---

# SPRINT P3-F09 — Portal Pages Consolidation
# Goal: 3 fragmented portal finance pages → UnifiedFinancialsPage.
# Commit: "feat(finance): P3-F09 — UnifiedFinancialsPage, portal payment flow [P3-F09]"

---

## P3-F09-T01 — Read existing portal finance pages

Before writing anything, read:
  Find FinancialsPage.tsx, MoneyPage.tsx, BillingPage.tsx in src/portal/
  For each: list what tables/APIs they currently read.
  Map their data to finance_invoice, finance_payment, finance_credit_ledger.

---

## P3-F09-T02 — UnifiedFinancialsPage

SKIP IF: src/portal/pages/UnifiedFinancialsPage.tsx exists.

File: src/portal/pages/UnifiedFinancialsPage.tsx

Four tabs:

Tab 1 — Invoices:
  List finance_invoice rows for the portal user's account_id.
  Columns: invoice_number, amount, status, due_at.
  Row action: "Pay now" → PaymentPage (Tab 2 or separate route).
  "Download PDF" → pdf_url.

Tab 2 — Payments:
  List finance_payment rows for the portal user.
  Stripe Elements payment form for outstanding invoices.
  "Pay selected invoice" → calls PaymentService.initiatePayment().
  Returns clientSecret → renders Stripe PaymentElement.

Tab 3 — Credits:
  Current credit balance from finance_credit_ledger.
  Purchase credits → Stripe PaymentIntent for credit top-up.
  Consumption history: last 20 finance_credit_ledger rows.

Tab 4 — Statements:
  Monthly invoice summaries.
  Download CSV for each month.

All data via portal RPC (SECURITY DEFINER):
  Create supabase/migrations/20260407000016_portal_finance_rpc.sql

  CREATE FUNCTION portal_get_my_invoices(p_account_id uuid)
    RETURNS TABLE(...) SECURITY DEFINER ...

  CREATE FUNCTION portal_get_my_payments(p_account_id uuid)
    RETURNS TABLE(...) SECURITY DEFINER ...

  CREATE FUNCTION portal_get_my_credit_balance(p_tenant_id uuid)
    RETURNS TABLE(...) SECURITY DEFINER ...

---

## P3-F09-T03 — Update portal routes

SKIP IF: /portal/financials route exists.

Add to portal router:
  /portal/financials → UnifiedFinancialsPage

Update portal navigation to point to /portal/financials
instead of the fragmented pages.

Leave FinancialsPage, MoneyPage, BillingPage in place (do not delete)
but add a redirect from their old routes to /portal/financials.

---

## P3-F09 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 new failures
[ ] UnifiedFinancialsPage renders 4 tabs
[ ] Portal finance RPCs created with SECURITY DEFINER
[ ] /portal/financials route registered
[ ] Stripe PaymentElement wired in Tab 2
[ ] Old portal finance routes redirect to new page
```

```
git add -A
git commit -m "feat(finance): P3-F09 — UnifiedFinancialsPage, portal payment flow [P3-F09]"
```

---
---

# SPRINT P3-F10 — Test Coverage
# Goal: All Finance services have test coverage.
# Commit: "test(finance): P3-F10 — Finance service test coverage [P3-F10]"

---

For each service, create a test file in tests/unit/finance/.
Follow the pattern of tests/unit/sales/bookingService.test.ts.
Use vi.hoisted for mocks where needed (same pattern as P2-06 fixes).

Minimum 3 tests per service:
  1. Happy path of most important method
  2. Tenant isolation (wrong tenantId returns empty/throws)
  3. Error handling (DB error propagates)

---

## P3-F10-T01 — InvoiceService tests
File: tests/unit/finance/invoiceService.test.ts
  generateBookingInvoice — creates invoice + lines from booking schedule
  markPaid — emits finance.invoice.paid when fully paid
  checkOverdue — transitions issued + past-due to overdue

## P3-F10-T02 — CommissionService tests
File: tests/unit/finance/commissionService.test.ts
  calculateCommission — creates records with status='calculated', gate set
  releaseCommission — transitions calculated → payable when invoice paid
  self_serve booking — no commission records created

## P3-F10-T03 — PaymentService tests
File: tests/unit/finance/paymentService.test.ts
  initiatePayment — creates pending finance_payment
  confirmPayment — calls InvoiceService.markPaid on success
  handlePaymentFailed — updates status, emits failure event

## P3-F10-T04 — TaxService tests
File: tests/unit/finance/taxService.test.ts
  calculateTax — returns correct amount from finance_tax_config
  reverse charge — returns 0 tax when buyerTaxNumber provided + is_reverse_charge
  no config — returns zero tax gracefully

## P3-F10-T05 — CreditService tests
File: tests/unit/finance/creditService.test.ts
  checkCreditLimit — approved when utilisation + proposed < limit
  updateCreditUtilisation — delta applied correctly
  no credit account — returns approved:false with reason

## P3-F10-T06 — DunningService tests
File: tests/unit/finance/dunningService.test.ts
  getDunningStep — returns correct step for each age bucket
  executeWriteOff — transitions status, emits event, suspends credit

---

## P3-F10 Sprint Gate

```
[ ] pnpm typecheck — exit 0
[ ] pnpm exec vitest run — 0 failures
[ ] 6 new test files, each with ≥ 3 passing tests
[ ] No new failures in existing tests
```

```
git add -A
git commit -m "test(finance): P3-F10 — Finance service test coverage [P3-F10]"
```

---
---

# SPRINT P3-F11 — CLAUDE.md v8.0 + Final Verification
# Goal: Ground truth sync. Finance module documented. Final audit passes.
# Commit: "docs: CLAUDE.md v8.0 — Finance module Phase 3 [P3-F11]"

---

## P3-F11-T01 — CLAUDE.md v8.0 update

File: CLAUDE.md

Add new section: §21 Finance Module
  Schema: ooh_finance (list all 9 Phase 3 tables)
  Services: InvoiceService, CommissionService, PaymentService, TaxService,
            CreditService, DunningService, SubscriptionBillingService
  Payment providers: Stripe (primary), Manual
  EventBus: list all Finance emits and subscriptions
  Commission payment gate: describe the calculated → payable gate
  Deferred to Phase 4: list from design doc

Update §16.14 EventBus events:
  Add all finance.* events with status EMITTED.
  Mark sales.payment.received as EMITTED (was undocumented, now fixed).
  Mark sales.invoice.overdue as EMITTED (was undocumented, now fixed).

Update §3 Module statuses:
  Finance: PRODUCTION — Phase 3 complete

Update open decisions:
  Note any open decisions resolved by Finance module work.

---

## P3-F11-T02 — nanoclaw Finance index update

File: nanoclaw/finance/FINANCE-MASTER-INDEX.md (create if not exists)

  # OOH OS Finance Module — Master Index
  Phase 3: P3-F01 through P3-F11 — all [x] COMPLETE
  Phase 4: deferred (CMMS integration, asset register, GL export)

  Platform scores post-Phase 3:
    Composite: 9.2+
    Finance:   9.0  (invoice lifecycle, payment gate, Stripe wiring)
    Sales:     9.0+ (unchanged from P2)

---

## P3-F11-T03 — Final health verification

Run and report all of these:

  pnpm typecheck → exit 0

  pnpm exec vitest run 2>&1 | tail -5
  → 0 Finance failures

  grep -rn "Malta VAT\|Malta tax\|18%" src/ supabase/functions/ | grep -v ".test."
  → 0 hardcoded Malta references in agent prompts

  grep -rn "hardcoded\|TODO.*tax" src/finance/services/ --include="*.ts"
  → 0

  grep -rn "finance\.invoice\.paid\|finance\.commission\.released" \
    src/finance/services/ --include="*.ts" | wc -l
  → > 0 (both events must be emitted)

  grep -rn "brand_commission_rates" src/ supabase/ | grep -v migration | wc -l
  → 0 (consolidated)

  git log --oneline -12
  → Shows clean P3-F01 through P3-F11 history

Report every count. Fix anything that misses target before committing.

---

## P3-F11 Sprint Gate + Final Commit

```
[ ] pnpm typecheck — exit 0
[ ] 0 Finance test failures
[ ] CLAUDE.md v8.0 committed with §21 Finance
[ ] nanoclaw Finance master index updated
[ ] All verification checks pass
[ ] No hardcoded Malta/tax violations
[ ] brand_commission_rates removed
```

```
git add -A
git commit -m "docs: CLAUDE.md v8.0 — Finance module Phase 3 complete [P3-F11]"
```

---
---

# FINAL VERIFICATION BLOCK
# Run after P3-F11 completes. Report all results.

```bash
echo "=== FINANCE MODULE HEALTH CHECK ==="

echo "--- TypeScript ---"
pnpm typecheck && echo "PASS" || echo "FAIL"

echo "--- Tests ---"
pnpm exec vitest run 2>&1 | tail -5

echo "--- Finance EventBus emits ---"
grep -rn "finance\." src/finance/services/ --include="*.ts" \
  | grep "emit(" | sed "s/.*emit('//;s/'.*//" | sort | uniq \
  | xargs -I{} echo "  {}"

echo "--- Malta violations ---"
grep -rn "Malta VAT\|Malta tax" src/ supabase/functions/ \
  | grep -v ".test." | wc -l \
  | xargs -I{} echo "Malta hardcodes: {} (target: 0)"

echo "--- Hardcoded tax rates in Finance services ---"
grep -rn "0\.18\|0\.20\|0\.05\|18%\|20%" src/finance/services/ \
  --include="*.ts" | wc -l \
  | xargs -I{} echo "Hardcoded rates: {} (target: 0)"

echo "--- Commission gate integrity ---"
grep -rn "releaseCommission\|payment_gate" src/finance/services/ \
  --include="*.ts" | wc -l \
  | xargs -I{} echo "Gate references: {} (target: > 2)"

echo "--- Git state ---"
git log --oneline -12
git status
```

Report every metric. Fix any that miss target before declaring Phase 3 complete.

---
# END OF FINANCE MODULE PHASE 3 AUTONOMOUS BUILD
# Total sprints: 11 (P3-F01 through P3-F11)
# Estimated duration: ~11 days
# On completion: Finance module live, commission gate enforced,
#                Stripe wired, tax configurable per market
# Phase 4 next: CMMS integration, asset register, GL export
