import { test } from 'node:test';

/**
 * Real-provider integration tier. Gated behind ORPHEUS_LIVE_CODEX=1, which is
 * unset in this sandboxed environment — reported as a visible, explained
 * skip, never silently omitted and never treated as a pass. Exercising this
 * requires the user's own interactive SIWC sign-in; see src/providers/codex/codexAuth.ts.
 */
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
