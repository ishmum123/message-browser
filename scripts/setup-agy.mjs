#!/usr/bin/env node
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PORT = 18792;
const SERVER_KEY = 'message-browser';
const MIN_NODE_MAJOR = 18;

function checkNodeVersion() {
  const major = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  if (!Number.isFinite(major) || major < MIN_NODE_MAJOR) {
    console.error('');
    console.error(
      `Message Browser requires Node.js ${MIN_NODE_MAJOR} or newer (found v${process.versions.node}).`,
    );
    console.error(
      'Please install the latest LTS version from https://nodejs.org and run setup again.',
    );
    console.error('');
    process.exit(1);
  }
}

function resolveStableNodePath() {
  const execPath = process.execPath;
  const homebrewCandidates = [
    {
      cellarPrefix: '/opt/homebrew/Cellar/node/',
      stableBin: '/opt/homebrew/bin/node',
    },
    {
      cellarPrefix: '/usr/local/Cellar/node/',
      stableBin: '/usr/local/bin/node',
    },
  ];

  for (const { cellarPrefix, stableBin } of homebrewCandidates) {
    if (execPath.startsWith(cellarPrefix) && existsSync(stableBin)) {
      try {
        if (realpathSync(stableBin) === realpathSync(execPath)) {
          return stableBin;
        }
      } catch {
        // Fall back to process.execPath if realpath resolution fails
      }
    }
  }

  return execPath;
}

function parseArgs(argv) {
  const options = {
    dryRun: false,
    uninstall: false,
    openExtension: false,
    port: DEFAULT_PORT,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--uninstall') {
      options.uninstall = true;
    } else if (arg === '--open-extension') {
      options.openExtension = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--port' || arg === '-p') {
      const next = argv[++i];
      if (!next) {
        throw new Error('Missing value for --port');
      }
      options.port = parsePort(next);
    } else if (arg.startsWith('--port=')) {
      options.port = parsePort(arg.slice('--port='.length));
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return options;
}

function parsePort(raw) {
  if (!/^\d+$/.test(raw.trim())) {
    throw new Error(`Invalid port "${raw}". Expected a number between 1 and 65535.`);
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid port "${raw}". Expected a number between 1 and 65535.`);
  }
  return parsed;
}

function printHelp() {
  console.log(
    [
      'Message Browser — Antigravity 1-Click Installer',
      '',
      'Usage:',
      '  node setup-agy.mjs [options]',
      '',
      'Options:',
      '  --dry-run          Preview the configuration change without writing files',
      '  --uninstall        Remove message-browser from Antigravity MCP config',
      '  --open-extension   Open the Chrome extension folder in Finder / Explorer',
      `  --port <number>    Custom local bridge port (default: ${DEFAULT_PORT})`,
      '  --help, -h         Show this help message',
      '',
      'Environment:',
      '  AGY_MCP_CONFIG_PATH   Override target config path (default: ~/.gemini/config/mcp_config.json)',
      '',
    ].join('\n'),
  );
}

function resolvePaths(scriptDir) {
  const cliCandidates = [
    resolve(scriptDir, 'bridge', 'cli.js'),
    resolve(scriptDir, '..', 'packages', 'bridge', 'dist', 'cli.js'),
    resolve(scriptDir, 'packages', 'bridge', 'dist', 'cli.js'),
  ];

  const extCandidates = [
    resolve(scriptDir, 'extension'),
    resolve(scriptDir, '..', 'packages', 'extension', 'dist'),
    resolve(scriptDir, 'packages', 'extension', 'dist'),
  ];

  const pluginCandidates = [
    resolve(scriptDir, 'plugin'),
    resolve(scriptDir, '..', '.agents', 'plugins', SERVER_KEY),
    resolve(scriptDir, '.agents', 'plugins', SERVER_KEY),
  ];

  const cliPath = cliCandidates.find((p) => existsSync(p)) ?? null;
  const extensionDir =
    extCandidates.find((p) => existsSync(join(p, 'manifest.json'))) ??
    extCandidates.find((p) => existsSync(p)) ??
    null;
  const pluginSourceDir =
    pluginCandidates.find((p) => existsSync(join(p, 'plugin.json'))) ?? null;

  return { cliPath, extensionDir, pluginSourceDir };
}

function getConfigPath() {
  const override = process.env.AGY_MCP_CONFIG_PATH?.trim();
  if (override) {
    return resolve(override);
  }
  return join(homedir(), '.gemini', 'config', 'mcp_config.json');
}

function getPluginTargetDir(configPath) {
  return join(dirname(configPath), 'plugins', SERVER_KEY);
}

function readExistingConfig(configPath) {
  if (!existsSync(configPath)) {
    return { exists: false, data: {} };
  }

  const raw = readFileSync(configPath, 'utf8');
  if (raw.trim().length === 0) {
    return { exists: true, data: {} };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Existing config at ${configPath} is not valid JSON (${message}). ` +
        'No changes were made. Please fix or back up that file and run setup again.',
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(
      `Existing config at ${configPath} must be a JSON object. No changes were made.`,
    );
  }

  return { exists: true, data: parsed };
}

function clonePlainObject(value) {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return { ...value };
  }
  return {};
}

