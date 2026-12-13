import type { Agent } from '../agents/agents.types.ts';
import type { PromptOptions } from '../providers/provider.contract.ts';

export interface AgentPermissionOverride {
  permissionMode?: PromptOptions['permissionMode'];
  approvalPolicy?: PromptOptions['approvalPolicy'];
}

export function effectiveAgentPermissions(
  agent: Agent,
  override?: AgentPermissionOverride,
  workspaceFree = false,
) {
  if (workspaceFree)
    return {
      permissionMode: 'readOnly' as const,
      approvalPolicy: 'never' as const,
      networkAccess: false,
    };
  const permissionMode = override?.permissionMode ?? agent.permissionMode ?? 'readOnly';
  const approvalPolicy = override?.approvalPolicy ?? agent.approvalPolicy ?? 'on-request';
  if (
    !['readOnly', 'workspaceWrite', 'dangerFullAccess'].includes(permissionMode) ||
    !['untrusted', 'on-request', 'never'].includes(approvalPolicy)
  )
    throw new Error('Unsupported Codex permission settings');
  return {
    permissionMode,
    approvalPolicy,
    networkAccess: permissionMode === 'dangerFullAccess' || (agent.networkAccess ?? false),
  };
}
