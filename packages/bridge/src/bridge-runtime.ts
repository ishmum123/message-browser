import { randomUUID } from 'node:crypto';
import {
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
  PROTOCOL_VERSION,
  estimateTokens,
  formatToolResult,
  parseWireMessage,
  toolRequiresApproval,
  type BridgeToExtensionMessage,
  type OutputFormat,
  type SafetyMode,
  type TabInfo,
  type ToolName,
} from '@message-browser/shared';
import { LocalWebSocketServer, type WsClient } from './ws-server.js';

export const DEFAULT_TOOL_TIMEOUT_MS = 60_000;
export const DEFAULT_APPROVAL_TIMEOUT_MS = 180_000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 20_000;
export const DEFAULT_MAX_MISSED_PONGS = 3;

export type BridgeToolResult =
  | {
      ok: true;
      data: unknown;
      text: string;
      approxTokens: number;
    }
  | {
      ok: false;
      error: string;
      code?: string;
    };

export interface ExtensionBridgeStatus {
  connected: boolean;
  tabs: TabInfo[];
  safetyMode?: SafetyMode;
  paused?: boolean;
  pendingRequests: number;
  extensionVersion?: string;
  port: number;
}

export interface ExtensionBridgeOptions {
  host?: string;
  port?: number;
  token?: string;
  heartbeatIntervalMs?: number;
  maxMissedPongs?: number;
  defaultTimeoutMs?: number;
  approvalTimeoutMs?: number;
  logger?: (message: string) => void;
}

interface PendingRequest {
  requestId: string;
  clientId: string;
  tool: ToolName;
  format: OutputFormat;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: BridgeToolResult) => void;
}

function defaultLogger(message: string): void {
  process.stderr.write(`[bridge] ${message}\n`);
}

function resolveOutputFormat(params: Record<string, unknown>): OutputFormat {
  return params['format'] === 'json' ? 'json' : 'compact';
}

export class ExtensionBridge {
  private readonly bridgeId: string;
  private readonly host: string;
  private readonly configuredPort: number;
  private readonly heartbeatIntervalMs: number;
  private readonly maxMissedPongs: number;
  private readonly defaultTimeoutMs: number;
  private readonly approvalTimeoutMs: number;
  private readonly log: (message: string) => void;
  private readonly wsServer: LocalWebSocketServer;

  private activeClient: WsClient | null = null;
  private boundPort: number | null = null;
  private tabs: TabInfo[] = [];
  private safetyMode: SafetyMode | undefined;
  private paused: boolean | undefined;
  private extensionVersion: string | undefined;
  private pendingApprovals = 0;
  private lastSeenAt = 0;
  private missedPongs = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private readonly pending = new Map<string, PendingRequest>();

  public constructor(options: ExtensionBridgeOptions = {}) {
    this.bridgeId = randomUUID();
    this.host = options.host ?? DEFAULT_BRIDGE_HOST;
    this.configuredPort = options.port ?? DEFAULT_BRIDGE_PORT;
    this.heartbeatIntervalMs =
      options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.maxMissedPongs = options.maxMissedPongs ?? DEFAULT_MAX_MISSED_PONGS;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
    this.approvalTimeoutMs =
      options.approvalTimeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS;
    this.log = options.logger ?? defaultLogger;

    this.wsServer = new LocalWebSocketServer({
      host: this.host,
      port: this.configuredPort,
      token: options.token,
      getHealthExtra: () => ({
        bridgeId: this.bridgeId,
        extensionConnected: this.isConnected(),
        tabs: this.tabs.length,
        safetyMode: this.safetyMode ?? null,
        paused: this.paused ?? false,
        extensionVersion: this.extensionVersion ?? null,
        pendingApprovals: this.pendingApprovals,
        pendingRequests: this.pending.size,
      }),
      onConnection: (client) => this.handleConnection(client),
      onMessage: (client, raw) => this.handleMessage(client, raw),
      onClose: (client, code, reason) => this.handleClose(client, code, reason),
      onPong: (client) => {
        if (this.activeClient?.id === client.id) {
          this.lastSeenAt = Date.now();
          this.missedPongs = 0;
        }
      },
      onError: (err) => {
        this.log(`WebSocket error: ${err.message}`);
      },
    });
  }

  public async start(): Promise<{ host: string; port: number }> {
    const addr = await this.wsServer.start();
    this.boundPort = addr.port;
    this.startHeartbeat();
    return addr;
  }

  public async stop(): Promise<void> {
    this.stopHeartbeat();

    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.resolve({
        ok: false,
        code: 'BRIDGE_STOPPED',
        error: 'Bridge server is shutting down.',
      });
    }
    this.pending.clear();