function openFolderInFileManager(folderPath) {
  let command;
  let args;

  if (process.platform === 'darwin') {
    command = 'open';
    args = [folderPath];
  } else if (process.platform === 'win32') {
    command = 'explorer';
    args = [folderPath];
  } else {
    command = 'xdg-open';
    args = [folderPath];
  }

  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', (err) => {
      console.log(
        `Note: Could not automatically open the extension folder (${err.message}).\n` +
          `      You can open it manually at: ${folderPath}`,
      );
    });
    child.unref();
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(
      `Note: Could not automatically open the extension folder (${message}).\n` +
        `      You can open it manually at: ${folderPath}`,
    );
    return false;
  }
}

function runUninstall(configPath, dryRun) {
  const { exists, data } = readExistingConfig(configPath);
  const existingServers = clonePlainObject(data.mcpServers);
  const hasMcpEntry = exists && SERVER_KEY in existingServers;
  const pluginTargetDir = getPluginTargetDir(configPath);
  const hasPluginDir = existsSync(pluginTargetDir);

  if (!hasMcpEntry && !hasPluginDir) {
    console.log('');
    console.log('Message Browser is not currently configured in Antigravity.');
    console.log(`Config checked: ${configPath}`);
    console.log('');
    return;
  }

  let formatted = null;
  if (hasMcpEntry) {
    const nextServers = { ...existingServers };
    delete nextServers[SERVER_KEY];

    const nextConfig = {
      ...data,
      mcpServers: nextServers,
    };
    formatted = `${JSON.stringify(nextConfig, null, 2)}\n`;
  }

  if (dryRun) {
    console.log('');
    console.log('[Dry Run] No files were changed.');
    if (hasMcpEntry) {
      console.log(`Would back up: ${configPath} -> ${configPath}.bak`);
      console.log(`Would remove "${SERVER_KEY}" from: ${configPath}`);
    }
    if (hasPluginDir) {
      console.log(`Would remove plugin directory: ${pluginTargetDir}`);
    }
    if (formatted) {
      console.log('');
      console.log('Planned config:');
      console.log(formatted);
    }
    return;
  }

  let backupPath = null;
  if (hasMcpEntry && formatted) {
    backupPath = `${configPath}.bak`;
    copyFileSync(configPath, backupPath);
    writeFileSync(configPath, formatted, 'utf8');
  }

  if (hasPluginDir) {
    rmSync(pluginTargetDir, { recursive: true, force: true });
  }

  console.log('');
  console.log('✓ Removed Message Browser from Antigravity.');
  if (hasMcpEntry) {
    console.log(`  Updated config: ${configPath}`);
    console.log(`  Backup saved:   ${backupPath}`);
    console.log('  All other Antigravity MCP servers were left untouched.');
  }
  if (hasPluginDir) {
    console.log(`  Removed plugin: ${pluginTargetDir}`);
  }
  console.log('');
}

