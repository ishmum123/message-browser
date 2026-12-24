import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateIcons } from './generate-icons.js';

interface BunBuildLog {
  level?: string;
  message?: string;
  position?: {
    file?: string;
    line?: number;
    column?: number;
  } | null;
}

interface BunBuildOutput {
  path: string;
}

interface BunBuildResult {
  success: boolean;
  logs: BunBuildLog[];
  outputs: BunBuildOutput[];
}

interface BunBuildOptions {
  entrypoints: string[];
  outdir: string;
  naming?: string;
  target?: 'browser' | 'node' | 'bun';
  format?: 'esm' | 'cjs' | 'iife';
  minify?: boolean;
  sourcemap?: 'none' | 'inline' | 'external' | 'linked';
}

declare const Bun: {
  build(options: BunBuildOptions): Promise<BunBuildResult>;
};

interface BundleTarget {
  label: string;
  entry: string;
  outdir: string;
  outName: string;
  target: 'browser' | 'node';
  format: 'esm' | 'iife';
  ensureNodeShebang?: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

async function runBundle(
  rootDir: string,
  spec: BundleTarget,
): Promise<{ path: string; size: number }> {
  const result = await Bun.build({
    entrypoints: [spec.entry],
    outdir: spec.outdir,
    naming: spec.outName,
    target: spec.target,
    format: spec.format,
    minify: false,
    sourcemap: 'none',
  });

  if (!result.success) {
    console.error(`\n[BUILD FAILED] ${spec.label}`);
    for (const log of result.logs) {
      const loc =
        log.position?.file !== undefined
          ? `${log.position.file}:${log.position.line ?? 0}:${log.position.column ?? 0} `
          : '';
      console.error(`  ${loc}${log.message ?? String(log)}`);
    }
    throw new Error(`Bundle failed for ${spec.label}`);
  }

  const outPath = resolve(spec.outdir, spec.outName);

  if (spec.ensureNodeShebang) {
    const content = await readFile(outPath, 'utf8');
    const shebang = '#!/usr/bin/env node\n';
    let updated = content;
    if (updated.startsWith('#!')) {
      const firstNewline = updated.indexOf('\n');
      const rest = firstNewline === -1 ? '' : updated.slice(firstNewline + 1);
      updated = shebang + rest;
    } else {
      updated = shebang + updated;
    }
    if (updated !== content) {
      await writeFile(outPath, updated, 'utf8');
    }
    await chmod(outPath, 0o755);
  }

  const fileStat = await stat(outPath);
  const relPath = relative(rootDir, outPath);
  console.log(`  ✓ ${relPath.padEnd(46)} ${formatSize(fileStat.size)}`);
  return { path: outPath, size: fileStat.size };
}

async function build(): Promise<void> {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = resolve(scriptDir, '..');

  const extDir = resolve(rootDir, 'packages/extension');
  const extDistDir = resolve(extDir, 'dist');
  const extPublicDir = resolve(extDir, 'public');
  const bridgeDistDir = resolve(rootDir, 'packages/bridge/dist');

  console.log('Generating extension icons…');
  await generateIcons({ rootDir });

  console.log('Cleaning output directories…');
  await rm(extDistDir, { recursive: true, force: true });
  await rm(bridgeDistDir, { recursive: true, force: true });
  await mkdir(extDistDir, { recursive: true });
  await mkdir(bridgeDistDir, { recursive: true });

  const targets: BundleTarget[] = [
    {
      label: 'extension/background',
      entry: resolve(extDir, 'src/background.ts'),
      outdir: extDistDir,
      outName: 'background.js',
      target: 'browser',
      format: 'esm',
    },
    {
      label: 'extension/content-whatsapp',
      entry: resolve(extDir, 'src/content-whatsapp.ts'),
      outdir: extDistDir,
      outName: 'content-whatsapp.js',
      target: 'browser',
      format: 'iife',
    },
    {
      label: 'extension/content-gmail',
      entry: resolve(extDir, 'src/content-gmail.ts'),
      outdir: extDistDir,
      outName: 'content-gmail.js',
      target: 'browser',
      format: 'iife',
    },
    {
      label: 'extension/popup',
      entry: resolve(extDir, 'src/popup.ts'),
      outdir: extDistDir,
      outName: 'popup.js',
      target: 'browser',
      format: 'esm',
    },
    {
      label: 'extension/sidepanel',
      entry: resolve(extDir, 'src/sidepanel.ts'),
      outdir: extDistDir,
      outName: 'sidepanel.js',
      target: 'browser',
      format: 'esm',
    },
    {
      label: 'bridge/cli',
      entry: resolve(rootDir, 'packages/bridge/src/cli.ts'),
      outdir: bridgeDistDir,
      outName: 'cli.js',
      target: 'node',
      format: 'esm',
      ensureNodeShebang: true,
    },
  ];

  console.log('Bundling targets…');
  for (const target of targets) {
    await runBundle(rootDir, target);
  }

  console.log('Copying extension manifest and static assets…');
  await copyFile(
    resolve(extDir, 'manifest.json'),
    resolve(extDistDir, 'manifest.json'),
  );
  await cp(extPublicDir, extDistDir, { recursive: true });

  console.log('Build complete.');
}

build().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
