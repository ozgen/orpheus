import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseCodexAuthenticationMethod,
  SIWC_AUTHENTICATION_ENABLED,
} from '../../../src/providers/codex/codexAccess.ts';

test('SIWC is disabled by default for new Codex accounts', () => {
  assert.equal(SIWC_AUTHENTICATION_ENABLED, false);
});

test('chooseCodexAuthenticationMethod skips the picker and returns native when SIWC is disabled', async () => {
  let shown = false;
  const method = await chooseCodexAuthenticationMethod(async () => {
    shown = true;
    return 'siwc';
  }, false);
  assert.equal(method, 'native');
  assert.equal(shown, false, 'the picker must not be shown when SIWC is disabled');
});

test('chooseCodexAuthenticationMethod shows the picker and returns its choice when SIWC is enabled', async () => {
  let shown = false;
  const method = await chooseCodexAuthenticationMethod(async () => {
    shown = true;
    return 'siwc';
  }, true);
  assert.equal(method, 'siwc');
  assert.equal(shown, true);
});

test('chooseCodexAuthenticationMethod defaults to the real SIWC_AUTHENTICATION_ENABLED flag when not overridden', async () => {
  let shown = false;
  const method = await chooseCodexAuthenticationMethod(async () => {
    shown = true;
    return 'siwc';
  });
  assert.equal(method, 'native');
  assert.equal(shown, false);
});