    this.activeClient = null;
    await this.wsServer.stop();
    this.boundPort = null;
  }

  public isConnected(): boolean {
    return this.activeClient !== null && this.activeClient.isOpen;
  }

  public getPort(): number {
    return this.boundPort ?? this.configuredPort;
  }

  public getStatus(): ExtensionBridgeStatus {
    return {
      connected: this.isConnected(),
      tabs: [...this.tabs],
      safetyMode: this.safetyMode,
      paused: this.paused,
      pendingRequests: this.pending.size,
      extensionVersion: this.extensionVersion,
      port: this.getPort(),
    };
  }

  public async callTool(
    tool: ToolName,
    params: Record<string, unknown> = {},
    opts: { timeoutMs?: number; requestId?: string } = {},
  ): Promise<BridgeToolResult> {
    const client = this.activeClient;
    if (!client || !client.isOpen) {
      const port = this.getPort();
      return {
        ok: false,
        code: 'EXTENSION_NOT_CONNECTED',
        error:
          `Chrome extension is not connected to ws://${this.host}:${port}. ` +
          'Load the Message Browser unpacked extension in chrome://extensions, ' +
          'open WhatsApp Web or Gmail, and check the extension Side Panel to verify the bridge port matches.',
      };
    }

    const requiresApproval = toolRequiresApproval(tool, params);
    const timeoutMs =
      opts.timeoutMs ??
      (requiresApproval ? this.approvalTimeoutMs : this.defaultTimeoutMs);
    const requestId =
      opts.requestId && opts.requestId.length > 0
        ? opts.requestId
        : randomUUID();
    const format = resolveOutputFormat(params);

    const wireMsg: BridgeToExtensionMessage = {
      type: 'tool_request',
      requestId,
      tool,
      params,
      timeoutMs,
    };

    return new Promise<BridgeToolResult>((resolve) => {
      const timer = this.createRequestTimeout(requestId, tool, timeoutMs);

      this.pending.set(requestId, {
        requestId,
        clientId: client.id,
        tool,
        format,
        timer,
        resolve,
      });

      const sent = this.sendWire(client, wireMsg);
      if (!sent) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve({
          ok: false,
          code: 'SEND_FAILED',
          error: 'Failed to transmit tool request to Chrome extension socket.',
        });
      }
    });
  }

  public cancelRequest(requestId: string, reason?: string): boolean {
    const entry = this.pending.get(requestId);
    if (!entry) {
      return false;
    }

    clearTimeout(entry.timer);
    this.pending.delete(requestId);

    const cancelReason =
      reason && reason.trim().length > 0 ? reason.trim() : 'Cancelled by client';

    if (this.activeClient?.isOpen && this.activeClient.id === entry.clientId) {
      this.sendWire(this.activeClient, {
        type: 'cancel_request',
        requestId,
        reason: cancelReason,
      });
    }

    entry.resolve({
      ok: false,
      code: 'CANCELLED',
      error: `Tool "${entry.tool}" was cancelled (${cancelReason}).`,
    });

    return true;
  }

  private createRequestTimeout(
    requestId: string,
    tool: ToolName,
    timeoutMs: number,
  ): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      const entry = this.pending.get(requestId);
      if (!entry) {
        return;
      }
      this.pending.delete(requestId);

      if (this.activeClient?.isOpen) {
        this.sendWire(this.activeClient, {
          type: 'cancel_request',
          requestId,
          reason: `Timed out after ${timeoutMs}ms`,
        });
      }

      entry.resolve({
        ok: false,
        code: 'TIMEOUT',
        error: `Tool "${tool}" timed out after ${Math.round(timeoutMs / 1000)}s waiting for the Chrome extension.`,
      });
    }, timeoutMs);

    timer.unref?.();
    return timer;
  }

  private handleConnection(client: WsClient): void {
    const previous = this.activeClient;
    this.activeClient = client;
    this.lastSeenAt = Date.now();
    this.missedPongs = 0;

    if (previous && previous.id !== client.id) {
      this.log(`Superseding previous extension connection (${previous.id}) with ${client.id}`);
      previous.close(1000, 'Superseded by new extension connection');
    }

    this.log(`Extension WebSocket connected (${client.id})`);
  }

  private handleClose(client: WsClient, code: number, reason: string): void {
    // Reject any pending requests bound to this disconnected client.
    for (const [reqId, entry] of this.pending.entries()) {
      if (entry.clientId === client.id) {
        clearTimeout(entry.timer);
        this.pending.delete(reqId);
        entry.resolve({
          ok: false,
          code: 'EXTENSION_DISCONNECTED',
          error: `Chrome extension disconnected while executing "${entry.tool}" (code ${code}${reason ? `: ${reason}` : ''}).`,
        });
      }
    }

    if (this.activeClient?.id === client.id) {
      this.activeClient = null;
      this.tabs = [];
      this.log(
        `Extension WebSocket disconnected (${client.id}, code=${code}${reason ? `, reason=${reason}` : ''})`,
      );
    }
  }

  private handleMessage(client: WsClient, raw: string): void {
    const msg = parseWireMessage(raw);
    if (!msg) {
      this.log(`Ignoring invalid wire message from ${client.id}`);
      return;
    }

    if (this.activeClient?.id === client.id) {
      this.lastSeenAt = Date.now();
      this.missedPongs = 0;
    }

    switch (msg.type) {
      case 'hello': {
        const previous = this.activeClient;
        this.activeClient = client;
        this.tabs = msg.tabs;
        this.safetyMode = msg.safetyMode;
        this.paused = msg.paused;
        this.extensionVersion = msg.extensionVersion;
        this.lastSeenAt = Date.now();
        this.missedPongs = 0;

        if (previous && previous.id !== client.id) {
          previous.close(1000, 'Superseded by new extension connection');
        }

        this.sendWire(client, {
          type: 'welcome',
          version: PROTOCOL_VERSION,
          serverTime: Date.now(),
          bridgeId: this.bridgeId,
        });

        this.log(
          `Extension hello received (v${msg.extensionVersion ?? 'unknown'}, tabs=${msg.tabs.length}, safetyMode=${msg.safetyMode}, paused=${msg.paused})`,
        );
        break;
      }

      case 'tabs_updated': {
        if (this.activeClient?.id === client.id) {
          this.tabs = msg.tabs;
        }
        break;
      }

      case 'list_tabs_response': {
        if (this.activeClient?.id === client.id) {
          this.tabs = msg.tabs;
        }
        break;
      }

      case 'status_updated': {
        if (this.activeClient?.id === client.id) {
          this.safetyMode = msg.safetyMode;
          this.paused = msg.paused;
          this.pendingApprovals = msg.pendingApprovals;
        }
        break;
      }

      case 'tool_response': {
        const entry = this.pending.get(msg.requestId);
        if (!entry) {
          this.log(`Received tool_response for unknown or expired requestId=${msg.requestId}`);
          return;
        }

        clearTimeout(entry.timer);
        this.pending.delete(msg.requestId);

        if (msg.ok) {
          const text =
            typeof msg.text === 'string' && msg.text.length > 0
              ? msg.text
              : formatToolResult(entry.tool, msg.data, entry.format);
          const approxTokens =
            typeof msg.approxTokens === 'number'
              ? msg.approxTokens
              : estimateTokens(text);

          entry.resolve({
            ok: true,
            data: msg.data,
            text,
            approxTokens,
          });
        } else {
          entry.resolve({
            ok: false,
            error: msg.error,
            code: msg.code,
          });
        }
        break;
      }

      case 'approval_pending': {
        const entry = this.pending.get(msg.requestId);
        if (entry) {
          clearTimeout(entry.timer);
          entry.timer = this.createRequestTimeout(
            entry.requestId,
            entry.tool,
            this.approvalTimeoutMs,
          );
        }
        this.log(
          `Approval pending (${msg.approval.id}) for ${msg.approval.tool} -> ${msg.approval.target}; awaiting user approval in Chrome Side Panel`,
        );
        break;
      }

      case 'pong': {
        if (this.activeClient?.id === client.id) {
          this.lastSeenAt = Date.now();
          this.missedPongs = 0;
        }
        break;
      }

      default:
        break;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    if (this.heartbeatIntervalMs <= 0) {
      return;
    }

    this.heartbeatTimer = setInterval(() => {
      const client = this.activeClient;
      if (!client || !client.isOpen) {
        return;
      }

      this.missedPongs += 1;
      if (this.missedPongs > this.maxMissedPongs) {
        const idleSec = Math.round((Date.now() - this.lastSeenAt) / 1000);
        this.log(
          `Extension heartbeat timeout after ${this.missedPongs} missed pongs (${idleSec}s idle); closing socket`,
        );
        client.close(1001, 'Heartbeat timeout');
        client.terminate();
        return;
      }

      this.sendWire(client, {
        type: 'ping',
        id: randomUUID(),
        timestamp: Date.now(),
      });
    }, this.heartbeatIntervalMs);

    this.heartbeatTimer.unref?.();
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private sendWire(client: WsClient, message: BridgeToExtensionMessage): boolean {
    return client.sendText(JSON.stringify(message));
  }
}
