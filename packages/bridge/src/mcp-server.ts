import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import {
  TOOL_DEFINITIONS,
  isToolName,
  validateToolParams,
} from '@message-browser/shared';
import type { ExtensionBridge } from './bridge-runtime.js';

export const MCP_SERVER_NAME = 'message-browser';
export const MCP_SERVER_VERSION = '0.1.0';
export const DEFAULT_MCP_PROTOCOL_VERSION = '2024-11-05';

const SUPPORTED_MCP_PROTOCOL_VERSIONS = new Set(['2024-11-05', '2025-03-26']);

export type JsonRpcId = string | number | null;

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export type JsonRpcResponse =
  | {
      jsonrpc: '2.0';
      id: JsonRpcId;
      result: unknown;
    }
  | {
      jsonrpc: '2.0';
      id: JsonRpcId;
      error: JsonRpcErrorObject;
    };

export interface McpToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  isError: boolean;
}

export interface McpStdioServerOptions {
  bridge: ExtensionBridge;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  logger?: (msg: string) => void;
  onClose?: () => void;
}

export interface HandleJsonRpcContext {
  activeRequests: Map<string | number, string>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractId(msg: Record<string, unknown>): {
  hasId: boolean;
  id: JsonRpcId;
} {
  if (!Object.prototype.hasOwnProperty.call(msg, 'id') || msg['id'] === undefined) {
    return { hasId: false, id: null };
  }
  const raw = msg['id'];
  if (typeof raw === 'string' || typeof raw === 'number' || raw === null) {
    return { hasId: true, id: raw };
  }
  return { hasId: true, id: null };
}

function errorResponse(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  const err: JsonRpcErrorObject =
    data !== undefined ? { code, message, data } : { code, message };
  return {
    jsonrpc: '2.0',
    id,
    error: err,
  };
}

function resultResponse(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    result,
  };
}

function defaultLogger(msg: string): void {
  process.stderr.write(`[mcp] ${msg}\n`);
}

/**
 * Handles a single parsed JSON-RPC 2.0 MCP message against an ExtensionBridge.
 * Returns null for notifications that do not expect a response.
 */
export async function handleJsonRpcMessage(
  msg: unknown,
  bridge: ExtensionBridge,
  context?: HandleJsonRpcContext,
): Promise<JsonRpcResponse | null> {
  if (!isRecord(msg)) {
    return errorResponse(null, -32600, 'Invalid Request: expected JSON object');
  }

  const { hasId, id } = extractId(msg);

  if (msg['jsonrpc'] !== '2.0' || typeof msg['method'] !== 'string') {
    return errorResponse(id, -32600, 'Invalid Request: missing jsonrpc "2.0" or method');
  }

  const method = msg['method'];
  const params = isRecord(msg['params']) ? msg['params'] : {};

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'notifications/cancelled') {
    const targetId = params['requestId'];
    const reason =
      typeof params['reason'] === 'string' ? params['reason'] : undefined;
    if (typeof targetId === 'string' || typeof targetId === 'number') {
      if (context) {
        const bridgeRequestId = context.activeRequests.get(targetId);
        if (bridgeRequestId) {
          context.activeRequests.delete(targetId);
          bridge.cancelRequest(bridgeRequestId, reason);
        }
      } else if (typeof targetId === 'string') {
        bridge.cancelRequest(targetId, reason);
      }
    }
    return null;
  }

  // JSON-RPC 2.0 §4.1: The server MUST NOT reply to any notification (no "id").
  if (!hasId) {
    return null;
  }

  switch (method) {
    case 'initialize': {
      const requestedVersion =
        typeof params['protocolVersion'] === 'string'
          ? params['protocolVersion']
          : DEFAULT_MCP_PROTOCOL_VERSION;
      const protocolVersion = SUPPORTED_MCP_PROTOCOL_VERSIONS.has(requestedVersion)
        ? requestedVersion
        : DEFAULT_MCP_PROTOCOL_VERSION;

      return resultResponse(id, {
        protocolVersion,
        capabilities: {
          tools: {
            listChanged: false,
          },
        },
        serverInfo: {
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
        },
      });
    }

    case 'ping': {
      return resultResponse(id, {});
    }

    case 'tools/list': {
      const tools = TOOL_DEFINITIONS.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
      return resultResponse(id, { tools });
    }

    case 'tools/call': {
      const toolName = params['name'];
      if (typeof toolName !== 'string' || toolName.length === 0) {
        const result: McpToolCallResult = {
          content: [
            {
              type: 'text',
              text: 'Invalid tools/call parameters: "name" must be a non-empty string.',
            },
          ],
          isError: true,
        };
        return resultResponse(id, result);
      }

      if (!isToolName(toolName)) {
        const result: McpToolCallResult = {
          content: [
            {
              type: 'text',
              text: `Unknown tool "${toolName}". Call tools/list to view available Message Browser tools.`,
            },
          ],
          isError: true,
        };
        return resultResponse(id, result);
      }

      const rawArgs = params['arguments'];
      if (rawArgs !== undefined && !isRecord(rawArgs)) {
        const result: McpToolCallResult = {
          content: [
            {
              type: 'text',
              text: `Invalid arguments for tool "${toolName}": expected an object.`,
            },
          ],
          isError: true,
        };
        return resultResponse(id, result);
      }

      const args = rawArgs ?? {};
      const validation = validateToolParams(toolName, args);
      if (!validation.ok) {
        const result: McpToolCallResult = {
          content: [
            {
              type: 'text',
              text: validation.error,
            },
          ],
          isError: true,
        };
        return resultResponse(id, result);
      }

      const bridgeRequestId = randomUUID();
      const canTrack =
        context !== undefined &&
        (typeof id === 'string' || typeof id === 'number');
      if (canTrack) {
        context.activeRequests.set(id, bridgeRequestId);
      }

      try {
        const outcome = await bridge.callTool(toolName, args, {
          requestId: bridgeRequestId,
        });
        if (outcome.ok) {
          const result: McpToolCallResult = {
            content: [{ type: 'text', text: outcome.text }],
            isError: false,
          };
          return resultResponse(id, result);
        }

        const prefix = outcome.code ? `[${outcome.code}] ` : '';
        const result: McpToolCallResult = {
          content: [{ type: 'text', text: `${prefix}${outcome.error}` }],
          isError: true,
        };
        return resultResponse(id, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const result: McpToolCallResult = {
          content: [
            {
              type: 'text',
              text: `Tool "${toolName}" failed unexpectedly: ${message}`,
            },
          ],
          isError: true,
        };
        return resultResponse(id, result);
      } finally {
        if (canTrack && context.activeRequests.get(id) === bridgeRequestId) {
          context.activeRequests.delete(id);
        }
      }
    }

    default: {
      return errorResponse(id, -32601, `Method not found: ${method}`);
    }
  }
}

