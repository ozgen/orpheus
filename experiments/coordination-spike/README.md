# Coordination spike

```sh
node --experimental-strip-types --test experiments/coordination-spike/coordination.test.mjs
```

Requires the existing Node test setup and permission to bind a local loopback port.
Uses temporary files and two workers, existing P0 ownership code, real orchestration
with fake adapters and a transient socket mutex. No database or provider operation.
Not imported by production. The harness supplies the endpoint; no production port
assignment, security publication protocol or migration is implemented.

See the [comparison and results](../../specs/001-orpheus-foundation/research.md#coordination-feasibility-spike).
