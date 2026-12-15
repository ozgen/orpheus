import type { QuotaBucket, QuotaInfo, QuotaWindow } from '../provider.contract.ts';

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function window(value: unknown): QuotaWindow | undefined {
  const data = record(value);
  const usedPercent = number(data?.usedPercent);
  if (usedPercent === undefined) return undefined;
  return {
    usedPercent,
    remainingPercent: Math.max(0, 100 - usedPercent),
    windowDurationMins: number(data?.windowDurationMins),
    resetsAt: number(data?.resetsAt),
  };
}

function bucket(value: unknown, id?: string): QuotaBucket | undefined {
  const data = record(value);
  if (!data) return undefined;
  const credits = record(data.credits);
  const individual = record(data.individualLimit);
  return {
    id: string(data.limitId) ?? id,
    name: string(data.limitName),
    primary: window(data.primary),
    secondary: window(data.secondary),
    credits:
      credits && typeof credits.hasCredits === 'boolean' && typeof credits.unlimited === 'boolean'
        ? {
            hasCredits: credits.hasCredits,
            unlimited: credits.unlimited,
            balance: string(credits.balance),
          }
        : undefined,
    individualLimit:
      individual && typeof individual.limit === 'string' && typeof individual.used === 'string'
        ? {
            unit: string(individual.unit),
            limit: individual.limit,
            used: individual.used,
            remainingPercent:
              individual.limit === 'unlimited' ? undefined : number(individual.remainingPercent),
            resetsAt: number(individual.resetsAt),
          }
        : undefined,
    spendControlReached:
      typeof data.spendControlReached === 'boolean' ? data.spendControlReached : undefined,
    rateLimitReachedType: string(data.rateLimitReachedType),
  };
}

export function quotaRead(value: unknown, observedAt = Date.now()): QuotaInfo | undefined {
  const data = record(value);
  if (!data) return undefined;
  const byId = record(data.rateLimitsByLimitId);
  const buckets = Object.entries(byId ?? {}).flatMap(([id, value]) => {
    const parsed = bucket(value, id);
    return parsed ? [parsed] : [];
  });
  const legacy = bucket(data.rateLimits);
  if (
    legacy &&
    (buckets.length === 0 ||
      (legacy.id !== undefined && !buckets.some((entry) => entry.id === legacy.id)))
  )
    buckets.unshift(legacy);
  if (buckets.length === 0) return undefined;
  return {
    buckets,
    ordinaryUsageAllowed:
      typeof data.ordinaryUsageAllowed === 'boolean' ? data.ordinaryUsageAllowed : undefined,
    observedAt,
    raw: value,
  };
}

export function quotaUpdate(
  previous: QuotaInfo | undefined,
  value: unknown,
  observedAt = Date.now(),
): QuotaInfo | undefined {
  const next = bucket(record(value)?.rateLimits);
  if (!next) return previous;
  const buckets = [...(previous?.buckets ?? [])];
  const index = buckets.findIndex((entry) => entry.id === next.id);
  const reportedUsage = hasQuotaData({ buckets: [next], observedAt, raw: value });
  if (!reportedUsage && (index < 0 || buckets[index].spendControlReached === undefined))
    return previous;
  if (index < 0) buckets.push(next);
  else {
    // Notifications are sparse; null windows and account metadata do not erase known values.
    buckets[index] = {
      ...buckets[index],
      ...Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)),
      spendControlReached: next.spendControlReached,
    };
  }
  return {
    ...previous,
    buckets,
    observedAt: reportedUsage ? observedAt : previous!.observedAt,
    raw: value,
  };
}

export function hasQuotaData(info: QuotaInfo | undefined): boolean {
  return (
    info?.ordinaryUsageAllowed !== undefined ||
    !!info?.buckets.some(
      (entry) =>
        entry.primary ||
        entry.secondary ||
        entry.credits ||
        entry.individualLimit ||
        entry.spendControlReached !== undefined ||
        entry.rateLimitReachedType,
    )
  );
}