function runInstall(options, scriptDir, configPath) {
  const { cliPath, extensionDir, pluginSourceDir } = resolvePaths(scriptDir);
  const pluginTargetDir = getPluginTargetDir(configPath);

  if (!cliPath) {
    throw new Error(
      'Could not find the Message Browser bridge (cli.js).\n' +
        'If you are running from the source repository, run "bun run build" first.\n' +
        'If you are using the workshop folder, make sure you unzipped the entire folder before running the installer.',
    );
  }

  const { exists, data } = readExistingConfig(configPath);
  const existingServers = clonePlainObject(data.mcpServers);
  const nodeCommand = resolveStableNodePath();

  const serverEntry = {
    command: nodeCommand,
    args: [cliPath],
    env: {
      MESSAGE_BROWSER_PORT: String(options.port),
    },
  };

  const nextConfig = {
    ...data,
    mcpServers: {
      ...existingServers,
      [SERVER_KEY]: serverEntry,
    },
  };
  const formatted = `${JSON.stringify(nextConfig, null, 2)}\n`;

  if (options.dryRun) {
    console.log('');
    console.log('[Dry Run] No files were changed.');
    console.log(`Target config: ${configPath}`);
    if (exists) {
      console.log(`Would back up existing config to: ${configPath}.bak`);
    }
    if (pluginSourceDir) {
      console.log(`Would install plugin: ${pluginSourceDir} -> ${pluginTargetDir}`);
    }
    console.log('');
    console.log('Planned config:');
    console.log(formatted);
    if (options.openExtension) {
      console.log(
        extensionDir
          ? `Would open extension folder: ${extensionDir}`
          : 'Note: Chrome extension folder was not found.',
      );
    }
    return;
  }

  mkdirSync(dirname(configPath), { recursive: true });

  let backupPath = null;
  if (exists) {
    backupPath = `${configPath}.bak`;
    copyFileSync(configPath, backupPath);
  }

  writeFileSync(configPath, formatted, 'utf8');

  let installedPlugin = false;
  if (pluginSourceDir) {
    rmSync(pluginTargetDir, { recursive: true, force: true });
    mkdirSync(dirname(pluginTargetDir), { recursive: true });
    cpSync(pluginSourceDir, pluginTargetDir, { recursive: true });
    installedPlugin = true;
  }

  let openedFolder = false;
  if (options.openExtension && extensionDir) {
    openedFolder = openFolderInFileManager(extensionDir);
  }

  console.log('');
  console.log('============================================================');
  console.log('  Message Browser — Setup Complete!');
  console.log('============================================================');
  console.log('');
  console.log('1. Antigravity configured ✓');
  console.log(`   Config file: ${configPath}`);
  if (backupPath) {
    console.log(`   Backup saved: ${backupPath}`);
  }
  if (installedPlugin) {
    console.log(`   Plugin installed: ${pluginTargetDir}`);
  }
  console.log('');
  if (openedFolder && extensionDir) {
    console.log('2. Load the Chrome extension from the folder that just opened');
    console.log(`   Folder: ${extensionDir}`);
  } else if (extensionDir) {
    console.log('2. Load the Chrome extension in Google Chrome');
    console.log(`   Folder: ${extensionDir}`);
  } else {
    console.log('2. Load the Chrome extension in Google Chrome');
    console.log('   (Build the extension first with "bun run build" to generate packages/extension/dist)');
  }
  console.log('   • Open Chrome and go to:  chrome://extensions');
  console.log('   • Turn ON "Developer mode" (top-right toggle)');
  console.log('   • Click "Load unpacked" and select the extension folder above');
  console.log('   • Keep Gmail (mail.google.com) or WhatsApp Web (web.whatsapp.com) open');
  console.log('');
  console.log('3. Restart Antigravity & try asking:');
  console.log('   "Summarize my last 5 unread emails"');
  console.log('');
}

function main() {
  checkNodeVersion();

  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    console.error('Run with --help for usage.');
    process.exit(1);
  }

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const configPath = getConfigPath();

  try {
    if (options.uninstall) {
      runUninstall(configPath, options.dryRun);
    } else {
      runInstall(options, scriptDir, configPath);
    }
  } catch (err) {
    console.error('');
    console.error(`Setup could not finish: ${err instanceof Error ? err.message : String(err)}`);
    console.error('');
    process.exit(1);
  }
}

main();
