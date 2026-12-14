import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

// Use native require in CJS bundles; import.meta.url is unavailable there.
// Native ESM tests resolve from the project working directory.
function moduleRequire(): NodeRequire {
  if (typeof require === 'function') return require;
  return createRequire(path.join(process.cwd(), 'package.json'));
}

// Mirror the Codex shim's platform mapping; resolve directly because JSON-RPC needs piped stdio.
const PLATFORM_PACKAGE_BY_TARGET: Record<string, string> = {
  'x86_64-unknown-linux-musl': '@openai/codex-linux-x64',
  'aarch64-unknown-linux-musl': '@openai/codex-linux-arm64',
  'x86_64-apple-darwin': '@openai/codex-darwin-x64',
  'aarch64-apple-darwin': '@openai/codex-darwin-arm64',
  'x86_64-pc-windows-msvc': '@openai/codex-win32-x64',
  'aarch64-pc-windows-msvc': '@openai/codex-win32-arm64',
};

const TARGET_TRIPLE_BY_PLATFORM_ARCH: Record<string, string> = {
  'linux:x64': 'x86_64-unknown-linux-musl',
  'linux:arm64': 'aarch64-unknown-linux-musl',
  'android:x64': 'x86_64-unknown-linux-musl',
  'android:arm64': 'aarch64-unknown-linux-musl',
  'darwin:x64': 'x86_64-apple-darwin',
  'darwin:arm64': 'aarch64-apple-darwin',
  'win32:x64': 'x86_64-pc-windows-msvc',
  'win32:arm64': 'aarch64-pc-windows-msvc',
};

export function resolveTargetTriple(platform: string, arch: string): string {
  const triple = TARGET_TRIPLE_BY_PLATFORM_ARCH[`${platform}:${arch}`];
  if (!triple) {
    throw new Error(`Unsupported platform for the Codex app-server binary: ${platform} (${arch})`);
  }
  return triple;
}

export interface BinaryResolverDeps {
  resolvePlatformPackageJson: (packageName: string) => string;
  binaryExists: (binaryPath: string) => boolean;
}

export function resolveCodexBinaryPath(
  platform: string,
  arch: string,
  deps: BinaryResolverDeps,
): string {
  const triple = resolveTargetTriple(platform, arch);
  const platformPackage = PLATFORM_PACKAGE_BY_TARGET[triple];

  let packageJsonPath: string;
  try {
    packageJsonPath = deps.resolvePlatformPackageJson(platformPackage);
  } catch {
    throw new Error(
      `Missing optional dependency ${platformPackage}. Run "npm install" to install the Codex app-server binary for this platform.`,
    );
  }

  const binaryName = platform === 'win32' ? 'codex.exe' : 'codex';
  const binaryPath = path.join(path.dirname(packageJsonPath), 'vendor', triple, 'bin', binaryName);
  if (!deps.binaryExists(binaryPath)) {
    throw new Error(`Codex app-server binary not found at ${binaryPath}`);
  }
  return binaryPath;
}

export function resolveCodexBinaryPathForCurrentPlatform(): string {
  const req = moduleRequire();
  return resolveCodexBinaryPath(process.platform, process.arch, {
    resolvePlatformPackageJson: (pkg) => req.resolve(`${pkg}/package.json`),
    binaryExists: existsSync,
  });
}
