import assert from 'node:assert/strict';
import test from 'node:test';
import { isDrivePath } from '../../../src/permissions/repositories.ts';

test('Windows repository paths require a drive and reject streams, device and share paths', () => {
  for (const path of ['C:/Projects/web client', 'd:\\Projects\\api']) assert.ok(isDrivePath(path));
  for (const path of [
    '/api',
    'C:api',
    'C:/api:file',
    '//host/share',
    '\\\\host\\share',
    '\\\\?\\C:\\api',
  ])
    assert.equal(isDrivePath(path), false, path);
});
