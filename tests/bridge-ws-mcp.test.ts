import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createConnection, createServer, type Socket } from 'node:net';
import { dirname, resolve } from 'node:path';
import { Duplex, PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'bun:test';
import {
  ExtensionBridge,
  LocalWebSocketServer,
  McpStdioServer,
  WS_OPCODES,
  WsClient,
  decodeFrames,
  encodeFrame,
  safeTokenEqual,
  type BridgeToolResult,
  type WsClient as WsClientType,
} from '@message-browser/bridge';
import { PROTOCOL_VERSION, type ToolName } from '@message-browser/shared';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const CLI_PATH = resolve(THIS_DIR, '../packages/bridge/dist/cli.js');

/**
 * Resolve a Node binary safely even when process.env.PATH is unset under Bun in
 * restricted sandboxes.
 */
function resolveNodeBinary(): string {
  for (const candidate of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  const pathEnv = process.env['PATH'];
  if (typeof pathEnv === 'string' && pathEnv.length > 0) {
    for (const dir of pathEnv.split(':')) {
      if (!dir) continue;
      const full = resolve(dir, 'node');
      if (existsSync(full)) {
        return full;
      }
    }
  }
  return process.execPath;
}

let cachedLoopbackProbe: Promise<boolean> | null = null;
let loopbackSkipNoticeLogged = false;

/**
 * Probes once whether loopback TCP connect() to 127.0.0.1 is permitted in the
 * current environment. Returns false when restricted sandboxes block loopback
 * sockets with EPERM / EACCES / FailedToOpenSocket.
 */
function canConnectLoopback(): Promise<boolean> {
  if (!cachedLoopbackProbe) {
    cachedLoopbackProbe = new Promise<boolean>((resolveProbe) => {
      const probeServer = createServer((sock) => {
        sock.end();
      });

      const finish = (ok: boolean) => {
        try {
          probeServer.close();
        } catch {
          // Ignore close errors
        }
        resolveProbe(ok);
      };

      probeServer.once('error', () => {
        finish(false);
      });

      probeServer.listen(0, '127.0.0.1', () => {
        const addr = probeServer.address();
        if (!addr || typeof addr !== 'object') {
          finish(false);
          return;
        }
        const client = createConnection({ host: '127.0.0.1', port: addr.port });
        const timer = setTimeout(() => {
          client.destroy();
          finish(false);
        }, 1500);

        client.once('connect', () => {
          clearTimeout(timer);
          client.destroy();
          finish(true);
        });
        client.once('error', () => {
          clearTimeout(timer);
          client.destroy();
          finish(false);
        });
      });
    });
  }
  return cachedLoopbackProbe;
}

function logLoopbackSkipOnce(testLabel: string): void {
  if (!loopbackSkipNoticeLogged) {
    loopbackSkipNoticeLogged = true;
    console.warn(
      `[bridge-ws-mcp.test] Loopback 127.0.0.1 TCP connect() is blocked in this sandbox; skipping live loopback assertions (${testLabel}). All zero-socket protocol and MCP tests still run.`,
    );
  }
}

/**
 * Helper: encode a client-to-server masked RFC 6455 frame with arbitrary FIN bit.
 */
function encodeClientMaskedFrame(
  opcode: number,
  payload: Buffer,
  fin = true,
): Buffer {
  const len = payload.length;
  let headerLen = 2;
  if (len >= 126 && len <= 0xffff) {
    headerLen = 4;
  } else if (len > 0xffff) {
    headerLen = 10;
  }

  const mask = randomBytes(4);
  const frame = Buffer.allocUnsafe(headerLen + 4 + len);
  frame[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);

  if (len < 126) {
    frame[1] = 0x80 | len;
  } else if (len <= 0xffff) {
    frame[1] = 0x80 | 126;
    frame.writeUInt16BE(len, 2);
  } else {
    frame[1] = 0x80 | 127;
    frame.writeBigUInt64BE(BigInt(len), 2);
  }

  mask.copy(frame, headerLen);
  const dataStart = headerLen + 4;
  for (let i = 0; i < len; i++) {
    frame[dataStart + i] = payload[i]! ^ mask[i & 3]!;
  }
  return frame;
}

interface MockSocketPair {
  clientToServer: PassThrough;
  serverToClient: PassThrough;
  serverSocket: Duplex & {
    remoteAddress: string;
    setNoDelay: (noDelay?: boolean) => Duplex;
  };
}

/**
 * Creates an in-memory linked Duplex socket pair so LocalWebSocketServer and
 * ExtensionBridge can be tested end-to-end with zero TCP sockets.
 */
function createMockSocketPair(): MockSocketPair {
  const clientToServer = new PassThrough();
  const serverToClient = new PassThrough();

  const serverSocket = new Duplex({
    read() {},
    write(chunk, encoding, callback) {
      serverToClient.write(chunk, encoding, callback);
    },
    final(callback) {
      serverToClient.end(callback);
    },
  }) as Duplex & {
    remoteAddress: string;
    setNoDelay: (noDelay?: boolean) => Duplex;
  };

  serverSocket.remoteAddress = '127.0.0.1';
  serverSocket.setNoDelay = () => serverSocket;

  clientToServer.on('data', (chunk: Buffer) => {
    serverSocket.push(chunk);
  });
  clientToServer.on('end', () => {
    serverSocket.push(null);
  });

  return { clientToServer, serverToClient, serverSocket };
}

/**
 * Drives an RFC 6455 HTTP upgrade over an in-memory MockSocketPair and returns
 * the HTTP response status line plus a stream collector for subsequent server frames.
 */
async function performInMemoryUpgrade(
  wsServer: LocalWebSocketServer,
  path = '/',
  extraHeaders: Record<string, string> = {},
): Promise<{
  statusLine: string;
  pair: MockSocketPair;
  receivedFrames: () => ReturnType<typeof decodeFrames>['frames'];
  waitForFrameCount: (count: number, timeoutMs?: number) => Promise<void>;
}> {
  const pair = createMockSocketPair();
  const internal = wsServer as unknown as {
    handleRawSocket(socket: Socket): void;
  };
  internal.handleRawSocket(pair.serverSocket as unknown as Socket);

  let rawServerBytes: Buffer = Buffer.alloc(0);
  let headerEnd = -1;
  const decodedFrames: ReturnType<typeof decodeFrames>['frames'] = [];
  let frameBuf: Buffer = Buffer.alloc(0);

  let resolveUpgrade: ((statusLine: string) => void) | null = null;
  const upgradePromise = new Promise<string>((res) => {
    resolveUpgrade = res;
  });

  const frameWaiters: Array<() => void> = [];
  const notifyFrameWaiters = () => {
    while (frameWaiters.length > 0) {
      const fn = frameWaiters.shift();
      fn?.();
    }
  };

  pair.serverToClient.on('data', (chunk: Buffer) => {
    if (headerEnd === -1) {
      rawServerBytes =
        rawServerBytes.length === 0
          ? chunk
          : Buffer.concat([rawServerBytes, chunk]);
      headerEnd = rawServerBytes.indexOf('\r\n\r\n');
      if (headerEnd === -1) {
        return;
      }
      const headText = rawServerBytes.subarray(0, headerEnd).toString('latin1');
      const statusLine = headText.split('\r\n')[0] ?? '';
      const trailing = rawServerBytes.subarray(headerEnd + 4);
      if (trailing.length > 0) {
        frameBuf = Buffer.concat([frameBuf, trailing]);
        const dec = decodeFrames(frameBuf);
        frameBuf = dec.remaining;
        decodedFrames.push(...dec.frames);
      }
      resolveUpgrade?.(statusLine);
      notifyFrameWaiters();
      return;
    }

    frameBuf = frameBuf.length === 0 ? chunk : Buffer.concat([frameBuf, chunk]);
    const dec = decodeFrames(frameBuf);
    frameBuf = dec.remaining;
    if (dec.frames.length > 0) {
      decodedFrames.push(...dec.frames);
      notifyFrameWaiters();
    }
  });

  const wsKey = randomBytes(16).toString('base64');
  const reqLines = [
    `GET ${path} HTTP/1.1`,
    'Host: 127.0.0.1:18792',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Key: ${wsKey}`,
    'Sec-WebSocket-Version: 13',
    ...Object.entries(extraHeaders).map(([k, v]) => `${k}: ${v}`),
    '',
    '',
  ];
  pair.clientToServer.write(reqLines.join('\r\n'));

  const statusLine = await upgradePromise;

  const waitForFrameCount = async (count: number, timeoutMs = 2000) => {
    const start = Date.now();
    while (decodedFrames.length < count) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(
          `Timed out waiting for ${count} WebSocket frames (got ${decodedFrames.length})`,
        );
      }
      await new Promise<void>((res) => {
        frameWaiters.push(res);
        setTimeout(res, 20);
      });
    }
  };

  return {
    statusLine,
    pair,
    receivedFrames: () => decodedFrames,
    waitForFrameCount,
  };
}

/**
 * Helper: open a raw TCP connection and perform an HTTP WebSocket upgrade so we
 * can assert exact HTTP status codes, headers, fragmented frames, and PING/PONG.
 */
async function rawWsUpgrade(
  port: number,
  path: string,
  extraHeaders: Record<string, string> = {},
): Promise<{
  statusLine: string;
  headersText: string;
  socket: Socket;
  trailing: Buffer;
}> {
  return new Promise((resolveConn, rejectConn) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const wsKey = randomBytes(16).toString('base64');
    const lines = [
      `GET ${path} HTTP/1.1`,
      `Host: 127.0.0.1:${port}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${wsKey}`,
      'Sec-WebSocket-Version: 13',
      ...Object.entries(extraHeaders).map(([k, v]) => `${k}: ${v}`),
      '',
      '',
    ];

    let buf: Buffer = Buffer.alloc(0);

    const onError = (err: Error) => {
      rejectConn(err);
    };

    const onData = (chunk: Buffer) => {
      buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);
      const idx = buf.indexOf('\r\n\r\n');
      if (idx === -1) return;

      socket.off('data', onData);
      socket.off('error', onError);

      const headText = buf.subarray(0, idx).toString('latin1');
      const statusLine = headText.split('\r\n')[0] ?? '';
      const trailing = Buffer.from(buf.subarray(idx + 4));
      resolveConn({ statusLine, headersText: headText, socket, trailing });
    };

    socket.once('error', onError);
    socket.on('data', onData);
    socket.once('connect', () => {
      socket.write(lines.join('\r\n'));
    });
  });
}

/**
 * Helper: wire up an in-memory McpStdioServer over PassThrough streams.
 */
function createInMemoryMcpHarness(
  bridge: ExtensionBridge,
  onCloseHook?: (outputSnapshot: string[]) => void,
) {
  const input = new PassThrough();
  const output = new PassThrough();
  const lines: string[] = [];
  let remainder = '';
  const waiters: Array<(line: string) => void> = [];

  output.setEncoding('utf8');
  output.on('data', (chunk: string) => {
    remainder += chunk;
    let idx = remainder.indexOf('\n');
    while (idx !== -1) {
      const line = remainder.slice(0, idx).replace(/\r$/, '');
      remainder = remainder.slice(idx + 1);
      lines.push(line);
      const w = waiters.shift();
      w?.(line);
      idx = remainder.indexOf('\n');
    }
  });

  let resolveClosed: (() => void) | null = null;
  const closedPromise = new Promise<void>((res) => {
    resolveClosed = res;
  });

  const server = new McpStdioServer({
    bridge,
    input,
    output,
    logger: () => {},
    onClose: () => {
      onCloseHook?.([...lines]);
      resolveClosed?.();
    },
  });
  server.start();

  let consumed = 0;
  const nextJson = async (timeoutMs = 3000): Promise<Record<string, unknown>> => {
    if (consumed < lines.length) {
      return JSON.parse(lines[consumed++]!) as Record<string, unknown>;
    }
    const line = await new Promise<string>((res, rej) => {
      const timer = setTimeout(
        () => rej(new Error('Timed out waiting for in-memory MCP stdout line')),
        timeoutMs,
      );
      waiters.push((l) => {
        clearTimeout(timer);
        consumed++;
        res(l);
      });
    });
    return JSON.parse(line) as Record<string, unknown>;
  };

  const sendLine = (msg: Record<string, unknown>): void => {
    input.write(`${JSON.stringify(msg)}\n`);
  };

  return {
    server,
    input,
    output,
    lines,
    sendLine,
    nextJson,
    closedPromise,
  };
}

describe('McpStdioServer — in-memory PassThrough protocol & hardening tests', () => {
  test('handles initialize, notifications/initialized, ping, tools/list, and tools/call (valid + invalid params)', async () => {
    const calledTools: Array<{
      tool: ToolName;
      params: Record<string, unknown>;
      requestId?: string;
    }> = [];

    const stubBridge = {
      callTool: async (
        tool: ToolName,
        params: Record<string, unknown>,
        opts?: { requestId?: string },
      ): Promise<BridgeToolResult> => {
        calledTools.push({ tool, params, requestId: opts?.requestId });
        return {
          ok: true,
          data: [{ tabId: 1 }],
          text: `Executed ${tool} cleanly`,
          approxTokens: 5,
        };
      },
      cancelRequest: () => false,
    } as unknown as ExtensionBridge;

    const mcp = createInMemoryMcpHarness(stubBridge);

    try {
      // 1. initialize (2025-03-26 supported, unknown falls back to 2024-11-05)
      mcp.sendLine({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' },
      });
      const initRes = await mcp.nextJson();
      expect(initRes['id']).toBe(1);
      expect(
        (initRes['result'] as Record<string, unknown>)['protocolVersion'],
      ).toBe('2025-03-26');

      mcp.sendLine({
        jsonrpc: '2.0',
        id: 2,
        method: 'initialize',
        params: { protocolVersion: '1999-01-01' },
      });
      const initFallback = await mcp.nextJson();
      expect(
        (initFallback['result'] as Record<string, unknown>)['protocolVersion'],
      ).toBe('2024-11-05');

      // 2. notifications/initialized emits NO response
      mcp.sendLine({ jsonrpc: '2.0', method: 'notifications/initialized' });

      // 3. ping
      mcp.sendLine({ jsonrpc: '2.0', id: 3, method: 'ping' });
      const pingRes = await mcp.nextJson();
      expect(pingRes).toEqual({ jsonrpc: '2.0', id: 3, result: {} });

      // 4. tools/list
      mcp.sendLine({ jsonrpc: '2.0', id: 4, method: 'tools/list' });
      const listRes = await mcp.nextJson();
      const tools = (listRes['result'] as { tools: Array<{ name: string }> })
        .tools;
      expect(tools).toHaveLength(15);

      // 5. tools/call with valid params
      mcp.sendLine({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'whatsapp_draft_message',
          arguments: { chatName: 'Alice', text: 'Hello there!' },
        },
      });
      const validCallRes = await mcp.nextJson();
      expect(validCallRes['id']).toBe(5);
      const validCall = validCallRes['result'] as {
        isError: boolean;
        content: Array<{ text: string }>;
      };
      expect(validCall.isError).toBe(false);
      expect(validCall.content[0]?.text).toBe(
        'Executed whatsapp_draft_message cleanly',
      );
      expect(calledTools).toHaveLength(1);
      expect(calledTools[0]?.requestId).toBeTruthy();

      // 6. tools/call with invalid params (empty required string, enum mismatch, negative index, bad args type)
      const invalidToolCalls: Array<{
        id: number;
        params: Record<string, unknown>;
        expectedError: string;
      }> = [
        {
          id: 6,
          params: {
            name: 'whatsapp_draft_message',
            arguments: { text: '   ' },
          },
          expectedError: 'non-empty string',
        },
        {
          id: 7,
          params: {
            name: 'gmail_list_threads',
            arguments: { view: 'spam_invalid' },
          },
          expectedError: 'expected one of',
        },
        {
          id: 8,
          params: {
            name: 'gmail_open_thread',
            arguments: { index: -1 },
          },
          expectedError: '>= 0',
        },
        {
          id: 9,
          params: {
            name: 'unknown_tool_xyz',
            arguments: {},
          },
          expectedError: 'Unknown tool',
        },
        {
          id: 10,
          params: {
            name: 'list_tabs',
            arguments: ['not-an-object'],
          },
          expectedError: 'expected an object',
        },
      ];

      for (const tc of invalidToolCalls) {
        mcp.sendLine({
          jsonrpc: '2.0',
          id: tc.id,
          method: 'tools/call',
          params: tc.params,
        });
        const res = await mcp.nextJson();
        expect(res['id']).toBe(tc.id);
        const callResult = res['result'] as {
          isError: boolean;
          content: Array<{ text: string }>;
        };
        expect(callResult.isError).toBe(true);
        expect(callResult.content[0]?.text).toContain(tc.expectedError);
      }

      // Invalid calls MUST NOT reach bridge.callTool
      expect(calledTools).toHaveLength(1);
    } finally {
      mcp.server.stop();
    }
  });

  test('JSON-RPC 2.0 §4.1: notifications without id (ping, tools/list, tools/call) emit ZERO stdout responses', async () => {
    let callToolInvocations = 0;
    const stubBridge = {
      callTool: async (): Promise<BridgeToolResult> => {
        callToolInvocations += 1;
        return { ok: true, data: [], text: 'ok', approxTokens: 1 };
      },
      cancelRequest: () => false,
    } as unknown as ExtensionBridge;

    const mcp = createInMemoryMcpHarness(stubBridge);

    try {
      // Send notifications (no "id" field)
      mcp.sendLine({ jsonrpc: '2.0', method: 'ping' });
      mcp.sendLine({ jsonrpc: '2.0', method: 'tools/list' });
      mcp.sendLine({
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name: 'list_tabs', arguments: {} },
      });
      mcp.sendLine({ jsonrpc: '2.0', method: 'nonexistent/notification' });

      // Follow with a real request so we know all prior lines were processed
      mcp.sendLine({ jsonrpc: '2.0', id: 99, method: 'ping' });

      const firstResponse = await mcp.nextJson();
      expect(firstResponse).toEqual({ jsonrpc: '2.0', id: 99, result: {} });
      expect(mcp.lines).toHaveLength(1);
      expect(callToolInvocations).toBe(0);
    } finally {
      mcp.server.stop();
    }
  });

  test('notifications/cancelled cancels an in-flight tool call and transmits cancel_request to extension socket', async () => {
    // Wire a real ExtensionBridge (without calling start()) + in-memory socket pair
    const bridge = new ExtensionBridge({
      host: '127.0.0.1',
      port: 0,
      heartbeatIntervalMs: 0,
      logger: () => {},
    });
    const internalWsServer = (
      bridge as unknown as { wsServer: LocalWebSocketServer }
    ).wsServer;

    const upgraded = await performInMemoryUpgrade(internalWsServer);
    expect(upgraded.statusLine).toContain('101');

    // Send hello from simulated extension
    upgraded.pair.clientToServer.write(
      encodeClientMaskedFrame(
        WS_OPCODES.TEXT,
        Buffer.from(
          JSON.stringify({
            type: 'hello',
            version: PROTOCOL_VERSION,
            extensionVersion: '0.1.0-test',
            safetyMode: 'require_approval',
            paused: false,
            tabs: [],
          }),
          'utf8',
        ),
      ),
    );

    // Wait for welcome frame
    await upgraded.waitForFrameCount(1);
    const welcome = JSON.parse(
      upgraded.receivedFrames()[0]!.payload.toString('utf8'),
    ) as Record<string, unknown>;
    expect(welcome['type']).toBe('welcome');

    // Spy on cancelRequest while preserving real behavior
    const cancelCalls: Array<{ requestId: string; reason?: string }> = [];
    const origCancel = bridge.cancelRequest.bind(bridge);
    bridge.cancelRequest = (requestId: string, reason?: string) => {
      cancelCalls.push({ requestId, reason });
      return origCancel(requestId, reason);
    };

    const mcp = createInMemoryMcpHarness(bridge);

    try {
      // Launch an in-flight tools/call (extension does NOT respond yet)
      mcp.sendLine({
        jsonrpc: '2.0',
        id: 'slow-call-1',
        method: 'tools/call',
        params: { name: 'whatsapp_list_chats', arguments: { limit: 5 } },
      });

      // Wait until tool_request arrives on the extension WebSocket
      await upgraded.waitForFrameCount(2);
      const toolReq = JSON.parse(
        upgraded.receivedFrames()[1]!.payload.toString('utf8'),
      ) as Record<string, unknown>;
      expect(toolReq['type']).toBe('tool_request');
      const wireRequestId = String(toolReq['requestId']);

      // Send MCP notifications/cancelled referencing JSON-RPC id 'slow-call-1'
      mcp.sendLine({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: 'slow-call-1', reason: 'User hit stop' },
      });

      // Expect cancel_request wire message on the WebSocket
      await upgraded.waitForFrameCount(3);
      const cancelWire = JSON.parse(
        upgraded.receivedFrames()[2]!.payload.toString('utf8'),
      ) as Record<string, unknown>;
      expect(cancelWire).toEqual({
        type: 'cancel_request',
        requestId: wireRequestId,
        reason: 'User hit stop',
      });

      expect(cancelCalls).toEqual([
        { requestId: wireRequestId, reason: 'User hit stop' },
      ]);

      // And the pending MCP response completes with [CANCELLED]
      const mcpCancelRes = await mcp.nextJson();
      expect(mcpCancelRes['id']).toBe('slow-call-1');
      const callResult = mcpCancelRes['result'] as {
        isError: boolean;
        content: Array<{ text: string }>;
      };
      expect(callResult.isError).toBe(true);
      expect(callResult.content[0]?.text).toContain('[CANCELLED]');
      expect(callResult.content[0]?.text).toContain('User hit stop');
    } finally {
      mcp.server.stop();
      await bridge.stop();
    }
  });

  test('stdin EOF with trailing unterminated JSON line and in-flight async tool call flushes BOTH responses before onClose', async () => {
    const stubBridge = {
      callTool: async (tool: ToolName): Promise<BridgeToolResult> => {
        await new Promise((r) => setTimeout(r, 40));
        return {
          ok: true,
          data: [],
          text: `Async result for ${tool}`,
          approxTokens: 4,
        };
      },
      cancelRequest: () => false,
    } as unknown as ExtensionBridge;

    let snapshotAtOnClose: string[] | null = null;
    const mcp = createInMemoryMcpHarness(stubBridge, (snapshot) => {
      snapshotAtOnClose = snapshot;
    });

    // Write an async tool call (terminated with \n) PLUS a trailing unterminated ping (NO \n), then EOF immediately!
    mcp.input.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 'inflight-1',
        method: 'tools/call',
        params: { name: 'list_tabs', arguments: {} },
      })}\n`,
    );
    mcp.input.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 'unterminated-tail',
        method: 'ping',
      }),
    );
    mcp.input.end();

    await mcp.closedPromise;

    expect(snapshotAtOnClose).not.toBeNull();
    expect(snapshotAtOnClose!).toHaveLength(2);

    const parsed = snapshotAtOnClose!.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    );
    const byId = new Map(parsed.map((obj) => [obj['id'], obj]));

    expect(byId.get('unterminated-tail')).toEqual({
      jsonrpc: '2.0',
      id: 'unterminated-tail',
      result: {},
    });

    const inflightRes = byId.get('inflight-1') as {
      id: string;
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(inflightRes).toBeDefined();
    expect(inflightRes.result.isError).toBe(false);
    expect(inflightRes.result.content[0]?.text).toBe(
      'Async result for list_tabs',
    );
  });
});

