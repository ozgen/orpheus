import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quotaRead, quotaUpdate } from '../../../src/providers/codex/codexQuota.ts';
import { hasQuotaData } from '../../../src/providers/provider.contract.ts';

const primary = { usedPercent: 25, windowDurationMins: 300, resetsAt: 1900000000 };
const secondary = { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1900600000 };

test('all buckets and both windows survive normalization without duplicating the legacy view', () => {
  const codex = { limitId: 'codex', primary, secondary };
  const info = quotaRead(
    {
      rateLimits: codex,
      rateLimitsByLimitId: {
        codex,
        review: { limitId: 'review', limitName: 'Review', primary: null, secondary },
      },
      ordinaryUsageAllowed: false,
    },
    123,
  )!;
  assert.equal(info.buckets.length, 2);
  assert.equal(info.buckets[0].primary?.remainingPercent, 75);
  assert.equal(info.buckets[0].secondary?.remainingPercent, 88);
  assert.equal(info.buckets[1].secondary?.resetsAt, 1900600000);
  assert.equal(info.ordinaryUsageAllowed, false);
  assert.equal(info.observedAt, 123);
});

test('secondary-only, spend-control and credit snapshots are usable without a primary window', () => {
  for (const data of [
    { secondary },
    { credits: { hasCredits: true, unlimited: false, balance: '12.30' } },
    {
      individualLimit: {
        unit: 'usd',
        limit: '100',
        used: '75.5',
        remainingPercent: 24.5,
        resetsAt: 1900000000,
      },
    },
  ])
    assert.equal(hasQuotaData(quotaRead({ rateLimits: data })), true);
  const info = quotaRead({
    rateLimits: {
      individualLimit: { limit: 'unlimited', used: '23', remainingPercent: 100, resetsAt: null },
    },
  })!;
  assert.equal(info.buckets[0].individualLimit?.remainingPercent, undefined);
  assert.equal(info.buckets[0].individualLimit?.resetsAt, undefined);
});

test('missing or malformed usage is unavailable, including empty snapshots from SIWC turns', () => {
  for (const value of [
    undefined,
    {},
    { rateLimits: { limitId: 'codex', primary: null, secondary: null } },
    { rateLimits: { primary: { usedPercent: '50' } } },
  ])
    assert.equal(hasQuotaData(quotaRead(value)), false);
  const info = quotaRead({
    rateLimits: { primary: { usedPercent: 0, resetsAt: null, windowDurationMins: null } },
  })!;
  assert.deepEqual(info.buckets[0].primary, {
    usedPercent: 0,
    remainingPercent: 100,
    resetsAt: undefined,
    windowDurationMins: undefined,
  });
});

test('sparse notifications preserve other buckets and windows and cannot infer ordinary usage recovery', () => {
  const previous = quotaRead(
    {
      ordinaryUsageAllowed: false,
      rateLimitsByLimitId: {
        codex: {
          primary,
          secondary,
          credits: { hasCredits: true, unlimited: false, balance: '5' },
        },
        review: { secondary },
      },
    },
    100,
  )!;
  const updated = quotaUpdate(
    previous,
    {
      rateLimits: {
        limitId: 'codex',
        primary: { ...primary, usedPercent: 10 },
        secondary: null,
        credits: null,
      },
    },
    200,
  )!;
  assert.equal(updated.buckets.length, 2);
  assert.equal(updated.buckets[0].primary?.usedPercent, 10);
  assert.deepEqual(updated.buckets[0].secondary, previous.buckets[0].secondary);
  assert.deepEqual(updated.buckets[0].credits, previous.buckets[0].credits);
  assert.equal(updated.ordinaryUsageAllowed, false);
  assert.equal(updated.observedAt, 200);
  assert.equal(
    quotaUpdate(updated, { rateLimits: { limitId: 'codex', primary: null, secondary: null } }, 300),
    updated,
  );
});

test('nullable spend-control state becomes unknown without inventing a recovery value', () => {
  const previous = quotaRead(
    { rateLimits: { limitId: 'codex', primary, spendControlReached: true } },
    100,
  )!;
  const updated = quotaUpdate(
    previous,
    { rateLimits: { limitId: 'codex', spendControlReached: null } },
    200,
  )!;
  assert.equal(updated.buckets[0].spendControlReached, undefined);
  assert.equal(updated.observedAt, 100);
});
