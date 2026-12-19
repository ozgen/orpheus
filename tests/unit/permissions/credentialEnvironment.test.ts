import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeEnvironment } from '../../../src/providers/claude/claudeRuntime.ts';
import { copilotEnvironment } from '../../../src/providers/copilot/copilotAuth.ts';
import { codexEnvironment } from '../../../src/providers/codex/codexAdapter.ts';

for (const platform of ['darwin', 'linux', 'win32'] as const) {
  test(`${platform}: provider environments exclude credential and directory overrides`, () => {
    const source = {
      PATH: '/native',
      Path: '/other',
      HOME: '/home',
      SystemRoot: 'C:\\Windows',
      DBUS_SESSION_BUS_ADDRESS: 'native-session',
      Anthropic_Api_Key: 'synthetic',
      Claude_Config_Dir: 'other',
      Github_Token: 'synthetic',
      Copilot_Home: 'other',
      Openai_Api_Key: 'synthetic',
      Codex_Home: 'other',
      Access_Token: 'synthetic',
    };
    const claude = claudeEnvironment('/owned', source, platform);
    const copilot = copilotEnvironment(source, platform);
    const codex = codexEnvironment(source, platform);
    assert.equal(claude.CLAUDE_CONFIG_DIR, '/owned');
    assert.ok(
      !Object.keys(claude).some(
        (k) => /^(anthropic_api_key|claude_config_dir)$/i.test(k) && k !== 'CLAUDE_CONFIG_DIR',
      ),
    );
    assert.ok(!Object.keys(copilot).some((k) => /^(github_token|copilot_home)$/i.test(k)));
    assert.ok(
      !Object.keys(codex).some((k) => /^(openai_api_key|codex_home|access_token)$/i.test(k)),
    );
    for (const env of [claude, copilot, codex]) {
      assert.equal(env.HOME, '/home');
      assert.equal(env.DBUS_SESSION_BUS_ADDRESS, 'native-session');
      if (platform === 'win32') {
        assert.equal(Object.keys(env).filter((k) => k.toLowerCase() === 'path').length, 1);
        assert.equal(env.SYSTEMROOT, 'C:\\Windows');
      }
    }
    assert.equal(source.Anthropic_Api_Key, 'synthetic');
  });
}