describe('LocalWebSocketServer — protocol edge cases & security (zero-socket)', () => {
  test('enforces loopback-only binding by default', () => {
    expect(() => new LocalWebSocketServer({ host: '0.0.0.0', port: 0 })).toThrow(
      /non-loopback/i,
    );
    expect(
      () => new LocalWebSocketServer({ host: '192.168.1.50', port: 0 }),
    ).toThrow(/non-loopback/i);

    expect(
      () => new LocalWebSocketServer({ host: '127.0.0.1', port: 0 }),
    ).not.toThrow();
    expect(
      () => new LocalWebSocketServer({ host: 'localhost', port: 0 }),
    ).not.toThrow();
    expect(
      () =>
        new LocalWebSocketServer({
          host: '0.0.0.0',
          port: 0,
          allowNonLoopback: true,
        }),
    ).not.toThrow();
  });

  test('safeTokenEqual handles equal, unequal, and mismatched-length tokens without throwing', () => {
    expect(safeTokenEqual('secret-token-123', 'secret-token-123')).toBe(true);
    expect(safeTokenEqual('secret-token-123', 'secret-token-124')).toBe(false);
    expect(safeTokenEqual('short', 'much-longer-token-value')).toBe(false);
    expect(safeTokenEqual('much-longer-token-value', 'short')).toBe(false);
    expect(safeTokenEqual('', 'non-empty')).toBe(false);
    expect(safeTokenEqual('', '')).toBe(true);
  });

  test('encodeFrame + decodeFrames handle 7-bit, 16-bit, 64-bit, fragmented frames, and protocol errors', () => {
    // 7-bit (<126 bytes)
    const small = Buffer.from('hello-7bit', 'utf8');
    const smallDecoded = decodeFrames(encodeFrame(WS_OPCODES.TEXT, small));
    expect(smallDecoded.error).toBeUndefined();
    expect(smallDecoded.frames).toHaveLength(1);
    expect(smallDecoded.frames[0]?.masked).toBe(false);
    expect(smallDecoded.frames[0]?.payload.toString('utf8')).toBe('hello-7bit');

    // 16-bit (126..65535 bytes)
    const medium = Buffer.from('M'.repeat(2048), 'utf8');
    const medFrame = encodeFrame(WS_OPCODES.TEXT, medium);
    expect(medFrame[1]).toBe(126);
    const medDecoded = decodeFrames(medFrame);
    expect(medDecoded.error).toBeUndefined();
    expect(medDecoded.frames[0]?.payload.length).toBe(2048);

    // 64-bit (>65535 bytes)
    const large = Buffer.from('L'.repeat(70_000), 'utf8');
    const largeFrame = encodeFrame(WS_OPCODES.BINARY, large);
    expect(largeFrame[1]).toBe(127);
    const largeDecoded = decodeFrames(largeFrame);
    expect(largeDecoded.error).toBeUndefined();
    expect(largeDecoded.frames[0]?.payload.length).toBe(70_000);
    expect(largeDecoded.frames[0]?.payload.equals(large)).toBe(true);

    // Fragmented continuation frames (masked)
    const frag1 = encodeClientMaskedFrame(
      WS_OPCODES.TEXT,
      Buffer.from('part-1-', 'utf8'),
      false,
    );
    const frag2 = encodeClientMaskedFrame(
      WS_OPCODES.CONTINUATION,
      Buffer.from('part-2-', 'utf8'),
      false,
    );
    const frag3 = encodeClientMaskedFrame(
      WS_OPCODES.CONTINUATION,
      Buffer.from('part-3', 'utf8'),
      true,
    );

    const combined = Buffer.concat([frag1, frag2, frag3]);
    const fragDecoded = decodeFrames(combined);
    expect(fragDecoded.error).toBeUndefined();
    expect(fragDecoded.remaining.length).toBe(0);
    expect(fragDecoded.frames).toHaveLength(3);
    expect(fragDecoded.frames[0]?.fin).toBe(false);
    expect(fragDecoded.frames[0]?.opcode).toBe(WS_OPCODES.TEXT);
    expect(fragDecoded.frames[0]?.masked).toBe(true);
    expect(fragDecoded.frames[1]?.fin).toBe(false);
    expect(fragDecoded.frames[1]?.opcode).toBe(WS_OPCODES.CONTINUATION);
    expect(fragDecoded.frames[2]?.fin).toBe(true);
    expect(
      Buffer.concat(fragDecoded.frames.map((f) => f.payload)).toString('utf8'),
    ).toBe('part-1-part-2-part-3');

    // Non-zero RSV bits -> 1002
    const badRsv = Buffer.from([0xc1, 0x00]); // FIN=1, RSV1=1, opcode=TEXT
    expect(decodeFrames(badRsv).error?.code).toBe(1002);

    // Fragmented control frame -> 1002
    const fragPing = encodeClientMaskedFrame(
      WS_OPCODES.PING,
      Buffer.from('hi'),
      false,
    );
    expect(decodeFrames(fragPing).error?.code).toBe(1002);

    // Oversized payload -> 1009
    const tooBig = encodeFrame(WS_OPCODES.TEXT, Buffer.alloc(64));
    expect(decodeFrames(tooBig, { maxPayloadBytes: 32 }).error?.code).toBe(
      1009,
    );
  });

  test('WsClient.close sanitizes reserved wire close codes (1005, 1006, 1015) to 1000', () => {
    for (const reserved of [1005, 1006, 1015]) {
      const sink = new PassThrough();
      const chunks: Buffer[] = [];
      sink.on('data', (c: Buffer) => chunks.push(c));

      const client = new WsClient(sink);
      client.close(reserved, 'reserved-test');

      const decoded = decodeFrames(Buffer.concat(chunks));
      expect(decoded.frames).toHaveLength(1);
      expect(decoded.frames[0]?.opcode).toBe(WS_OPCODES.CLOSE);
      expect(decoded.frames[0]?.payload.readUInt16BE(0)).toBe(1000);
      expect(decoded.frames[0]?.payload.subarray(2).toString('utf8')).toBe(
        'reserved-test',
      );
    }
  });

  test('rejects unmasked client frames with close 1002', async () => {
    const closeEvents: Array<{ code: number; reason: string }> = [];
    const server = new LocalWebSocketServer({
      host: '127.0.0.1',
      port: 0,
      onClose: (_client, code, reason) => {
        closeEvents.push({ code, reason });
      },
    });

    const upgraded = await performInMemoryUpgrade(server);
    expect(upgraded.statusLine).toContain('101');

    // Send an UNMASKED text frame from client -> violates RFC 6455 §5.1
    upgraded.pair.clientToServer.write(
      encodeFrame(WS_OPCODES.TEXT, Buffer.from('unmasked-client-frame')),
    );

    await upgraded.waitForFrameCount(1);
    const closeFrame = upgraded.receivedFrames()[0]!;
    expect(closeFrame.opcode).toBe(WS_OPCODES.CLOSE);
    expect(closeFrame.payload.readUInt16BE(0)).toBe(1002);
    expect(closeEvents).toEqual([
      { code: 1002, reason: 'Client frames must be masked' },
    ]);
  });

  test('rejects 1-byte close payloads with close 1002', async () => {
    const closeEvents: Array<{ code: number; reason: string }> = [];
    const server = new LocalWebSocketServer({
      host: '127.0.0.1',
      port: 0,
      onClose: (_client, code, reason) => {
        closeEvents.push({ code, reason });
      },
    });

    const upgraded = await performInMemoryUpgrade(server);
    expect(upgraded.statusLine).toContain('101');

    // Send masked CLOSE frame with invalid 1-byte payload
    upgraded.pair.clientToServer.write(
      encodeClientMaskedFrame(WS_OPCODES.CLOSE, Buffer.from([0x03])),
    );

    await upgraded.waitForFrameCount(1);
    const closeFrame = upgraded.receivedFrames()[0]!;
    expect(closeFrame.opcode).toBe(WS_OPCODES.CLOSE);
    expect(closeFrame.payload.readUInt16BE(0)).toBe(1002);
    expect(closeEvents).toEqual([
      { code: 1002, reason: 'Invalid close frame payload length' },
    ]);
  });

  test('echoes safe wire close code 1000 when client sends reserved close codes (1005, 1006, 1015) or empty close', async () => {
    for (const testCase of [
      { label: 'empty close', payload: Buffer.alloc(0), expectedEventCode: 1005 },
      {
        label: 'reserved 1005',
        payload: (() => {
          const b = Buffer.alloc(2);
          b.writeUInt16BE(1005, 0);
          return b;
        })(),
        expectedEventCode: 1005,
      },
      {
        label: 'reserved 1006',
        payload: (() => {
          const b = Buffer.alloc(2);
          b.writeUInt16BE(1006, 0);
          return b;
        })(),
        expectedEventCode: 1006,
      },
      {
        label: 'reserved 1015',
        payload: (() => {
          const b = Buffer.alloc(2);
          b.writeUInt16BE(1015, 0);
          return b;
        })(),
        expectedEventCode: 1015,
      },
    ]) {
      const closeEvents: Array<{ code: number; reason: string }> = [];
      const server = new LocalWebSocketServer({
        host: '127.0.0.1',
        port: 0,
        onClose: (_client, code, reason) => {
          closeEvents.push({ code, reason });
        },
      });

      const upgraded = await performInMemoryUpgrade(server);
      expect(upgraded.statusLine).toContain('101');

      upgraded.pair.clientToServer.write(
        encodeClientMaskedFrame(WS_OPCODES.CLOSE, testCase.payload),
      );

      await upgraded.waitForFrameCount(1);
      const echoed = upgraded.receivedFrames()[0]!;
      expect(echoed.opcode).toBe(WS_OPCODES.CLOSE);
      expect(echoed.payload.readUInt16BE(0)).toBe(1000);
      expect(closeEvents[0]?.code).toBe(testCase.expectedEventCode);
    }
  });
});

