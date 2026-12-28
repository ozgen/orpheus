const esbuild = require('esbuild');

const watch = process.argv.includes('--watch');

async function main() {
  // The JS bundle still needs the PDF font files at runtime.
  const { cp, rm } = require('node:fs/promises');
  await rm('dist/pdfjs-dist', { recursive: true, force: true });
  for (const resource of ['standard_fonts', 'LICENSE']) {
    await cp('node_modules/pdfjs-dist/' + resource, 'dist/pdfjs-dist/' + resource, {
      recursive: true,
    });
  }
  const ctx = await esbuild.context({
    entryPoints: { extension: 'src/extension.ts', runtimeWorker: 'src/runtime/worker.cjs' },
    bundle: true,
    outdir: 'dist',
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
