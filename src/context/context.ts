import type { Agent } from '../agents/agents.types.ts';
import type { CollaborationPlan, PlanTask } from '../sessions/sessions.types.ts';

export interface TeammateInfo {
  alias: string;
  displayName?: string;
  role?: string;
}

// Injected once per thread to avoid repeating the introduction on every turn.
export function buildAgentIntroduction(self: Agent, teammates: TeammateInfo[]): string {
  const lines: string[] = [];
  lines.push(`You are "${self.alias}" in Orpheus, a local-first multi-agent orchestration tool.`);
  if (self.displayName) lines.push(`Display name: ${self.displayName}.`);
  if (self.provider === 'antigravity') {
    lines.push(
      'Gemini (Antigravity) conversation only. File, terminal, web, MCP and delegation tools are disabled.',
    );
    if (self.role) lines.push(`Role/responsibility: ${self.role}.`);
    return lines.join('\n');
  }
  lines.push(
    'Your Orpheus identity and teammates are separate from native Codex subagents. Use delegate_to_agent for Orpheus handoffs.',
  );
  if (teammates.length === 0)
    lines.push('No authorized Orpheus teammates are currently available.');
  if (self.role) lines.push(`Role/responsibility: ${self.role}.`);

  const roster = buildTeammatesRoster(teammates);
  if (roster) {
    lines.push('');
    lines.push(roster);
  }

  return lines.join('\n');
}

export function buildTeammatesRoster(teammates: TeammateInfo[]): string {
  if (teammates.length === 0) return '';
  const lines: string[] = ['Other agents configured and available in Orpheus right now:'];
  for (const teammate of teammates) {
    const roleSuffix = teammate.role ? ` — ${teammate.role}` : '';
    lines.push(`- @${teammate.alias}${roleSuffix}`);
  }
  lines.push('');
  lines.push(
    "You can hand off a task to one of them yourself by calling the delegate_to_agent tool with their alias and a concise task description. Orpheus routes an approved delegation as a real handoff to that agent's own independent conversation — it is not you pretending to be them.",
  );
  return lines.join('\n');
}

// Share only the task description and attribution, never the delegating agent's transcript.
export function buildTaskRelevantSummary(fromAgent: Agent, taskDescription: string): string {
  return `Delegated by @${fromAgent.alias}:\n${taskDescription}`;
}

// Objective, this task, and completed prerequisite results only — never the full transcript.
export function buildPlanTaskPrompt(task: PlanTask, plan: CollaborationPlan): string {
  const lines = [
    `Objective: ${plan.objective}`,
    `Task: ${task.description}`,
    `Acceptance criteria: ${task.acceptanceCriteria}`,
  ];
  for (const depId of task.dependsOn ?? []) {
    const result = plan.execution?.taskRuns[depId]?.resultSummary;
    if (result) lines.push('', `Prerequisite "${depId}" result:`, result);
  }
  return lines.join('\n');
}