describe('LocalWebSocketServer — live 127.0.0.1 HTTP /health, auth, framing & ping/pong', () => {
  test('serves /health, enforces bearer token auth (query/header/subprotocol/401), reassembles fragmented frames, and handles server ping/pong', async () => {
    if (!(await canConnectLoopback())) {
      logLoopbackSkipOnce('HTTP /health + live WebSocket auth');
      return;
    }

    const SECRET = 'super-secret-bridge-token';
    const receivedMessages: string[] = [];
    const receivedPongs: Buffer[] = [];
    let latestServerClient: WsClientType | null = null;

    const server = new LocalWebSocketServer({
      host: '127.0.0.1',
      port: 0,
      token: SECRET,
      getHealthExtra: () => ({ customTag: 'test-suite' }),
      onConnection: (client) => {
        latestServerClient = client;
      },
      onMessage: (_client, msg) => {
        receivedMessages.push(msg);
      },
      onPong: (_client, data) => {
        receivedPongs.push(data);
      },
    });

    const { port } = await server.start();
    const openSockets: Socket[] = [];

    try {
      // 1. /health endpoint
      const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
      expect(healthRes.status).toBe(200);
      const healthBody = (await healthRes.json()) as Record<string, unknown>;
      expect(healthBody['ok']).toBe(true);
      expect(healthBody['clients']).toBe(0);
      expect(healthBody['customTag']).toBe('test-suite');

      const notFoundRes = await fetch(`http://127.0.0.1:${port}/nope`);
      expect(notFoundRes.status).toBe(404);

      // 2. Invalid / missing token -> 401
      const unauth = await rawWsUpgrade(port, '/');
      openSockets.push(unauth.socket);
      expect(unauth.statusLine).toContain('401');

      const wrongToken = await rawWsUpgrade(port, '/?token=wrong');
      openSockets.push(wrongToken.socket);
      expect(wrongToken.statusLine).toContain('401');

      // 3. Valid query token -> 101
      const viaQuery = await rawWsUpgrade(port, `/?token=${SECRET}`);
      openSockets.push(viaQuery.socket);
      expect(viaQuery.statusLine).toContain('101');

      // 4. Valid Authorization: Bearer header -> 101
      const viaHeader = await rawWsUpgrade(port, '/', {
        Authorization: `Bearer ${SECRET}`,
      });
      openSockets.push(viaHeader.socket);
      expect(viaHeader.statusLine).toContain('101');

      // 5. Valid Sec-WebSocket-Protocol: bearer.<token> -> 101 + echoed protocol
      const viaProto = await rawWsUpgrade(port, '/', {
        'Sec-WebSocket-Protocol': `bearer.${SECRET}`,
      });
      openSockets.push(viaProto.socket);
      expect(viaProto.statusLine).toContain('101');
      expect(viaProto.headersText).toContain(
        `Sec-WebSocket-Protocol: bearer.${SECRET}`,
      );

      // 6. Send fragmented + 64-bit payload frames over live connection
      const bigPayload = 'X'.repeat(70_000);
      const f1 = encodeClientMaskedFrame(
        WS_OPCODES.TEXT,
        Buffer.from('hello ', 'utf8'),
        false,
      );
      const f2 = encodeClientMaskedFrame(
        WS_OPCODES.CONTINUATION,
        Buffer.from('fragmented ', 'utf8'),
        false,
      );
      const f3 = encodeClientMaskedFrame(
        WS_OPCODES.CONTINUATION,
        Buffer.from('world!', 'utf8'),
        true,
      );
      const bigFrame = encodeClientMaskedFrame(
        WS_OPCODES.TEXT,
        Buffer.from(bigPayload, 'utf8'),
        true,
      );

      viaProto.socket.write(Buffer.concat([f1, f2, f3, bigFrame]));

      // Wait until both messages arrive
      const waitUntil = async (pred: () => boolean, ms = 2000) => {
        const start = Date.now();
        while (!pred()) {
          if (Date.now() - start > ms) {
            throw new Error('Timed out waiting for WebSocket server event');
          }
          await new Promise((r) => setTimeout(r, 15));
        }
      };

      await waitUntil(() => receivedMessages.length >= 2);
      expect(receivedMessages[0]).toBe('hello fragmented world!');
      expect(receivedMessages[1]).toBe(bigPayload);

      // 7. Server-initiated PING -> client receives PING frame and replies with PONG
      const pingPayload = Buffer.from('hb-42', 'utf8');
      let clientRx: Buffer = Buffer.from(viaProto.trailing);
      let sawPingPayload: Buffer | null = null;

      viaProto.socket.on('data', (chunk: Buffer) => {
        clientRx = Buffer.concat([clientRx, chunk]);
        const dec = decodeFrames(clientRx);
        clientRx = dec.remaining;
        for (const frame of dec.frames) {
          if (frame.opcode === WS_OPCODES.PING) {
            sawPingPayload = frame.payload;
            viaProto.socket.write(
              encodeClientMaskedFrame(WS_OPCODES.PONG, frame.payload, true),
            );
          }
        }
      });

      expect(latestServerClient).not.toBeNull();
      expect(latestServerClient!.ping(pingPayload)).toBe(true);

      await waitUntil(() => receivedPongs.length >= 1);
      expect(sawPingPayload).not.toBeNull();
      expect(sawPingPayload!.toString('utf8')).toBe('hb-42');
      expect(receivedPongs[0]?.toString('utf8')).toBe('hb-42');
    } finally {
      for (const s of openSockets) {
        if (!s.destroyed) s.destroy();
      }
      await server.stop();
    }
  });
});

