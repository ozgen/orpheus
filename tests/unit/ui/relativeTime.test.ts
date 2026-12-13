import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRelativeTime } from '../../../src/ui/relativeTime.ts';

const NOW = new Date('2024-06-15T12:00:00.000Z').getTime();

test('just now for sub-minute differences', () => {
  const iso = new Date(NOW - 10_000).toISOString();
  assert.equal(formatRelativeTime(iso, NOW), 'Just now');
});

test('minutes ago', () => {
  const iso = new Date(NOW - 5 * 60_000).toISOString();
  assert.equal(formatRelativeTime(iso, NOW), '5m ago');
});

test('hours ago', () => {
  const iso = new Date(NOW - 3 * 3_600_000).toISOString();
  assert.equal(formatRelativeTime(iso, NOW), '3h ago');
});

test('days ago', () => {
  const iso = new Date(NOW - 2 * 86_400_000).toISOString();
  assert.equal(formatRelativeTime(iso, NOW), '2d ago');
});

test('falls back to a locale date beyond the week cutoff', () => {
  const then = NOW - 10 * 86_400_000;
  const iso = new Date(then).toISOString();
  assert.equal(formatRelativeTime(iso, NOW), new Date(then).toLocaleDateString());
});

test('returns empty string for an unparseable timestamp', () => {
  assert.equal(formatRelativeTime('not-a-date', NOW), '');
});
