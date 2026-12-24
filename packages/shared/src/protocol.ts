import { isToolName, type ToolName } from './tools.js';
import type {
  AdapterId,
  AuditEntry,
  OutputFormat,
  PendingApproval,
  SafetyMode,
  TabInfo,
} from './types.js';

export const DEFAULT_BRIDGE_PORT = 18792;
export const DEFAULT_BRIDGE_HOST = '127.0.0.1';
export const PROTOCOL_VERSION = '1.0';

export type BridgeConnectionState = 'disconnected' | 'connecting' | 'connected';

export type BridgeToExtensionMessage =
  | {
      type: 'welcome';
      version: string;
      serverTime: number;
      bridgeId?: string;
    }
  | {
      type: 'ping';
      id?: string;
      timestamp: number;
    }
  | {
      type: 'tool_request';
      requestId: string;
      tool: ToolName;
      params: Record<string, unknown>;
      timeoutMs?: number;
    }
  | {
      type: 'list_tabs_request';
      requestId: string;
    }
  | {
      type: 'cancel_request';
      requestId: string;
      reason?: string;
    };

export type ExtensionToBridgeMessage =
  | {
      type: 'hello';
      version: string;
      extensionVersion?: string;
      extensionId?: string;
      tabs: TabInfo[];
      safetyMode: SafetyMode;
      paused: boolean;
    }
  | {
      type: 'pong';
      id?: string;
      timestamp: number;
    }
  | {
      type: 'tabs_updated';
      tabs: TabInfo[];
    }
  | {
      type: 'status_updated';
      safetyMode: SafetyMode;
      paused: boolean;
      pendingApprovals: number;
    }
  | {
      type: 'tool_response';
      requestId: string;
      ok: true;
      data: unknown;
      text?: string;
      approxTokens?: number;
      durationMs?: number;
    }
  | {
      type: 'tool_response';
      requestId: string;
      ok: false;
      error: string;
      code?: string;
      durationMs?: number;
    }
  | {
      type: 'list_tabs_response';
      requestId: string;
      tabs: TabInfo[];
    }
  | {
      type: 'approval_pending';
      requestId: string;
      approval: PendingApproval;
    };

export type WireMessage = BridgeToExtensionMessage | ExtensionToBridgeMessage;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafetyMode(value: unknown): value is SafetyMode {
  return (
    value === 'require_approval' ||
    value === 'draft_only' ||
    value === 'auto_send'
  );
}

