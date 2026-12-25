---
type: service-api
summary: "What the cart service promises its callers."
---

# Cart service

The contract of the cart service for the services that call it.

## Requests

A caller MUST send an idempotency key and SHOULD retry on 503.
