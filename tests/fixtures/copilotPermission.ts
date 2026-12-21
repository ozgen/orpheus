import type { PermissionRequest } from '@microsoft/copilot-sdk';

export const copilotShellRequest = {
  kind: 'shell',
  fullCommandText: 'git status --short && git diff HEAD',
  intention: 'Review repository changes',
  canOfferSessionApproval: false,
  commands: [{ identifier: 'git', readOnly: true }],
  hasWriteFileRedirection: false,
  possiblePaths: [],
  possibleUrls: [],
} satisfies PermissionRequest;
