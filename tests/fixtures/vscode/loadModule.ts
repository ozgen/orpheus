import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const nativeRequire = createRequire(import.meta.url);
const bundles = new Map<string, string>();

/** Exercises host code with VS Code API calls supplied by the test. No editor is launched. */
export async function loadHostModule<T>(entry: string, vscode: unknown): Promise<T> {
  let code = bundles.get(entry);
  if (!code) {
    const result = await build({
      entryPoints: [entry],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['vscode'],
      write: false,
    });
    code = result.outputFiles[0].text;
    bundles.set(entry, code);
  }
  const module = { exports: {} };
  runInNewContext(code, {
    module,
    exports: module.exports,
    require: (id: string) => (id === 'vscode' ? vscode : nativeRequire(id)),
    console,
    TextEncoder,
    TextDecoder,
    URL,
    Headers,
    Response,
    Request,
    crypto,
    setTimeout,
    clearTimeout,
    AbortController,
    AbortSignal,
    process,
  });
  return module.exports as T;
}
