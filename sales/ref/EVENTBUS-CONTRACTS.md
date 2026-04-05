# nanoclaw/sales/ref/EVENTBUS-CONTRACTS.md
# Load only when a sprint task emits, subscribes to, or audits EventBus events.
# Canonical source: CLAUDE.md §16.14. This file adds current status and resolution tracking.

---

## COVERAGE STATUS
Total documented: 20 | Emitted: **19** (SP-05) | Deferred: **1** (`sales.programmatic.win` → SP-08)

---

## MISSING EVENTS (to fix)

### sales.programmatic.win → SP-08 T04
File:    supabase/functions/sales-process-bid-request/index.ts
Trigger: After writing win to sales_programmatic_transaction
Payload: { screen_id, deal_id, win_price_cpm, ssp: 'hivestack', tenant_id }
Priority: normal
Subscriber: CMS SchedulingEngine, Analytics

---

## PHANTOM SUBSCRIBERS — SP-05 resolution

| Event | Subscriber | Resolution |
|-------|------------|------------|
| sales.delivery.updated | Analytics | **A** — `cmmsEventHandlers` after `DeliveryService.updateDeliverySummary` (payload: `booking_id`, `frame_id`, `screen_id`, `delivery_pct`, `tenant_id`, `updated_at`) |
| sales.booking.financials_amended | Analytics | **A** — `BookingService.amendBookingCommercialTerms` when `total_value` changes |
| sales.delivery.shortfall | Helpdesk | **A** — `MakeGoodService.assessUnderDelivery` (threshold breach from playback handler) |
| sales.delivery.unmatched_play | Helpdesk | **A** — `DeliveryService.logUnmatchedPlay` |
| sales.booking.creative_assigned | CMS | **A** — `CreativeService.approveCreative` after successful update |
| sales.booking.takeover_confirmed | CMS | **B** — deferred until takeover booking flow exists; see `src/cms/events/index.ts` |
| sales.proposal.hold_placed | CMS | **A** — `AvailabilityService.pencilHold` (alongside `sales.pencil.created`) |
| sales.booking_order.generated | Comms Hub | **A** — `BookingService.createBooking` after `createBookingOrder` placeholder (not invoice generation) |
| sales.proposal.lost | Comms Hub | **A** — `ProposalService.markLost` |
