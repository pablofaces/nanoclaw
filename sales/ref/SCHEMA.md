# nanoclaw/sales/ref/SCHEMA.md
# Load only when a sprint task needs schema not covered in CLAUDE.md.
# CLAUDE.md §16 is the primary schema reference. This file supplements it.

---

## device-registry
# New table — not in CLAUDE.md yet. Added in SP-06.

```sql
CREATE TABLE IF NOT EXISTS public.device_registry (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL,
  device_id           TEXT NOT NULL,
  manufacturer        TEXT NOT NULL,
  model               TEXT,
  serial_number       TEXT,
  firmware_version    TEXT,
  protocol            TEXT,
  provisioned_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at        TIMESTAMPTZ,
  last_telemetry_at   TIMESTAMPTZ,
  metadata            JSONB NOT NULL DEFAULT '{}',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, device_id)
);
ALTER TABLE public.device_registry ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.device_registry
  FOR ALL TO authenticated
  USING (tenant_id IN (
    SELECT platform_tenant_id FROM public.profiles WHERE id = auth.uid()
  ));
CREATE POLICY service_role_all ON public.device_registry
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE INDEX idx_device_registry_tenant       ON public.device_registry (tenant_id);
CREATE INDEX idx_device_registry_manufacturer ON public.device_registry (tenant_id, manufacturer);
CREATE INDEX idx_device_registry_device_id    ON public.device_registry (device_id);
```

---

## portal-delivery-rpc
# New RPC — not in CLAUDE.md yet. Added in SP-03.

```sql
CREATE OR REPLACE FUNCTION ooh_sales.portal_get_my_delivery_summary(p_booking_id UUID)
RETURNS TABLE (
  frame_id UUID, frame_name TEXT, booked INTEGER,
  delivered INTEGER, delivery_pct NUMERIC, status TEXT
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ooh_sales, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM ooh_sales.sales_booking b
    JOIN ooh_sales.sales_account a ON a.id = b.account_id
    JOIN public.profiles pr ON pr.client_id = a.portal_client_id
    WHERE b.id = p_booking_id AND pr.id = auth.uid()
  ) THEN RETURN; END IF;
  RETURN QUERY
  SELECT ds.frame_id, f.name AS frame_name,
    ds.committed_spots AS booked, ds.delivered_spots AS delivered,
    ds.delivery_pct,
    CASE WHEN ds.delivery_pct >= 95 THEN 'complete'
         WHEN ds.delivery_pct < 70  THEN 'behind'
         ELSE 'on_track' END AS status
  FROM ooh_sales.sales_delivery_summary ds
  LEFT JOIN ooh_sales.sales_frame f ON f.id = ds.frame_id
  WHERE ds.booking_id = p_booking_id;
END; $$;
GRANT EXECUTE ON FUNCTION ooh_sales.portal_get_my_delivery_summary TO authenticated;
```

---

## everboarding-rpc
# Needed if get_everboarding_gate_for_account missing from migrations (SP-01 T10).

```sql
CREATE OR REPLACE FUNCTION ooh_sales.get_everboarding_gate_for_account(p_account_id UUID)
RETURNS TABLE (gate_passed BOOLEAN, reason_code TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ooh_sales, public AS $$
DECLARE v_client_id TEXT; v_complete BOOLEAN := false;
BEGIN
  SELECT a.portal_client_id INTO v_client_id
  FROM ooh_sales.sales_account a WHERE a.id = p_account_id;
  IF v_client_id IS NULL THEN
    RETURN QUERY SELECT false, 'client_record_missing'; RETURN;
  END IF;
  -- Adjust table/column to actual Everboarding schema
  SELECT EXISTS(
    SELECT 1 FROM public.clients c
    WHERE c.id::text = v_client_id AND c.onboarding_completed = true
  ) INTO v_complete;
  RETURN QUERY SELECT v_complete,
    CASE WHEN v_complete THEN 'onboarding_complete' ELSE 'onboarding_incomplete' END;
END; $$;
GRANT EXECUTE ON FUNCTION ooh_sales.get_everboarding_gate_for_account
  TO authenticated, service_role;
-- NOTE: If no Everboarding table exists yet:
-- return (true, 'no_everboarding_configured') and add TODO comment.
```
