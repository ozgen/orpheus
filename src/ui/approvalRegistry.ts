/**
 * Tracks in-flight inline-approval requests. Pure bookkeeping — no `vscode`
 * import, no DOM — so the full lifecycle (simultaneous requests, duplicate
 * responses, bulk rejection on cancel/disconnect/disposal) is unit-testable
 * without a real VS Code instance.
 */
export interface PendingApproval {
  options?: { id: string; label: string; detail?: string; detailLabel?: string }[];
  taskId?: string;
  itemId?: string;
  turnId?: string;
  command?: string;
  cwd?: string;
  reason?: string;
  context?: Record<string, unknown>;
  requestedAt?: number;
  requestId: string;
  accountId: string;
  /** Resolved defensively from the request's params; absent if genuinely unresolvable — never guessed. */
  agentId?: string;
  agentAlias?: string;
  sessionId?: string;
  threadId?: string;
  method: string;
  summary: string;
}

interface Entry {
  approval: PendingApproval;
  resolve: (decision: boolean | string) => void;
}

export class ApprovalRegistry {
  private readonly entries = new Map<string, Entry>();

  register(approval: PendingApproval): Promise<boolean | string> {
    if (this.entries.has(approval.requestId))
      throw new Error('Duplicate approval request identity');
    return new Promise<boolean | string>((resolve) => {
      this.entries.set(approval.requestId, { approval, resolve });
    });
  }

  /** Returns false (no-op) for an unknown or already-resolved requestId — never throws. */
  resolve(requestId: string, decision: string): boolean {
    const entry = this.entries.get(requestId);
    if (!entry) return false;
    if (entry.approval.options && !entry.approval.options.some((option) => option.id === decision))
      return false;
    if (!entry.approval.options && !['approve', 'deny'].includes(decision)) return false;
    this.entries.delete(requestId);
    entry.resolve(entry.approval.options ? decision : decision === 'approve');
    return true;
  }

  /** Resolves (as denied) every entry matching `predicate`, or every entry when omitted. */
  rejectAll(predicate?: (approval: PendingApproval) => boolean): void {
    for (const [requestId, entry] of this.entries) {
      if (!predicate || predicate(entry.approval)) {
        this.entries.delete(requestId);
        entry.resolve(false);
      }
    }
  }

  list(): PendingApproval[] {
    return [...this.entries.values()].map((entry) => entry.approval);
  }
}
