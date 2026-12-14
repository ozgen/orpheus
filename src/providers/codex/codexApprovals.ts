/** Shapes checked against `codex app-server generate-ts --experimental`, 0.177.4. */
export interface ApprovalOption {
  id: string;
  label: string;
  detail?: string;
  detailLabel?: string;
}

export interface NativeApprovalOption extends ApprovalOption {
  response: Record<string, unknown>;
}

function decisionLabel(decision: unknown): string | undefined {
  if (typeof decision === 'string')
    return (
      {
        accept: 'Allow once',
        acceptForSession: 'Allow for session',
        decline: 'Deny',
        cancel: 'Cancel turn',
      } as Record<string, string>
    )[decision];
  if (!decision || typeof decision !== 'object') return undefined;
  if ('acceptWithExecpolicyAmendment' in decision) {
    const rule = (
      decision as { acceptWithExecpolicyAmendment?: { execpolicy_amendment?: unknown } }
    ).acceptWithExecpolicyAmendment?.execpolicy_amendment;
    if (Array.isArray(rule) && rule.every((entry) => typeof entry === 'string'))
      return 'Allow & save rule';
  }
  if ('applyNetworkPolicyAmendment' in decision) {
    const rule = (
      decision as {
        applyNetworkPolicyAmendment?: {
          network_policy_amendment?: { host?: unknown; action?: unknown };
        };
      }
    ).applyNetworkPolicyAmendment?.network_policy_amendment;
    if (typeof rule?.host === 'string' && (rule.action === 'allow' || rule.action === 'deny'))
      return `${rule.action === 'allow' ? 'Allow' : 'Deny'} host`;
  }
  return undefined;
}

function decisionDetails(decision: unknown): Pick<ApprovalOption, 'detail' | 'detailLabel'> {
  if (!decision || typeof decision !== 'object') return {};
  if ('acceptWithExecpolicyAmendment' in decision)
    return {
      detailLabel: 'Proposed command rule',
      detail: JSON.stringify(
        (decision as { acceptWithExecpolicyAmendment: unknown }).acceptWithExecpolicyAmendment,
        null,
        2,
      ),
    };
  if ('applyNetworkPolicyAmendment' in decision)
    return {
      detailLabel: 'Proposed network rule',
      detail: JSON.stringify(
        (decision as { applyNetworkPolicyAmendment: unknown }).applyNetworkPolicyAmendment,
        null,
        2,
      ),
    };
  return {};
}

export function nativeApprovalOptions(method: string, params: unknown): NativeApprovalOption[] {
  const p = (params ?? {}) as Record<string, unknown>;
  if (method === 'mcpServer/elicitation/request') {
    const meta = p._meta as Record<string, unknown> | undefined;
    const schema = p.requestedSchema as
      { type?: unknown; properties?: unknown; required?: unknown } | undefined;
    // Codex tool approvals use an empty form; data-collection and URL elicitations need separate UI.
    if (
      p.mode !== 'form' ||
      meta?.codex_approval_kind !== 'mcp_tool_call' ||
      typeof meta.tool_name !== 'string' ||
      typeof p.serverName !== 'string' ||
      typeof p.message !== 'string' ||
      schema?.type !== 'object' ||
      !schema.properties ||
      typeof schema.properties !== 'object' ||
      Array.isArray(schema.properties) ||
      Object.keys(schema.properties).length !== 0 ||
      (schema.required !== undefined &&
        (!Array.isArray(schema.required) || schema.required.length !== 0))
    )
      return [];
    return [
      {
        id: 'accept',
        label: 'Allow once',
        detailLabel: 'MCP tool call',
        detail: JSON.stringify(
          { server: p.serverName, tool: meta.tool_name, arguments: meta.tool_params },
          null,
          2,
        ),
        response: { action: 'accept', content: {}, _meta: null },
      },
      { id: 'decline', label: 'Deny', response: { action: 'decline', content: null, _meta: null } },
      { id: 'cancel', label: 'Cancel', response: { action: 'cancel', content: null, _meta: null } },
    ];
  }
  if (method === 'item/permissions/requestApproval') {
    const requested = (p.permissions ?? {}) as Record<string, unknown>;
    const permissions = Object.fromEntries(
      ['network', 'fileSystem']
        .filter((key) => requested[key] != null)
        .map((key) => [key, requested[key]]),
    );
    return [
      { id: 'grant-turn', label: 'Allow this turn', response: { permissions, scope: 'turn' } },
      {
        id: 'grant-session',
        label: 'Allow this session',
        response: { permissions, scope: 'session' },
      },
      {
        id: 'grant-turn-reviewed',
        label: 'This turn, with review',
        response: { permissions, scope: 'turn', strictAutoReview: true },
      },
      {
        id: 'grant-session-reviewed',
        label: 'This session, with review',
        response: { permissions, scope: 'session', strictAutoReview: true },
      },
      { id: 'decline', label: 'Deny', response: { permissions: {}, scope: 'turn' } },
    ];
  }
  if (
    !['item/commandExecution/requestApproval', 'item/fileChange/requestApproval'].includes(method)
  )
    return [];
  let decisions: unknown[] = ['accept', 'acceptForSession', 'decline', 'cancel'];
  if (method === 'item/commandExecution/requestApproval') {
    if (Array.isArray(p.availableDecisions)) decisions = p.availableDecisions;
    else {
      if (p.proposedExecpolicyAmendment)
        decisions.push({
          acceptWithExecpolicyAmendment: { execpolicy_amendment: p.proposedExecpolicyAmendment },
        });
      if (Array.isArray(p.proposedNetworkPolicyAmendments))
        for (const amendment of p.proposedNetworkPolicyAmendments)
          decisions.push({ applyNetworkPolicyAmendment: { network_policy_amendment: amendment } });
    }
  }
  return decisions.flatMap((decision, index) => {
    const label = decisionLabel(decision);
    return label
      ? [
          {
            id: typeof decision === 'string' ? decision : `decision-${index}`,
            label,
            ...decisionDetails(decision),
            response: { decision },
          },
        ]
      : [];
  });
}

export function nativeApprovalResponse(
  method: string,
  params: unknown,
  selection: boolean | string,
): Record<string, unknown> {
  const choices = nativeApprovalOptions(method, params);
  const id =
    selection === true
      ? 'accept'
      : selection === false || selection === 'deny'
        ? 'decline'
        : selection === 'approve'
          ? 'accept'
          : selection;
  const selected = choices.find((choice) => choice.id === id);
  if (selected) return selected.response;
  // Invalid, stale or unavailable choices can never grant permissions.
  if (method === 'mcpServer/elicitation/request')
    return { action: 'decline', content: null, _meta: null };
  return method === 'item/permissions/requestApproval'
    ? { permissions: {}, scope: 'turn' }
    : { decision: 'decline' };
}
