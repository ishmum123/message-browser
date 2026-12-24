#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
} from '@message-browser/shared';
import { ExtensionBridge } from './bridge-runtime.js';
import { McpStdioServer } from './mcp-server.js';

export interface CliOptions {
  port: number;
  token?: string;
  status: boolean;
  help: boolean;
}

export function parseCliArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): CliOptions {
  let port = DEFAULT_BRIDGE_PORT;
  const envPort = env['MESSAGE_BROWSER_PORT'];
  if (envPort !== undefined && envPort.trim().length > 0) {
    const parsed = Number.parseInt(envPort, 10);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
      throw new Error(`Invalid MESSAGE_BROWSER_PORT: "${envPort}"`);
    }
    port = parsed;
  }

  let token = env['MESSAGE_BROWSER_TOKEN']?.trim() || undefined;
  let status = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;

    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--status') {
      status = true;
    } else if (arg === '--port' || arg === '-p') {
      const next = argv[++i];
      if (!next) {
        throw new Error('Missing value for --port');
      }
      const parsed = Number.parseInt(next, 10);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        throw new Error(`Invalid --port value: "${next}"`);
      }
      port = parsed;
    } else if (arg.startsWith('--port=')) {
      const raw = arg.slice('--port='.length);
      const parsed = Number.parseInt(raw, 10);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
        throw new Error(`Invalid --port value: "${raw}"`);
      }
      port = parsed;
    } else if (arg === '--token' || arg === '-t') {
      const next = argv[++i];
      if (!next) {
        throw new Error('Missing value for --token');
      }
      token = next;
    } else if (arg.startsWith('--token=')) {
      const raw = arg.slice('--token='.length);
      if (!raw) {
        throw new Error('Missing value for --token');
      }
      token = raw;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return { port, token, status, help };
}

function printHelp(): void {
  const snippet = JSON.stringify(
    {
      mcpServers: {
        'message-browser': {
          command: 'node',
          args: ['/path/to/message-browser/packages/bridge/dist/cli.js'],
          env: {
            MESSAGE_BROWSER_PORT: String(DEFAULT_BRIDGE_PORT),
          },
        },
      },
    },
    null,
    2,
  );

  process.stdout.write(
    [
      'Message Browser — Local MCP Server & Chrome Extension Bridge',
      '',
      'Usage:',
      '  message-browser-mcp [options]',
      '',
      'Options:',
      `  --port, -p <number>   WebSocket bridge port on 127.0.0.1 (env: MESSAGE_BROWSER_PORT, default: ${DEFAULT_BRIDGE_PORT})`,
      '  --token, -t <string>  Optional shared bearer token (env: MESSAGE_BROWSER_TOKEN)',
      '  --status              Check http://127.0.0.1:<port>/health and exit',
      '  --help, -h            Show this help message',
      '',
      'Example Claude Desktop / MCP client config:',
      snippet,
      '',
    ].join('\n'),
  );
}

async function checkStatus(port: number): Promise<number> {
  const url = `http://${DEFAULT_BRIDGE_HOST}:${port}/health`;
  return new Promise<number>((resolveExit) => {
    const req = httpGet(url, { timeout: 3000 }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer | string) => {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      });
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode === 200) {
          try {
            const parsed = JSON.parse(body) as Record<string, unknown>;
            process.stdout.write(`${JSON.stringify(parsed, null, 2)}\n`);
            resolveExit(parsed['ok'] === true ? 0 : 1);
            return;
          } catch {
            process.stdout.write(`${body}\n`);
            resolveExit(1);
            return;
          }
        }
        process.stderr.write(`Bridge health check failed (HTTP ${res.statusCode ?? 'unknown'}): ${body}\n`);
        resolveExit(1);
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });

    req.on('error', (err) => {
      process.stderr.write(`Bridge unreachable at ${url}: ${err.message}\n`);
      resolveExit(1);
    });
  });
}

async function runCli(): Promise<void> {
  let options: CliOptions;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${msg}\nRun with --help for usage.\n`);
    process.exit(1);
  }

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  if (options.status) {
    const exitCode = await checkStatus(options.port);
    process.exit(exitCode);
  }

  const bridge = new ExtensionBridge({
    host: DEFAULT_BRIDGE_HOST,
    port: options.port,
    token: options.token,
  });

  let shuttingDown = false;
  let mcpServer: McpStdioServer;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    process.stderr.write(`[cli] Received ${signal}; shutting down...\n`);
    mcpServer.stop();
    try {
      await bridge.stop();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[cli] Error stopping bridge: ${msg}\n`);
    }
    process.exit(0);
  };

  mcpServer = new McpStdioServer({
    bridge,
    onClose: () => {
      void shutdown('stdin EOF');
    },
  });

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    const addr = await bridge.start();
    process.stderr.write(
      `[cli] Message Browser MCP bridge listening on ws://${addr.host}:${addr.port}` +
        `${options.token ? ' (token auth enabled)' : ''}\n`,
    );
    mcpServer.start();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[cli] Failed to start bridge: ${msg}\n`);
    process.exit(1);
  }
}

function canonicalPath(filePath: string): string {
  try {
    return realpathSync(filePath);
  } catch {
    return resolve(filePath);
  }
}

const isEntrypoint = (() => {
  try {
    const entry = process.argv[1];
    if (!entry) {
      return false;
    }
    return (
      canonicalPath(entry) === canonicalPath(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  void runCli();
}
