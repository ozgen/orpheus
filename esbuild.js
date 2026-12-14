const esbuild = require('esbuild');

const watch = process.argv.includes('--watch');

async function main() {
  const ctx = await esbuild.context({
    entryPoints: ['src/extension.ts'],
    bundle: true,
    outfile: 'dist/extension.js',
    platform: 'node',
    format: 'cjs',
    external: ['vscode'],
    sourcemap: true,
    minify: false,
  });

  const markdown = await esbuild.context({
    entryPoints: ['src/ui/markdownBrowser.ts'],
    bundle: true,
    outfile: 'media/markdown.js',
    platform: 'browser',
    format: 'iife',
    globalName: 'OrpheusMarkdown',
    minify: true,
  });

  const mcpBridge = await esbuild.context({
    entryPoints: ['src/providers/mcp/mcpBridge.ts'],
    bundle: true,
    outfile: 'dist/mcpBridge.js',
    platform: 'node',
    format: 'cjs',
    sourcemap: true,
    minify: false,
  });

  if (watch) {
    await markdown.watch();
    await mcpBridge.watch();
    await ctx.watch();
  } else {
    await markdown.rebuild();
    await markdown.dispose();
    await mcpBridge.rebuild();
    await mcpBridge.dispose();
    await ctx.rebuild();
    await ctx.dispose();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
