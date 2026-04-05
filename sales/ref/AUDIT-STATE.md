# nanoclaw/sales/ref/AUDIT-STATE.md
# Load only when verifying gap status or generating an audit report.
# Baseline: 2026-04-04 @ 943cac6b4

---

## 28 ORIGINAL GAPS

| ID | Gap | Status | Sprint |
|----|-----|--------|--------|
| A1 | pricing_derivation in addLine() | FIXED | prior |
| A2 | createRevision() paths | N/A — method removed | — |
| A3 | SalesAudienceAdapter injected | FIXED | prior |
| A4 | Invoice auto-generation | FIXED | prior |
| A5 | CommissionService.listForTenant() | FIXED (hook rewritten) | prior |
| B1-B4 | All 4 Sales crons | FIXED | prior |
| C1 | ProposalStatus typed enum | OPEN | SP-02 |
| C2 | VALID_TRANSITIONS guard | OPEN | SP-02 |
| C3 | markWon() guard | OPEN | SP-02 |
| C4 | markLost() guard | OPEN | SP-02 |
| C5 | DB CHECK on status | EXISTS (needs update) | SP-02 |
| D1 | Portal proposal viewer | PARTIAL | SP-03 |
| D2 | Portal URL env var | FIXED | SP-01 verify |
| D3 | CreativeService | FIXED | prior |
| D4 | recordPurchaseOrder() | FIXED | prior |
| D5 | Portal delivery reports | OPEN | SP-03 |
| E1-E5 | Pricing CRUDs + wizard | FIXED | prior |
| F | EventBus 18/20 | 18/20 | SP-05, SP-08 |
| G1-G3 | Schema columns | FIXED | prior |

---

## 19 NEW FINDINGS

| ID | Finding | Severity | Sprint |
|----|---------|----------|--------|
| NEW-1 | DeliveryService 3 missing methods | CRITICAL | SP-01 T01 |
| NEW-2 | useCommissionSettings bad table | CRITICAL | SP-01 T02 |
| NEW-3 | usePostingCalendar wrong table name | CRITICAL | SP-01 T03 |
| NEW-4 | 6 config components fake Save | HIGH | SP-01 T05 |
| NEW-5 | Portal URL wrong env var | HIGH | SP-01 T06 |
| NEW-6 | 8 junction table isolation bypasses | HIGH | SP-01 T09 |
| NEW-7 | Gate 3 always passes | HIGH | SP-01 T10 |
| NEW-8 | No auto-invitation on confirmation | HIGH | SP-03 T03 |
| NEW-9 | 5 unused repositories | MEDIUM | note only |
| NEW-10 | 12 orphaned tables | MEDIUM | SP-10 T06 |
| NEW-11 | 9 phantom EventBus subscribers | MEDIUM | SP-05 T03 |
| NEW-12 | PricingService Step 6 no-op | CRITICAL | SP-01 T07 |
| NEW-13 | Step 3 ignores DB field | HIGH | SP-01 T08 |
| NEW-14 | 2 dead pages not routed | MEDIUM | SP-02 T08 |
| NEW-15 | Dual EventBus in ProposalService | MEDIUM | SP-05 T02 |
| NEW-16 | 19 bare catch blocks | LOW | SP-01 T11 |
| NEW-17 | 8 services no test coverage | LOW | ongoing |
| NEW-18 | 2 inconsistent RLS strategies | LOW | SP-10 T04 note |
| NEW-19 | Duplicate agent prompt files | LOW | SP-09 T05 |
