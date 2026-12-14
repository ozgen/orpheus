import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nativeApprovalOptions,
  nativeApprovalResponse,
} from '../../../src/providers/codex/codexApprovals.ts';

const command = 'item/commandExecution/requestApproval';
const mcp = 'mcpServer/elicitation/request';
const mcpParams = {
  threadId: 'thread-1',
  turnId: 'turn-1',
  serverName: 'orpheus',
  environmentId: null,
  mode: 'form',
  message: 'Allow the orpheus MCP server to run tool "delegate_task"?',
  requestedSchema: { type: 'object', properties: {} },
  _meta: {
    codex_approval_kind: 'mcp_tool_call',
    tool_name: 'delegate_task',
    tool_params: { alias: 'reviewer', task: 'Review the diff' },
    persist: ['session', 'always'],
  },
};

test('Codex MCP tool approval exposes arguments and grants only one invocation', () => {
  const options = nativeApprovalOptions(mcp, mcpParams);
  assert.deepEqual(
    options.map((option) => option.id),
    ['accept', 'decline', 'cancel'],
  );
  assert.deepEqual(JSON.parse(options[0].detail!), {
    server: 'orpheus',
    tool: 'delegate_task',
    arguments: { alias: 'reviewer', task: 'Review the diff' },
  });
  assert.deepEqual(nativeApprovalResponse(mcp, mcpParams, 'accept'), {
    action: 'accept',
    content: {},
    _meta: null,
  });
  assert.deepEqual(nativeApprovalResponse(mcp, mcpParams, 'cancel'), {
    action: 'cancel',
    content: null,
    _meta: null,
  });
  for (const selection of [false, 'decline', 'acceptForSession', 'invented'])
    assert.deepEqual(nativeApprovalResponse(mcp, mcpParams, selection), {
      action: 'decline',
      content: null,
      _meta: null,
    });
});

test('unsupported MCP elicitations cannot be accepted as tool approvals', () => {
  for (const params of [
    {},
    { ...mcpParams, mode: 'url', url: 'https://example.com' },
    { ...mcpParams, _meta: null },
    { ...mcpParams, _meta: { codex_approval_kind: 'browser_auth' } },
    {
      ...mcpParams,
      requestedSchema: { type: 'object', properties: { secret: { type: 'string' } } },
    },
    { ...mcpParams, requestedSchema: { type: 'object', properties: {}, required: ['secret'] } },
  ]) {
    assert.deepEqual(nativeApprovalOptions(mcp, params), []);
    assert.deepEqual(nativeApprovalResponse(mcp, params, true), {
      action: 'decline',
      content: null,
      _meta: null,
    });
  }
});

test('only provider-offered command decisions are presented and their payloads remain unchanged', () => {
  const amendment = { acceptWithExecpolicyAmendment: { execpolicy_amendment: ['npm', 'test'] } };
  const network = {
    applyNetworkPolicyAmendment: {
      network_policy_amendment: { host: 'example.com', action: 'allow' },
    },
  };
  const params = { availableDecisions: ['acceptForSession', amendment, network, 'cancel'] };
  const options = nativeApprovalOptions(command, params);
  assert.equal(options.length, 4);
  assert.equal(
    options.some((option) => option.id === 'accept'),
    false,
  );
  assert.deepEqual(nativeApprovalResponse(command, params, options[1].id), { decision: amendment });
  assert.deepEqual(nativeApprovalResponse(command, params, options[2].id), { decision: network });
  assert.deepEqual(nativeApprovalResponse(command, params, 'invented'), { decision: 'decline' });
});
test('file-change decisions include the native session and cancellation options', () => {
  assert.deepEqual(
    nativeApprovalOptions('item/fileChange/requestApproval', {}).map((option) => option.id),
    ['accept', 'acceptForSession', 'decline', 'cancel'],
  );
});
test('permission grants contain only requested permissions and the selected native scope/review flag', () => {
  const method = 'item/permissions/requestApproval';
  const params = { permissions: { network: { enabled: true }, fileSystem: null } };
  assert.deepEqual(nativeApprovalResponse(method, params, 'grant-session-reviewed'), {
    permissions: { network: { enabled: true } },
    scope: 'session',
    strictAutoReview: true,
  });
  assert.deepEqual(nativeApprovalResponse(method, params, false), {
    permissions: {},
    scope: 'turn',
  });
});

test('persistent command rules use concise labels and complete expandable details without changing native semantics', () => {
  const rule = ['sh', '-c', 'a very long shell command with spaces and arguments'];
  const decision = { acceptWithExecpolicyAmendment: { execpolicy_amendment: rule } };
  const params = { availableDecisions: [decision] };
  const option = nativeApprovalOptions(command, params)[0];
  assert.equal(option.label, 'Allow & save rule');
  assert.ok(!option.label.includes('shell command'));
  assert.deepEqual(JSON.parse(option.detail!), decision.acceptWithExecpolicyAmendment);
  assert.equal(option.detailLabel, 'Proposed command rule');
  assert.deepEqual(nativeApprovalResponse(command, params, option.id), { decision });
});
