import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nativeApprovalOptions,
  nativeApprovalResponse,
} from '../../../src/providers/codex/codexApprovals.ts';

const command = 'item/commandExecution/requestApproval';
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