export class McpStdioServer {
  private readonly bridge: ExtensionBridge;
  private readonly input: NodeJS.ReadableStream;
  private readonly output: NodeJS.WritableStream;
  private readonly log: (msg: string) => void;
  private readonly onCloseCallback: (() => void) | undefined;

  private readonly decoder = new StringDecoder('utf8');
  private readonly pendingPromises = new Set<Promise<void>>();
  private readonly activeRequests = new Map<string | number, string>();
  private lineBuffer = '';
  private acceptingInput = false;
  private outputOpen = false;
  private closeNotified = false;

  private readonly onDataBound: (chunk: Buffer | string) => void;
  private readonly onEndBound: () => void;
  private readonly onErrorBound: (err: Error) => void;

  public constructor(options: McpStdioServerOptions) {
    this.bridge = options.bridge;
    this.input = options.input ?? process.stdin;
    this.output = options.output ?? process.stdout;
    this.log = options.logger ?? defaultLogger;
    this.onCloseCallback = options.onClose;

    this.onDataBound = (chunk) => this.handleChunk(chunk);
    this.onEndBound = () => this.handleEnd();
    this.onErrorBound = (err) => {
      this.log(`stdio input error: ${err.message}`);
    };
  }

  public start(): void {
    if (this.acceptingInput) {
      return;
    }
    this.acceptingInput = true;
    this.outputOpen = true;
    this.closeNotified = false;
    this.input.on('data', this.onDataBound);
    this.input.on('end', this.onEndBound);
    this.input.on('error', this.onErrorBound);
    this.input.resume();
  }

  public stop(): void {
    if (!this.acceptingInput && !this.outputOpen) {
      return;
    }
    this.acceptingInput = false;
    this.outputOpen = false;
    this.activeRequests.clear();
    this.input.off('data', this.onDataBound);
    this.input.off('end', this.onEndBound);
    this.input.off('error', this.onErrorBound);
  }

  private handleChunk(chunk: Buffer | string): void {
    if (!this.acceptingInput) {
      return;
    }
    const text =
      typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
    this.lineBuffer += text;
    this.drainLines();
  }

  private handleEnd(): void {
    if (!this.acceptingInput) {
      return;
    }
    this.acceptingInput = false;
    this.input.off('data', this.onDataBound);
    this.input.off('end', this.onEndBound);
    this.input.off('error', this.onErrorBound);

    const remaining = this.decoder.end();
    if (remaining.length > 0) {
      this.lineBuffer += remaining;
    }
    this.drainLines(true);

    void this.waitForPendingAndClose();
  }

  private async waitForPendingAndClose(): Promise<void> {
    while (this.pendingPromises.size > 0) {
      await Promise.allSettled(Array.from(this.pendingPromises));
    }
    this.outputOpen = false;
    if (!this.closeNotified) {
      this.closeNotified = true;
      this.onCloseCallback?.();
    }
  }

  private drainLines(flushTail = false): void {
    let newlineIndex = this.lineBuffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = this.lineBuffer.slice(0, newlineIndex).replace(/\r$/, '');
      this.lineBuffer = this.lineBuffer.slice(newlineIndex + 1);
      this.processLine(line);
      newlineIndex = this.lineBuffer.indexOf('\n');
    }

    if (flushTail && this.lineBuffer.trim().length > 0) {
      const tail = this.lineBuffer.replace(/\r$/, '');
      this.lineBuffer = '';
      this.processLine(tail);
    }
  }

  private processLine(rawLine: string): void {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      if (this.outputOpen) {
        this.writeResponse(errorResponse(null, -32700, 'Parse error'));
      }
      return;
    }

    const task = handleJsonRpcMessage(parsed, this.bridge, {
      activeRequests: this.activeRequests,
    })
      .then((response) => {
        if (response !== null && this.outputOpen) {
          this.writeResponse(response);
        }
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.log(`Unhandled JSON-RPC error: ${message}`);
        if (this.outputOpen) {
          this.writeResponse(errorResponse(null, -32603, 'Internal error'));
        }
      })
      .finally(() => {
        this.pendingPromises.delete(task);
      });

    this.pendingPromises.add(task);
  }

  private writeResponse(response: JsonRpcResponse): void {
    try {
      this.output.write(`${JSON.stringify(response)}\n`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log(`Failed writing MCP response: ${message}`);
    }
  }
}
