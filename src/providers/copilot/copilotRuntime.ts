import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { familySync, GLIBC, MUSL } from 'detect-libc';

export interface CopilotRuntimeResolverDeps {
  resolveBinary: (packageName: string) => string;
  binaryExists: (binaryPath: string) => boolean;
}

export function resolveCopilotCliBinaryPath(
  platform: string,
  arch: string,
  libc: string | null,
  deps: CopilotRuntimeResolverDeps,
): string {
  if (!['linux', 'darwin', 'win32'].includes(platform) || !['x64', 'arm64'].includes(arch))
    throw new Error(`Unsupported platform for the Copilot CLI: ${platform} (${arch})`);
  if (platform === 'linux' && libc !== GLIBC && libc !== MUSL)
    throw new Error('Cannot determine Linux libc for the Copilot CLI');
  const target = `${platform === 'linux' && libc === MUSL ? 'linuxmusl' : platform}-${arch}`;
  const packageName = `@github/copilot-${target}`;
  let binaryPath: string;
  try {
    binaryPath = deps.resolveBinary(packageName);
  } catch {
    throw new Error(
      `Missing optional dependency ${packageName}. Run "npm install" to install the Copilot CLI for this platform.`,
    );
  }
  if (!deps.binaryExists(binaryPath))
    throw new Error(`Copilot CLI binary not found at ${binaryPath}`);
  return binaryPath;
}

export function resolveCopilotCliBinaryPathForCurrentPlatform(): string {
  const req = createRequire(
    typeof __filename === 'string' ? __filename : path.join(process.cwd(), 'package.json'),
  );
  // Electron's F5 host can omit process.report; the SDK then mistakes glibc for musl.
  // Use the official Copilot CLI's detector, which also checks the executable and ldd.
  return resolveCopilotCliBinaryPath(
    process.platform,
    process.arch,
    process.platform === 'linux' ? familySync() : null,
    {
      resolveBinary: (name) => req.resolve(name),
      binaryExists: existsSync,
    },
  );
}
