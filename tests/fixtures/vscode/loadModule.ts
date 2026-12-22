import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { runInNewContext } from 'node:vm';

const nativeRequire = createRequire(import.meta.url);
const bundles = new Map<string, string>();

export async function loadHostModule<T>(
  entry: string,
  vscode: unknown,
  modules: Record<string, unknown> = {},
): Promise<T> {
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
  const sandboxRequire = Object.assign(
    (id: string) =>
      id === 'vscode' ? vscode : Object.hasOwn(modules, id) ? modules[id] : nativeRequire(id),
    { resolve: nativeRequire.resolve },
  );
  runInNewContext(code, {
    module,
    exports: module.exports,
    require: sandboxRequire,
    __filename: entry,
    __dirname: dirname(entry),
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
    setImmediate,
    clearImmediate,
    AbortController,
    AbortSignal,
    process,
    Buffer,
    DOMException,
    Blob,
  });
  return module.exports as T;
}
