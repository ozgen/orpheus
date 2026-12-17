export {};

if (process.argv.includes('auth') && process.argv.includes('status')) {
  if (process.argv.includes('--signed-out')) process.exitCode = 1;
  else if (process.argv.includes('--invalid')) process.stdout.write('not json');
  else
    process.stdout.write(
      JSON.stringify({
        authMethod: process.argv.includes('--unknown-method') ? 'unknown' : 'claude.ai',
        configDirectory: process.argv.includes('--wrong-home')
          ? '/other'
          : process.env.CLAUDE_CONFIG_DIR,
      }),
    );
} else {
  await import('./fakeClaude.ts');
}
