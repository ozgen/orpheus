import { createHash, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import type { SecretStore } from '../../accounts/secretStore.types.ts';

export interface NativeExecutionGrant {
  id: string;
  accountId: string;
  workspace: string;
  configuration: string;
  createdAt: string;
  revokedAt?: string;
  reason?: string;
}

const KEY = 'orpheus.claude-native-execution-authorizations.v1';

// Identifies the native runtime a grant was given for; any change re-asks rather than
// silently reusing consent against a different executable, version or auth method.
export function nativeExecutionConfiguration(status: {
  executable?: string;
  version?: string;
  authMethod?: string;
  configDirectory?: string;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        status.executable ?? null,
        status.version ?? null,
        status.authMethod ?? null,
        status.configDirectory ?? null,
      ]),
    )
    .digest('hex');
}

function isValidGrant(value: unknown): value is NativeExecutionGrant {
  const g = value as Partial<NativeExecutionGrant> | null;
  return (
    !!g &&
    typeof g.id === 'string' &&
    typeof g.accountId === 'string' &&
    typeof g.workspace === 'string' &&
    typeof g.configuration === 'string' &&
    typeof g.createdAt === 'string' &&
    (g.revokedAt === undefined || typeof g.revokedAt === 'string')
  );
}

// Only skips the "run in native mode?" confirmation dialog for a matching account and
// workspace. Workspace trust, the inference/billing gate, delegation authorization and
// permission-ceiling checks are all enforced elsewhere and are never bypassed by a grant here.
export class NativeExecutionAuthorization {
  private readonly secrets: SecretStore;
  private readonly sessionGrants = new Set<string>();
  private tail: Promise<unknown> = Promise.resolve();

  constructor(secrets: SecretStore) {
    this.secrets = secrets;
  }

  private exclusive<T>(action: () => Promise<T>): Promise<T> {
    const next = this.tail.catch(() => {}).then(action);
    this.tail = next;
    return next;
  }

  // Lenient by design: unreadable/corrupt storage just means "ask again", not a crash and
  // not a silently-granted bypass.
  private async load(): Promise<NativeExecutionGrant[]> {
    try {
      const raw = await this.secrets.get(KEY);
      if (raw === undefined) return [];
      const value = JSON.parse(raw) as { version?: number; grants?: unknown[] };
      if (value.version !== 1 || !Array.isArray(value.grants)) return [];
      return value.grants.filter(isValidGrant);
    } catch {
      return [];
    }
  }

  private async save(grants: NativeExecutionGrant[]): Promise<void> {
    await this.secrets.store(KEY, JSON.stringify({ version: 1, grants }));
  }

  allowSession(sessionId: string, accountId: string): void {
    this.sessionGrants.add(`${sessionId}:${accountId}`);
  }

  async allowWorkspace(accountId: string, workspace: string, configuration: string): Promise<void> {
    const canonical = realpathSync(workspace);
    await this.exclusive(async () => {
      const grants = await this.load();
      if (
        !grants.some(
          (g) =>
            !g.revokedAt &&
            g.accountId === accountId &&
            g.workspace === canonical &&
            g.configuration === configuration,
        )
      )
        grants.push({
          id: randomUUID(),
          accountId,
          workspace: canonical,
          configuration,
          createdAt: new Date().toISOString(),
        });
      await this.save(grants);
    });
  }

  async isGranted(
    sessionId: string,
    accountId: string,
    workspace: string | undefined,
    configuration: string,
  ): Promise<boolean> {
    if (this.sessionGrants.has(`${sessionId}:${accountId}`)) return true;
    if (!workspace) return false;
    const canonical = realpathSync(workspace);
    return this.exclusive(async () => {
      const grants = await this.load();
      let changed = false;
      for (const g of grants)
        if (
          !g.revokedAt &&
          g.accountId === accountId &&
          g.workspace === canonical &&
          g.configuration !== configuration
        ) {
          g.revokedAt = new Date().toISOString();
          g.reason = 'Account, runtime or security configuration changed';
          changed = true;
        }
      if (changed) await this.save(grants);
      return grants.some(
        (g) =>
          !g.revokedAt &&
          g.accountId === accountId &&
          g.workspace === canonical &&
          g.configuration === configuration,
      );
    });
  }

  async list(): Promise<NativeExecutionGrant[]> {
    return this.exclusive(() => this.load());
  }

  async revoke(id: string): Promise<void> {
    await this.exclusive(async () => {
      const grants = await this.load();
      const grant = grants.find((g) => g.id === id);
      if (!grant) throw new Error('Native execution authorization no longer exists');
      grant.revokedAt = new Date().toISOString();
      grant.reason = 'Revoked by user';
      await this.save(grants);
    });
  }

  // Called on reauthentication/removal: a changed account identity must re-ask, not silently
  // keep running under consent given for a different login.
  async invalidateAccount(accountId: string, reason: string): Promise<void> {
    for (const key of this.sessionGrants)
      if (key.endsWith(`:${accountId}`)) this.sessionGrants.delete(key);
    await this.exclusive(async () => {
      const grants = await this.load();
      let changed = false;
      for (const g of grants)
        if (!g.revokedAt && g.accountId === accountId) {
          g.revokedAt = new Date().toISOString();
          g.reason = reason;
          changed = true;
        }
      if (changed) await this.save(grants);
    });
  }
}
