---
type: runbook
severity: critical
signal: "`increase(inventory_reservation_total{outcome=\"unknown_sku\"}[10m]) > 0`"
verified: "2026-12-30 homelab@d83c9651"
---

# InventoryReserveUnknownSKU

## Meaning

The alert fires immediately on any increase in `unknown_sku` reservation
outcomes over the last 10 minutes.

A saga tried to reserve a SKU that has **no balance row in any warehouse**.
This is a data gap on the money path, never customer demand.

Checkout fails closed on unknown SKUs at session create **and** confirm
(`CheckoutAvailabilityUnknownSKU` covers that layer), so a reservation can
only hit this if the balance row disappeared **between** confirm's
availability check and the saga's `Reserve` — a seeding gap, a bad DELETE, or
a race with warehouse maintenance.

## Impact

The order fails with reason `UNKNOWN_SKU`
(payment voided, nothing reserved, no release needed), so no money or stock
is wrong — but a purchasable product just refused a real customer.

## Diagnosis

1. Find the failed orders in database `order` (cluster `product-db`). `orders.failure_code`
   and `order_status_history.reason_code` are both `UNKNOWN_SKU`:
   `SELECT id, failure_code, updated_at FROM orders WHERE failure_code = 'UNKNOWN_SKU' ORDER BY updated_at DESC LIMIT 20;`
   The SKU ids are in that order's `order_items.product_id`. The inventory span and the
   metric do not carry ids.
2. Confirm the gap: `SELECT * FROM inventory_balances WHERE sku_id = '<id>'`
   (cluster `product-db` in namespace `product`, database `inventory`) — expect zero rows.
3. Find out **how** the product became purchasable without a balance row:
   check `inventory_movements` for that `sku_id`. Movements with no balance row mean the
   row was deleted, because no movement records a delete. Then check product's catalog
   state.

## Mitigation

- Receive the stock through inventory: the Admin Portal, or
  `POST /inventory/v1/protected/receipts` with a staff token. This creates the balance row
  and its `RECEIVE` movement together. Do not insert the row with SQL, because the
  movement ledger would no longer match `on_hand`.
- The failed order does NOT self-heal (terminal). The shopper can re-order
  once the balance exists.

## Escalation

Each increase represents a distinct reservation attempt. Even one pages
at critical severity, so a threshold above zero would hide a failed order.

## Related

- `CheckoutAvailabilityUnknownSKU` — the same class one layer earlier
- [inventory.md](../../services/api/inventory.md) — tracked/untracked semantics
