import { spawnSync } from 'node:child_process';
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const START_HERE_CONTENT = [
  'Message Browser — Quick Start (2 Minutes)',
  '=========================================',
  '1. Unzip this entire folder first (do not run from inside the .zip).',
  '2. Mac: double-click Install-Mac.command (right-click -> Open if macOS asks).',
  '   macOS Sequoia+: if blocked, go to System Settings → Privacy & Security → Open Anyway.',
  '   Windows: double-click Install-Windows.bat.',
  '3. Chrome extension folder will open automatically:',
  '   Open chrome://extensions -> turn ON Developer mode -> Load unpacked -> pick "extension".',
  '4. Open Gmail (mail.google.com) or WhatsApp Web (web.whatsapp.com) in Chrome.',
  '5. Restart Antigravity and try: "Summarize my last 5 unread emails"',
  'Note: Keep this folder on your computer — Antigravity uses bridge/cli.js inside it.',
  '',
].join('\n');

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await stat(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function getDirectorySize(targetPath: string): Promise<number> {
  const info = await stat(targetPath);
  if (!info.isDirectory()) {
    return info.size;
  }
  const entries = await readdir(targetPath);
  let total = 0;
  for (const entry of entries) {
    total += await getDirectorySize(join(targetPath, entry));
  }
  return total;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function ensureBuilt(rootDir: string, skipBuild: boolean): Promise<void> {
  const extManifest = resolve(rootDir, 'packages/extension/dist/manifest.json');
  const bridgeCli = resolve(rootDir, 'packages/bridge/dist/cli.js');

  if (skipBuild) {
    const hasExt = await pathExists(extManifest);
    const hasBridge = await pathExists(bridgeCli);
    if (!hasExt || !hasBridge) {
      throw new Error(
        '--skip-build was passed, but built dist/ artifacts are missing. Run without --skip-build first.',
      );
    }
    console.log('Skipping build (--skip-build).');
    return;
  }

  console.log('Building fresh extension & bridge artifacts…');
  const result = spawnSync(process.execPath, ['scripts/build.ts'], {
    cwd: rootDir,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error('Build failed. Fix build errors before packaging.');
  }
}

async function packageWorkshop(): Promise<void> {
  const skipBuild = process.argv.includes('--skip-build');
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = resolve(scriptDir, '..');

  await ensureBuilt(rootDir, skipBuild);

  const releaseRoot = resolve(rootDir, 'release');
  const bundleName = 'message-browser-workshop';
  const bundleDir = resolve(releaseRoot, bundleName);
  const zipPath = resolve(releaseRoot, `${bundleName}.zip`);

  const extDistDir = resolve(rootDir, 'packages/extension/dist');
  const bridgeCliSrc = resolve(rootDir, 'packages/bridge/dist/cli.js');
  const pluginSrcDir = resolve(rootDir, '.agents/plugins/message-browser');
  const setupScriptSrc = resolve(rootDir, 'scripts/setup-agy.mjs');
  const installMacSrc = resolve(rootDir, 'Install-Mac.command');
  const installWinSrc = resolve(rootDir, 'Install-Windows.bat');

  console.log(`Packaging workshop bundle at ${relative(rootDir, bundleDir)}…`);

  await rm(bundleDir, { recursive: true, force: true });
  await rm(zipPath, { force: true });
  await mkdir(resolve(bundleDir, 'bridge'), { recursive: true });

  await cp(extDistDir, resolve(bundleDir, 'extension'), { recursive: true });
  await cp(pluginSrcDir, resolve(bundleDir, 'plugin'), { recursive: true });

  const bridgeCliDest = resolve(bundleDir, 'bridge/cli.js');
  await copyFile(bridgeCliSrc, bridgeCliDest);
  await chmod(bridgeCliDest, 0o755);

  const setupScriptDest = resolve(bundleDir, 'setup-agy.mjs');
  await copyFile(setupScriptSrc, setupScriptDest);
  await chmod(setupScriptDest, 0o755);

  const installMacDest = resolve(bundleDir, 'Install-Mac.command');
  await copyFile(installMacSrc, installMacDest);
  await chmod(installMacDest, 0o755);

  const installWinDest = resolve(bundleDir, 'Install-Windows.bat');
  const installWinRaw = await readFile(installWinSrc, 'utf8');
  const installWinCrlf = installWinRaw.replace(/\r?\n/g, '\r\n');
  await writeFile(installWinDest, installWinCrlf, 'utf8');

  const startHereDest = resolve(bundleDir, 'START-HERE.txt');
  await writeFile(startHereDest, START_HERE_CONTENT, 'utf8');

  const items = [
    'extension',
    'bridge/cli.js',
    'plugin',
    'setup-agy.mjs',
    'Install-Mac.command',
    'Install-Windows.bat',
    'START-HERE.txt',
  ];

  console.log('');
  for (const item of items) {
    const itemPath = resolve(bundleDir, item);
    const size = await getDirectorySize(itemPath);
    console.log(`  ✓ ${item.padEnd(24)} ${formatSize(size)}`);
  }

  const totalSize = await getDirectorySize(bundleDir);
  console.log('');
  console.log(
    `Workshop bundle ready: ${relative(rootDir, bundleDir)} (${formatSize(totalSize)})`,
  );

  const zipResult = spawnSync('zip', ['-r', '-q', `${bundleName}.zip`, bundleName], {
    cwd: releaseRoot,
    stdio: 'inherit',
  });
  if (zipResult.status === 0 && (await pathExists(zipPath))) {
    const zipSize = await getDirectorySize(zipPath);
    console.log(
      `Workshop zip ready:    ${relative(rootDir, zipPath)} (${formatSize(zipSize)})`,
    );
  } else {
    console.log('Zip this folder to share with workshop attendees.');
  }
}

packageWorkshop().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
