import type { PermissionRequest, PermissionRequestResult } from '@microsoft/copilot-sdk';
import type { PromptOptions } from '../provider.contract.ts';

export type CopilotApprovalDecision = 'approve' | 'approve-session' | 'deny';

export const copilotPermissionModes: {
  value: NonNullable<PromptOptions['permissionMode']>;
  label: string;
  description: string;
}[] = [
  {
    value: 'readOnly',
    label: 'Ask for approval',
    description: 'Copilot manual tool approvals; not a filesystem sandbox.',
  },
  {
    value: 'workspaceWrite',
    label: 'Assisted approvals',
    description: 'Copilot reviews requests to reduce prompts; not a security boundary.',
  },
  {
    value: 'dangerFullAccess',
    label: 'Allow all tools',
    description:
      'Automatically approve tools, file access and network requests. Managed restrictions still apply.',
  },
];

export function copilotSessionApproval(
  request: PermissionRequest,
): PermissionRequestResult | undefined {
  if (
    ('managedApprovalRequired' in request && request.managedApprovalRequired) ||
    ('requestSandboxBypass' in request && request.requestSandboxBypass)
  )
    return undefined;
  if (request.kind === 'shell' && request.canOfferSessionApproval && request.commands.length) {
    return {
      kind: 'approve-for-session',
      approval: {
        kind: 'commands',
        commandIdentifiers: request.commands.map((command) => command.identifier),
      },
    };
  }
  if (request.kind === 'write' && request.canOfferSessionApproval)
    return { kind: 'approve-for-session', approval: { kind: 'write' } };
  return undefined;
}

export function copilotApprovalOptions(request: PermissionRequest) {
  const options = [
    {
      id: 'approve',
      label: 'Approve once',
      detail: JSON.stringify(request, null, 2),
      detailLabel: 'Copilot request',
    },
  ];
  if (copilotSessionApproval(request))
    options.push({
      id: 'approve-session',
      label:
        request.kind === 'shell'
          ? 'Allow these commands for this session'
          : 'Allow file writes for this session',
      detail:
        request.kind === 'shell'
          ? `Allows every invocation of these command identifiers, not just these arguments: ${request.commands.map((command) => command.identifier).join(', ')}`
          : 'Allows file writes for the rest of this Copilot session.',
      detailLabel: 'Session approval scope',
    });
  options.push({ id: 'deny', label: 'Deny', detail: '', detailLabel: '' });
  return options;
}
