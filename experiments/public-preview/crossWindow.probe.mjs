import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL, fileURLToPath } from 'node:url';
// P1 diagnostic only. P0 acceptance tests now live under tests/unit/storage and permissions.
const root = fileURLToPath(new URL('../../', import.meta.url));
const load = async (p) => import(pathToFileURL(root + p));
test('CONFIRMED: MCP introduction names an unregistered handoff tool', async () => {
  const { buildAgentIntroduction } = await load('src/context/context.ts');
  const { ORPHEUS_MCP_TOOLS } = await load('src/providers/mcp/orpheusMcpTools.ts');
  const text = buildAgentIntroduction(
    { id: 'a', alias: 'a', accountId: 'acc', provider: 'copilot' },
    [{ alias: 'b' }],
  );
  assert.match(text, /delegate_to_agent/);
  assert.equal(
    ORPHEUS_MCP_TOOLS.some((tool) => tool.name === 'delegate_to_agent'),
    false,
  );
  assert.equal(
    ORPHEUS_MCP_TOOLS.some((tool) => tool.name === 'delegate_task'),
    true,
  );
});
