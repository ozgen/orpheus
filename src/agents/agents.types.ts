import type { ProviderId } from '../accounts/accounts.types.ts';

export interface Agent {
  id: string;
  alias: string;
  accountId: string;
  provider: ProviderId;
  instructions?: string;
  model?: string;
  reasoningEffort?: string;
}
