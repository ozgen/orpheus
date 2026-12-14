import { test } from 'node:test';

// Requires ORPHEUS_LIVE_CODEX=1 and the user's interactive SIWC sign-in.
const live = process.env.ORPHEUS_LIVE_CODEX === '1';

test(
  'live Codex round trip (requires an authenticated SIWC session)',
  { skip: !live },
  async () => {
    throw new Error(
      'Not implemented: requires a real signed-in account; run with explicit user involvement.',
    );
  },
);
