import type { AgentStore } from '../agents/agents.ts';
import type { SessionStore } from '../sessions/sessions.ts';
import type { ProviderAdapter, StreamEvent } from '../providers/provider.contract.ts';

export type AdapterResolver = (accountId: string) => ProviderAdapter;

export class Orchestration {
  private readonly agents: AgentStore;
  private readonly sessions: SessionStore;
  private readonly getAdapter: AdapterResolver;

  constructor(agents: AgentStore, sessions: SessionStore, getAdapter: AdapterResolver) {
    this.agents = agents;
    this.sessions = sessions;
    this.getAdapter = getAdapter;
  }

  async *handlePrompt(
    sessionId: string,
    agentAlias: string,
    text: string,
  ): AsyncGenerator<StreamEvent> {
    const agent = await this.agents.resolve(agentAlias);
    const adapter = this.getAdapter(agent.accountId);
    const existingThreadRef = await this.sessions.getThreadRef(sessionId, agent.id);

    await this.sessions.appendHistory(sessionId, {
      agentId: agent.id,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    });

    const { threadRef } = await adapter.submitPrompt(existingThreadRef, text);
    await this.sessions.setThreadRef(sessionId, agent.id, threadRef);

    let fullText = '';
    for await (const event of adapter.streamResponse(threadRef)) {
      if (event.type === 'delta') {
        fullText += event.text;
      }
      yield event;
    }

    await this.sessions.appendHistory(sessionId, {
      agentId: agent.id,
      role: 'assistant',
      content: fullText,
      timestamp: new Date().toISOString(),
    });
  }

  async cancel(sessionId: string, agentAlias: string): Promise<void> {
    const agent = await this.agents.resolve(agentAlias);
    const adapter: ProviderAdapter = this.getAdapter(agent.accountId);
    const threadRef = await this.sessions.getThreadRef(sessionId, agent.id);
    if (!threadRef) {
      throw new Error(
        `No active thread to cancel for agent "${agentAlias}" in session ${sessionId}`,
      );
    }
    if (!adapter.capabilities.cancel || !adapter.cancel) {
      throw new Error(`Provider for agent "${agentAlias}" does not support cancellation`);
    }
    await adapter.cancel(threadRef);
  }
}
