# nanoclaw/sales/ref/PATTERNS.md
# Load only when a sprint task references this file.
# These patterns extend CLAUDE.md §1-§5 (architecture). They do not restate it.

---

## tenant-isolation
# Core rule: CLAUDE.md §1.1 (multi-tenant rule)

Every ooh_sales query MUST filter by tenant_id.
Repository pattern: services → repositories → supabase. Never supabase directly in services.

Junction tables (no tenant_id column) — safe pattern:
```typescript
// Step 1: verify parent belongs to tenant
const { data: parent } = await this.query('sales_campaign')
  .select('id').eq('id', parentId).eq('tenant_id', tenantId).maybeSingle();
if (!parent) throw new Error('Not found for tenant');
// Step 2: safe to query junction without tenant filter (parent verified)
await this.query('sales_campaign_booking').select('*').eq('campaign_id', parentId);
```

---

## eventbus-emit
# Core rule: CLAUDE.md §4 (EventBus contracts)

```typescript
// Non-fatal emit — always use this.eventBus (constructor-injected)
try {
  await this.eventBus.emit({
    type: 'sales.{module}.{event}',
    sourceModule: 'sales',
    platformTenantId: tenantId,
    payload: { ...fields, tenant_id: tenantId },
    priority: 'normal', // 'urgent' for booking.confirmed
  });
} catch (err) {
  console.warn('[ServiceName] EventBus emit failed:', err);
}
// Never use module-level singleton in services. Constructor only.
```

---

## mutation-pattern
# Core rule: CLAUDE.md §5 (UI patterns)

```typescript
const mutation = useMutation({
  mutationFn: async (data: InputType) => {
    if (!tenantId) throw new Error('No tenant');
    const { error } = await supabase.schema('ooh_sales').from('table').insert({
      tenant_id: tenantId, ...data,
    });
    if (error) throw error;
  },
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: ['key', tenantId] });
    toast({ title: 'Saved', description: 'Description.' }); // ONLY here
  },
  onError: (e: Error) => {
    toast({ title: 'Save failed', description: e.message, variant: 'destructive' });
  },
});
// Success toast: onSuccess only. Error toast: onError always. Never bare catch {}.
```

---

## error-handling
Services throw. Hooks catch in onError. Show destructive toast.
Non-fatal (EventBus, registry writes): try/catch + console.warn with context.
Never: catch (e) {} — always log or rethrow.

---

## rls-policy
```sql
ALTER TABLE ooh_sales.{table} ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON ooh_sales.{table}
  FOR ALL TO authenticated
  USING (tenant_id IN (
    SELECT p.platform_tenant_id FROM public.profiles p WHERE p.id = auth.uid()
  ));
CREATE POLICY service_role_all ON ooh_sales.{table}
  FOR ALL TO service_role USING (true) WITH CHECK (true);
```

---

## agent-approval
L1 suggestion card: inline approve button. No modal. No navigation.
One click fires: apply suggestion → log to operational_memory → dismiss card.
Ref: CLAUDE.md §7.2 (operational_memory), §7.3 (agent tiers)