export function parseWireMessage(raw: string): WireMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || typeof parsed['type'] !== 'string') {
    return null;
  }

  const type = parsed['type'];

  switch (type) {
    case 'welcome': {
      if (
        typeof parsed['version'] !== 'string' ||
        typeof parsed['serverTime'] !== 'number'
      ) {
        return null;
      }
      return parsed as Extract<BridgeToExtensionMessage, { type: 'welcome' }>;
    }
    case 'ping': {
      if (typeof parsed['timestamp'] !== 'number') {
        return null;
      }
      return parsed as Extract<BridgeToExtensionMessage, { type: 'ping' }>;
    }
    case 'tool_request': {
      if (
        typeof parsed['requestId'] !== 'string' ||
        typeof parsed['tool'] !== 'string' ||
        !isToolName(parsed['tool']) ||
        !isRecord(parsed['params'])
      ) {
        return null;
      }
      return parsed as Extract<BridgeToExtensionMessage, { type: 'tool_request' }>;
    }
    case 'list_tabs_request': {
      if (typeof parsed['requestId'] !== 'string') {
        return null;
      }
      return parsed as Extract<
        BridgeToExtensionMessage,
        { type: 'list_tabs_request' }
      >;
    }
    case 'cancel_request': {
      if (typeof parsed['requestId'] !== 'string') {
        return null;
      }
      return parsed as Extract<BridgeToExtensionMessage, { type: 'cancel_request' }>;
    }
    case 'hello': {
      if (
        typeof parsed['version'] !== 'string' ||
        !Array.isArray(parsed['tabs']) ||
        !isSafetyMode(parsed['safetyMode']) ||
        typeof parsed['paused'] !== 'boolean'
      ) {
        return null;
      }
      return parsed as Extract<ExtensionToBridgeMessage, { type: 'hello' }>;
    }
    case 'pong': {
      if (typeof parsed['timestamp'] !== 'number') {
        return null;
      }
      return parsed as Extract<ExtensionToBridgeMessage, { type: 'pong' }>;
    }
    case 'tabs_updated': {
      if (!Array.isArray(parsed['tabs'])) {
        return null;
      }
      return parsed as Extract<ExtensionToBridgeMessage, { type: 'tabs_updated' }>;
    }
    case 'status_updated': {
      if (
        !isSafetyMode(parsed['safetyMode']) ||
        typeof parsed['paused'] !== 'boolean' ||
        typeof parsed['pendingApprovals'] !== 'number'
      ) {
        return null;
      }
      return parsed as Extract<ExtensionToBridgeMessage, { type: 'status_updated' }>;
    }
    case 'tool_response': {
      if (
        typeof parsed['requestId'] !== 'string' ||
        typeof parsed['ok'] !== 'boolean'
      ) {
        return null;
      }
      if (!parsed['ok'] && typeof parsed['error'] !== 'string') {
        return null;
      }
      return parsed as Extract<ExtensionToBridgeMessage, { type: 'tool_response' }>;
    }
    case 'list_tabs_response': {
      if (
        typeof parsed['requestId'] !== 'string' ||
        !Array.isArray(parsed['tabs'])
      ) {
        return null;
      }
      return parsed as Extract<
        ExtensionToBridgeMessage,
        { type: 'list_tabs_response' }
      >;
    }
    case 'approval_pending': {
      if (
        typeof parsed['requestId'] !== 'string' ||
        !isRecord(parsed['approval']) ||
        typeof parsed['approval']['id'] !== 'string'
      ) {
        return null;
      }
      return parsed as Extract<
        ExtensionToBridgeMessage,
        { type: 'approval_pending' }
      >;
    }
    default:
      return null;
  }
}

export interface ExtensionUiState {
  bridgeState: BridgeConnectionState;
  bridgePort: number;
  bridgeToken?: string;
  bridgeError?: string;
  safetyMode: SafetyMode;
  globalPaused: boolean;
  tabs: TabInfo[];
  pendingApprovals: PendingApproval[];
  auditLog: AuditEntry[];
}

export type ContentScriptResponse =
  | {
      ok: true;
      data: unknown;
    }
  | {
      ok: false;
      error: string;
      code?: string;
    };

export interface FreeAiActionPayload {
  tool: ToolName;
  params: Record<string, unknown>;
  note?: string;
}

export type ExtensionInternalMessage =
  | {
      kind: 'content_ready';
      app: AdapterId;
      url: string;
      title: string;
      authenticated?: boolean;
      pageState?: string;
    }
  | {
      kind: 'content_state';
      app: AdapterId;
      url: string;
      authenticated: boolean;
      pageState: string;
    }
  | {
      kind: 'execute_adapter_action';
      tool: ToolName;
      params: Record<string, unknown>;
      safetyMode: SafetyMode;
    }
  | {
      kind: 'ping_content';
    }
  | {
      kind: 'get_state';
    }
  | {
      kind: 'set_safety_mode';
      safetyMode: SafetyMode;
    }
  | {
      kind: 'set_global_pause';
      paused: boolean;
    }
  | {
      kind: 'set_tab_pause';
      tabId: number;
      paused: boolean;
    }
  | {
      kind: 'set_bridge_port';
      port: number;
      token?: string;
    }
  | {
      kind: 'reconnect_bridge';
    }
  | {
      kind: 'resolve_approval';
      approvalId: string;
      approved: boolean;
      convertToDraft?: boolean;
    }
  | {
      kind: 'run_tool';
      tool: ToolName;
      params: Record<string, unknown>;
      format?: OutputFormat;
      skipApproval?: boolean;
    }
  | {
      kind: 'clear_audit_log';
    }
  | {
      kind: 'focus_tab';
      tabId: number;
    }
  | {
      kind: 'open_side_panel';
      tabId?: number;
    }
  | {
      kind: 'state_changed';
      state: ExtensionUiState;
    };
