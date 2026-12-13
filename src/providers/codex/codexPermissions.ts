import type { PromptOptions } from '../provider.contract.ts';

/** Verified against SandboxMode, SandboxPolicy and AskForApproval from pinned 0.177.4. */
export const codexPermissionModes: {
  value: NonNullable<PromptOptions['permissionMode']>;
  label: string;
  description: string;
}[] = [
  {
    value: 'readOnly',
    label: 'Read-only',
    description: 'Read files; changes require native approval where allowed.',
  },
  {
    value: 'workspaceWrite',
    label: 'Workspace write',
    description:
      'Write in the selected workspace. Existing network and approval settings still apply.',
  },
  {
    value: 'dangerFullAccess',
    label: 'Full access',
    description:
      'No filesystem sandbox; commands can modify files outside the workspace and access the network.',
  },
];
export const codexApprovalPolicies: {
  value: NonNullable<PromptOptions['approvalPolicy']>;
  label: string;
  description: string;
}[] = [
  {
    value: 'on-request',
    label: 'Ask on request',
    description: 'Codex requests approval for escalation.',
  },
  {
    value: 'untrusted',
    label: 'Ask for untrusted commands',
    description: 'Native runtime reviews commands outside its trusted set.',
  },
  {
    value: 'never',
    label: 'Never ask',
    description: 'No interactive escalation. Commands that need approval fail.',
  },
];
