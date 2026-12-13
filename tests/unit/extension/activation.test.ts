import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activate, deactivate } from '../../../src/extension.ts';

/**
 * Unit test of the `activate`/`deactivate` functions only, run directly via
 * Node — NOT a VS Code Extension Host activation test. It never loads the
 * real `vscode` module, never runs inside a real extension host, and proves
 * nothing about Marketplace install/activation behavior.
 */
test('activate() does not throw given a minimal fake ExtensionContext', () => {
  const fakeContext = {} as never;
  assert.doesNotThrow(() => activate(fakeContext));
});

test('deactivate() does not throw', () => {
  assert.doesNotThrow(() => deactivate());
});
