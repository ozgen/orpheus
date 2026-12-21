import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { familySync, GLIBC, MUSL } from 'detect-libc';

export interface CopilotRuntimeResolverDeps {
  resolvePackageJson: (packageName: string) => string;
  binaryExists: (binaryPath: string) => boolean;
}

export function resolveCopilotRuntimePath(
  platform: string,
  arch: string,
  libc: string | null,
  deps: CopilotRuntimeResolverDeps,
): string {
  if (!['linux', 'darwin', 'win32'].includes(platform) || !['x64', 'arm64'].includes(arch))
    throw new Error(`Unsupported platform for the Copilot runtime: ${platform} (${arch})`);
  if (platform === 'linux' && libc !== GLIBC && libc !== MUSL)
    throw new Error('Cannot determine Linux libc for the Copilot runtime');
  const target = `${platform === 'linux' && libc === MUSL ? 'linuxmusl' : platform}-${arch}`;
  const packageName = `@microsoft/copilot-sdk-${target}`;
  let packageJson: string;
  try {
    packageJson = deps.resolvePackageJson(packageName);
  } catch {
    throw new Error(
      `Missing optional dependency ${packageName}. Run "npm install" to install the Copilot runtime for this platform.`,
    );
  }
  const binaryPath = path.join(
    path.dirname(packageJson),
    'prebuilds',
    target,
    platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime',
  );
  if (!deps.binaryExists(binaryPath))
    throw new Error(`Copilot runtime binary not found at ${binaryPath}`);
  const runtimeNode = path.join(path.dirname(binaryPath), 'runtime.node');
  if (!deps.binaryExists(runtimeNode))
    throw new Error(`Copilot runtime library not found at ${runtimeNode}`);
  return binaryPath;
}

export function resolveCopilotRuntimePathForCurrentPlatform(): string {
  const req = createRequire(
    typeof __filename === 'string' ? __filename : path.join(process.cwd(), 'package.json'),
  );
  // Electron's F5 host can omit process.report; the SDK then mistakes glibc for musl.
  // Use the official Copilot CLI's detector, which also checks the executable and ldd.
  return resolveCopilotRuntimePath(
    process.platform,
    process.arch,
    process.platform === 'linux' ? familySync() : null,
    {
      resolvePackageJson: (name) => req.resolve(`${name}/package.json`),
      binaryExists: existsSync,
    },
  );
}