describe('Real Subprocess E2E MCP Server + Extension WebSocket Bridge', () => {
  let child: ChildProcessWithoutNullStreams | null = null;

  afterAll(() => {
    if (child && !child.killed) {
      child.kill('SIGTERM');
    }
  });

  test('spawns packages/bridge/dist/cli.js, pairs simulated extension over WebSocket, handles MCP JSON-RPC with clean stdout, and handles disconnects', async () => {
    if (!(await canConnectLoopback())) {
      logLoopbackSkipOnce('Subprocess MCP + Extension WebSocket E2E');
      return;
    }

    const nodeBin = resolveNodeBinary();
    child = spawn(nodeBin, [CLI_PATH, '--port', '0'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const stdoutLines: string[] = [];
    let stdoutRemainder = '';
    const lineWaiters: Array<(line: string) => void> = [];

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutRemainder += chunk;
      let idx = stdoutRemainder.indexOf('\n');
      while (idx !== -1) {
        const line = stdoutRemainder.slice(0, idx).replace(/\r$/, '');
        stdoutRemainder = stdoutRemainder.slice(idx + 1);
        stdoutLines.push(line);
        const waiter = lineWaiters.shift();
        if (waiter) {
          waiter(line);
        }
        idx = stdoutRemainder.indexOf('\n');
      }
    });

    let stderrLog = '';
    const port = await new Promise<number>((resolvePort, rejectPort) => {
      const timer = setTimeout(() => {
        rejectPort(
          new Error(
            `Timed out waiting for CLI bridge port. stderr:\n${stderrLog}`,
          ),
        );
      }, 8000);

      child!.stderr.setEncoding('utf8');
      child!.stderr.on('data', (chunk: string) => {
        stderrLog += chunk;
        const m = stderrLog.match(/ws:\/\/127\.0\.0\.1:(\d+)/);
        if (m && m[1]) {
          clearTimeout(timer);
          resolvePort(Number.parseInt(m[1], 10));
        }
      });

      child!.once('exit', (code) => {
        clearTimeout(timer);
        rejectPort(
          new Error(`CLI exited prematurely with code ${code}:\n${stderrLog}`),
        );
      });
    });

    expect(port).toBeGreaterThan(0);

    let consumedIdx = 0;
    const nextStdoutJson = async (): Promise<Record<string, unknown>> => {
      if (consumedIdx < stdoutLines.length) {
        const raw = stdoutLines[consumedIdx++]!;
        return JSON.parse(raw) as Record<string, unknown>;
      }
      const line = await new Promise<string>((resolveLine, rejectLine) => {
        const timer = setTimeout(
          () => rejectLine(new Error('Timed out waiting for MCP stdout line')),
          5000,
        );
        lineWaiters.push((l) => {
          clearTimeout(timer);
          consumedIdx++;
          resolveLine(l);
        });
      });
      return JSON.parse(line) as Record<string, unknown>;
    };

    const sendMcp = (msg: Record<string, unknown>): void => {
      child!.stdin.write(`${JSON.stringify(msg)}\n`);
    };

    // Connect simulated Chrome extension over real WebSocket
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    let disconnectOnNextTool = false;

    const welcomePromise = new Promise<Record<string, unknown>>(
      (resolveWelcome, rejectWelcome) => {
        const timer = setTimeout(
          () => rejectWelcome(new Error('Timed out waiting for welcome')),
          5000,
        );

        ws.addEventListener('open', () => {
          ws.send(
            JSON.stringify({
              type: 'hello',
              version: PROTOCOL_VERSION,
              extensionVersion: '0.1.0-test',
              safetyMode: 'require_approval',
              paused: false,
              tabs: [
                {
                  tabId: 77,
                  app: 'whatsapp',
                  url: 'https://web.whatsapp.com/',
                  title: 'WhatsApp',
                  active: true,
                  paused: false,
                  authenticated: true,
                  pageState: 'chat_open',
                },
              ],
            }),
          );
        });

        ws.addEventListener('message', (event) => {
          const parsed = JSON.parse(String(event.data)) as Record<
            string,
            unknown
          >;
          if (parsed['type'] === 'welcome') {
            clearTimeout(timer);
            resolveWelcome(parsed);
            return;
          }

          if (parsed['type'] === 'tool_request') {
            const requestId = String(parsed['requestId']);
            const tool = String(parsed['tool']);

            if (disconnectOnNextTool) {
              ws.close(1000, 'Simulated mid-call disconnect');
              return;
            }

            if (tool === 'list_tabs') {
              ws.send(
                JSON.stringify({
                  type: 'tool_response',
                  requestId,
                  ok: true,
                  data: [
                    {
                      tabId: 77,
                      app: 'whatsapp',
                      url: 'https://web.whatsapp.com/',
                      title: 'WhatsApp',
                      active: true,
                      paused: false,
                      authenticated: true,
                      pageState: 'chat_open',
                    },
                  ],
                }),
              );
              return;
            }

            if (tool === 'whatsapp_list_chats') {
              ws.send(
                JSON.stringify({
                  type: 'tool_response',
                  requestId,
                  ok: true,
                  data: [
                    {
                      id: 'chat-alice',
                      name: 'Alice Johnson',
                      lastMessage: 'See you soon!',
                      timestamp: '10:42 AM',
                      unreadCount: 2,
                      isMuted: false,
                      isGroup: false,
                      isPinned: false,
                      selected: true,
                    },
                  ],
                }),
              );
              return;
            }
          }
        });
      },
    );

    const welcome = await welcomePromise;
    expect(welcome['type']).toBe('welcome');
    expect(welcome['version']).toBe(PROTOCOL_VERSION);

    // 1. initialize
    sendMcp({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    });
    const initRes = await nextStdoutJson();
    expect(initRes['jsonrpc']).toBe('2.0');
    expect(initRes['id']).toBe(1);
    const initResult = initRes['result'] as Record<string, unknown>;
    expect(initResult['protocolVersion']).toBe('2024-11-05');
    expect((initResult['serverInfo'] as Record<string, unknown>)['name']).toBe(
      'message-browser',
    );

    // 2. notifications/initialized (must emit NO response)
    sendMcp({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });

    // 3. tools/list
    sendMcp({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    const listRes = await nextStdoutJson();
    expect(listRes['id']).toBe(2);
    const tools = (
      listRes['result'] as { tools: Array<{ name: string }> }
    ).tools;
    expect(tools).toHaveLength(15);
    expect(tools.some((t) => t.name === 'whatsapp_list_chats')).toBe(true);
    expect(tools.some((t) => t.name === 'gmail_reply_thread')).toBe(true);

    // 4. tools/call -> list_tabs
    sendMcp({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'list_tabs', arguments: {} },
    });
    const tabsRes = await nextStdoutJson();
    expect(tabsRes['id']).toBe(3);
    const tabsCall = tabsRes['result'] as {
      isError: boolean;
      content: Array<{ type: string; text: string }>;
    };
    expect(tabsCall.isError).toBe(false);
    expect(tabsCall.content[0]?.text).toContain('tab:77 [whatsapp]');

    // 5. tools/call -> whatsapp_list_chats
    sendMcp({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'whatsapp_list_chats', arguments: { limit: 10 } },
    });
    const chatsRes = await nextStdoutJson();
    expect(chatsRes['id']).toBe(4);
    const chatsCall = chatsRes['result'] as {
      isError: boolean;
      content: Array<{ type: string; text: string }>;
    };
    expect(chatsCall.isError).toBe(false);
    expect(chatsCall.content[0]?.text).toContain('Alice Johnson');
    expect(chatsCall.content[0]?.text).toContain('[2 unread]');

    // 6. Disconnect mid-request -> EXTENSION_DISCONNECTED error
    disconnectOnNextTool = true;
    sendMcp({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'whatsapp_list_chats', arguments: {} },
    });
    const midDisconnectRes = await nextStdoutJson();
    expect(midDisconnectRes['id']).toBe(5);
    const midDisconnectCall = midDisconnectRes['result'] as {
      isError: boolean;
      content: Array<{ type: string; text: string }>;
    };
    expect(midDisconnectCall.isError).toBe(true);
    expect(midDisconnectCall.content[0]?.text).toContain(
      'EXTENSION_DISCONNECTED',
    );

    // 7. Subsequent tool call while disconnected -> EXTENSION_NOT_CONNECTED error
    sendMcp({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'list_tabs', arguments: {} },
    });
    const noExtRes = await nextStdoutJson();
    expect(noExtRes['id']).toBe(6);
    const noExtCall = noExtRes['result'] as {
      isError: boolean;
      content: Array<{ type: string; text: string }>;
    };
    expect(noExtCall.isError).toBe(true);
    expect(noExtCall.content[0]?.text).toContain('EXTENSION_NOT_CONNECTED');

    // Verify ZERO non-JSON noise on child stdout across the entire session!
    expect(stdoutLines.length).toBe(6);
    for (const rawLine of stdoutLines) {
      const obj = JSON.parse(rawLine) as Record<string, unknown>;
      expect(obj['jsonrpc']).toBe('2.0');
    }

    // Close stdin so CLI exits cleanly
    const exitPromise = new Promise<number | null>((resolveExit) => {
      child!.once('exit', (code) => resolveExit(code));
    });
    child.stdin.end();
    const exitCode = await exitPromise;
    expect(exitCode).toBe(0);
    child = null;
  }, 20_000);
});
