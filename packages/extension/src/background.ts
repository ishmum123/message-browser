import {
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
  PROTOCOL_VERSION,
  estimateTokens,
  formatToolResult,
  getToolApp,
  parseWireMessage,
  validateToolParams,
  type AdapterId,
  type AuditEntry,
  type BridgeConnectionState,
  type ContentScriptResponse,
  type ExtensionInternalMessage,
  type ExtensionToBridgeMessage,
  type ExtensionUiState,
  type OutputFormat,
  type PendingApproval,
  type SafetyMode,
  type TabInfo,
  type ToolName,
  type WriteOutcome,
} from '@message-browser/shared';
import { evaluateSafetyGate, rewriteToolToDraft } from './safety.js';

const KEEPALIVE_ALARM_NAME = 'mb-ws-keepalive';
const KEEPALIVE_PERIOD_MINUTES = 0.5;
const WS_HEARTBEAT_INTERVAL_MS = 20_000;
const HEALTH_PROBE_TIMEOUT_MS = 1500;
const RECONNECT_BACKOFF_MS = [1000, 2000, 5000, 10_000, 30_000] as const;
const APPROVAL_TIMEOUT_MS = 150_000;
const MAX_AUDIT_ENTRIES = 100;
const CONTENT_INJECTION_RETRY_DELAY_MS = 150;

const SUPPORTED_URL_PATTERNS = [
  'https://web.whatsapp.com/*',
  'https://mail.google.com/*',
];

const STORAGE_KEY_CONFIG = 'mb_config';
const STORAGE_KEY_AUDIT = 'mb_audit_log';

interface PersistedConfig {
  bridgePort: number;
  bridgeToken?: string;
  safetyMode: SafetyMode;
  globalPaused: boolean;
  pausedTabIds: number[];
}

interface ContentStateSnapshot {
  app: AdapterId;
  authenticated?: boolean;
  pageState?: string;
  url?: string;
}

interface ApprovalResolution {
  approved: boolean;
  convertToDraft?: boolean;
  reason?: string;
}

interface PendingApprovalRecord {
  approval: PendingApproval;
  requestId?: string;
  resolve: (decision: ApprovalResolution) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface ToolExecutionOptions {
  requestId?: string;
  format?: OutputFormat;
  skipApproval?: boolean;
  timeoutMs?: number;
}

interface ToolExecutionResult {
  ok: boolean;
  data?: unknown;
  text?: string;
  approxTokens?: number;
  error?: string;
  code?: string;
  durationMs: number;
}

// Persistent state (backed by chrome.storage.local)
let bridgePort = DEFAULT_BRIDGE_PORT;
let bridgeToken: string | undefined;
let safetyMode: SafetyMode = 'require_approval';
let globalPaused = false;
const pausedTabIds = new Set<number>();

// Session/ephemeral state (auditLog synced to chrome.storage.session)
let auditLog: AuditEntry[] = [];
const tabContentState = new Map<number, ContentStateSnapshot>();
const knownSupportedTabIds = new Set<number>();
const tabLastActiveAt = new Map<number, number>();
const pendingApprovals = new Map<string, PendingApprovalRecord>();

// WebSocket state
let bridgeState: BridgeConnectionState = 'disconnected';
let bridgeError: string | undefined;
let activeSocket: WebSocket | null = null;
let probeInFlight = false;
let probeAbortController: AbortController | null = null;
let connectGeneration = 0;
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

// Single-flight initialization gate
let initPromise: Promise<void> | null = null;

function createId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

function isSafetyMode(value: unknown): value is SafetyMode {
  return (
    value === 'require_approval' ||
    value === 'draft_only' ||
    value === 'auto_send'
  );
}

function detectAppFromUrl(url?: string): AdapterId | null {
  if (!url) {
    return null;
  }
  if (url.startsWith('https://web.whatsapp.com/')) {
    return 'whatsapp';
  }
  if (url.startsWith('https://mail.google.com/')) {
    return 'gmail';
  }
  return null;
}

function isInternalMessage(value: unknown): value is ExtensionInternalMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    typeof (value as { kind?: unknown }).kind === 'string'
  );
}

async function loadPersistedState(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY_CONFIG);
    const cfg = stored[STORAGE_KEY_CONFIG] as Partial<PersistedConfig> | undefined;
    if (cfg && typeof cfg === 'object') {
      if (
        typeof cfg.bridgePort === 'number' &&
        Number.isInteger(cfg.bridgePort) &&
        cfg.bridgePort >= 1 &&
        cfg.bridgePort <= 65535
      ) {
        bridgePort = cfg.bridgePort;
      }
      if (typeof cfg.bridgeToken === 'string' && cfg.bridgeToken.trim()) {
        bridgeToken = cfg.bridgeToken.trim();
      } else {
        bridgeToken = undefined;
      }
      if (isSafetyMode(cfg.safetyMode)) {
        safetyMode = cfg.safetyMode;
      }
      if (typeof cfg.globalPaused === 'boolean') {
        globalPaused = cfg.globalPaused;
      }
      pausedTabIds.clear();
      if (Array.isArray(cfg.pausedTabIds)) {
        for (const id of cfg.pausedTabIds) {
          if (typeof id === 'number') {
            pausedTabIds.add(id);
          }
        }
      }
    }
  } catch {
    // Fall back to defaults if storage read fails.
  }

  try {
    const session = await chrome.storage.session.get(STORAGE_KEY_AUDIT);
    const savedAudit = session[STORAGE_KEY_AUDIT];
    if (Array.isArray(savedAudit)) {
      auditLog = (savedAudit as AuditEntry[]).slice(0, MAX_AUDIT_ENTRIES);
    }
  } catch {
    auditLog = [];
  }
}

async function persistConfig(): Promise<void> {
  const cfg: PersistedConfig = {
    bridgePort,
    safetyMode,
    globalPaused,
    pausedTabIds: Array.from(pausedTabIds),
    ...(bridgeToken !== undefined ? { bridgeToken } : {}),
  };
  try {
    await chrome.storage.local.set({ [STORAGE_KEY_CONFIG]: cfg });
  } catch {
    // Ignore transient storage write errors.
  }
}

async function persistAuditLog(): Promise<void> {
  try {
    await chrome.storage.session.set({ [STORAGE_KEY_AUDIT]: auditLog });
  } catch {
    // Ignore transient session storage errors.
  }
}

async function ensureKeepaliveAlarm(): Promise<void> {
  try {
    await chrome.alarms.create(KEEPALIVE_ALARM_NAME, {
      periodInMinutes: KEEPALIVE_PERIOD_MINUTES,
    });
  } catch {
    // Ignore alarm registration failures in unsupported environments.
  }
}

function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await loadPersistedState();
      await ensureKeepaliveAlarm();
      await updateBadge();
      void connectBridge();
    })();
  }
  return initPromise;
}

async function updateBadge(): Promise<void> {
  try {
    if (pendingApprovals.size > 0) {
      const text =
        pendingApprovals.size > 1 ? String(pendingApprovals.size) : '!';
      await chrome.action.setBadgeText({ text });
      await chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' });
      await chrome.action.setTitle({
        title: `Message Browser — ${pendingApprovals.size} approval(s) pending`,
      });
      return;
    }

    if (globalPaused) {
      await chrome.action.setBadgeText({ text: 'OFF' });
      await chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
      await chrome.action.setTitle({ title: 'Message Browser — Paused' });
      return;
    }

    if (bridgeState === 'connected') {
      await chrome.action.setBadgeText({ text: 'ON' });
      await chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
      await chrome.action.setTitle({
        title: `Message Browser — Connected (port ${bridgePort})`,
      });
      return;
    }

    if (bridgeState === 'connecting') {
      await chrome.action.setBadgeText({ text: '...' });
      await chrome.action.setBadgeBackgroundColor({ color: '#3b82f6' });
      await chrome.action.setTitle({
        title: `Message Browser — Connecting (port ${bridgePort})`,
      });
      return;
    }

    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
    await chrome.action.setTitle({
      title: 'Message Browser — Bridge disconnected',
    });
  } catch {
    // Ignore action badge errors.
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isMissingReceiverError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return (
    message.includes('Receiving end does not exist') ||
    message.includes('Could not establish connection')
  );
}

async function ensureContentScriptInjected(
  tabId: number,
  app: AdapterId,
): Promise<boolean> {
  if (!chrome.scripting?.executeScript) {
    return false;
  }
  const file =
    app === 'whatsapp' ? 'content-whatsapp.js' : 'content-gmail.js';
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [file],
    });
    return true;
  } catch {
    return false;
  }
}

async function injectIntoExistingSupportedTabs(): Promise<void> {
  let rawTabs: chrome.tabs.Tab[] = [];
  try {
    rawTabs = await chrome.tabs.query({ url: SUPPORTED_URL_PATTERNS });
  } catch {
    return;
  }

  for (const tab of rawTabs) {
    if (typeof tab.id !== 'number') {
      continue;
    }
    const app = detectAppFromUrl(tab.url ?? tab.pendingUrl);
    if (!app) {
      continue;
    }
    knownSupportedTabIds.add(tab.id);
    await ensureContentScriptInjected(tab.id, app);
  }
}

function extractSnapshotFromPingResponse(
  resp: ContentScriptResponse | undefined,
  expectedApp: AdapterId,
): ContentStateSnapshot | null {
  if (resp && resp.ok && typeof resp.data === 'object' && resp.data !== null) {
    const data = resp.data as Record<string, unknown>;
    return {
      app: expectedApp,
      authenticated:
        typeof data['authenticated'] === 'boolean'
          ? data['authenticated']
          : undefined,
      pageState:
        typeof data['pageState'] === 'string' ? data['pageState'] : undefined,
      url: typeof data['url'] === 'string' ? data['url'] : undefined,
    };
  }
  return null;
}

async function probeTabContentState(
  tabId: number,
  expectedApp: AdapterId,
): Promise<ContentStateSnapshot | null> {
  const pingMsg: ExtensionInternalMessage = { kind: 'ping_content' };
  let resp: ContentScriptResponse | undefined;

  try {
    resp = await chrome.tabs.sendMessage<ContentScriptResponse>(tabId, pingMsg);
  } catch (err) {
    if (isMissingReceiverError(err)) {
      const injected = await ensureContentScriptInjected(tabId, expectedApp);
      if (injected) {
        await delay(CONTENT_INJECTION_RETRY_DELAY_MS);
        try {
          resp = await chrome.tabs.sendMessage<ContentScriptResponse>(
            tabId,
            pingMsg,
          );
        } catch {
          return null;
        }
      } else {
        return null;
      }
    } else {
      return null;
    }
  }

  const snapshot = extractSnapshotFromPingResponse(resp, expectedApp);
  if (snapshot) {
    tabContentState.set(tabId, snapshot);
  }
  return snapshot;
}

async function scanSupportedTabs(probeMissing = false): Promise<TabInfo[]> {
  let rawTabs: chrome.tabs.Tab[] = [];
  try {
    rawTabs = await chrome.tabs.query({ url: SUPPORTED_URL_PATTERNS });
  } catch {
    return [];
  }

  const results: TabInfo[] = [];
  const nextKnownIds = new Set<number>();

  for (const tab of rawTabs) {
    if (typeof tab.id !== 'number') {
      continue;
    }
    const url = tab.url ?? tab.pendingUrl ?? '';
    const app = detectAppFromUrl(url);
    if (!app) {
      continue;
    }

    nextKnownIds.add(tab.id);

    let snapshot = tabContentState.get(tab.id);
    if (!snapshot && probeMissing && tab.status === 'complete') {
      snapshot = (await probeTabContentState(tab.id, app)) ?? undefined;
    }

    if (tab.active && !tabLastActiveAt.has(tab.id)) {
      tabLastActiveAt.set(tab.id, tab.lastAccessed ?? Date.now());
    }

    results.push({
      tabId: tab.id,
      app,
      url,
      title: tab.title ?? (app === 'whatsapp' ? 'WhatsApp' : 'Gmail'),
      active: Boolean(tab.active),
      paused: pausedTabIds.has(tab.id),
      ...(snapshot?.authenticated !== undefined
        ? { authenticated: snapshot.authenticated }
        : {}),
      ...(snapshot?.pageState !== undefined
        ? { pageState: snapshot.pageState }
        : {}),
    });
  }

  knownSupportedTabIds.clear();
  for (const id of nextKnownIds) {
    knownSupportedTabIds.add(id);
  }

  return results;
}

async function buildUiState(probeMissing = false): Promise<ExtensionUiState> {
  const tabs = await scanSupportedTabs(probeMissing);
  return {
    bridgeState,
    bridgePort,
    ...(bridgeToken !== undefined ? { bridgeToken } : {}),
    ...(bridgeError !== undefined ? { bridgeError } : {}),
    safetyMode,
    globalPaused,
    tabs,
    pendingApprovals: Array.from(pendingApprovals.values()).map(
      (record) => record.approval,
    ),
    auditLog: [...auditLog],
  };
}

async function broadcastUiState(): Promise<void> {
  const state = await buildUiState(false);
  const message: ExtensionInternalMessage = {
    kind: 'state_changed',
    state,
  };
  try {
    await chrome.runtime.sendMessage(message);
  } catch {
    // Expected when no popup or side panel view is currently open.
  }
}

function sendBridgeMessage(message: ExtensionToBridgeMessage): boolean {
  if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) {
    return false;
  }
  try {
    activeSocket.send(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

function pushStatusToBridge(): void {
  sendBridgeMessage({
    type: 'status_updated',
    safetyMode,
    paused: globalPaused,
    pendingApprovals: pendingApprovals.size,
  });
}

async function pushTabsToBridge(): Promise<void> {
  if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) {
    return;
  }
  const tabs = await scanSupportedTabs(false);
  sendBridgeMessage({
    type: 'tabs_updated',
    tabs,
  });
}

function stopHeartbeat(): void {
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeat(): void {
  stopHeartbeat();
  heartbeatTimer = setInterval(() => {
    if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
      sendBridgeMessage({
        type: 'pong',
        id: 'keepalive',
        timestamp: Date.now(),
      });
    } else {
      stopHeartbeat();
    }
  }, WS_HEARTBEAT_INTERVAL_MS);
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleReconnect(): void {
  clearReconnectTimer();
  const idx = Math.min(reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1);
  const delayMs = RECONNECT_BACKOFF_MS[idx] ?? 30_000;
  reconnectAttempt += 1;

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void connectBridge();
  }, delayMs);
}

function disconnectBridge(suppressReconnect = false): void {
  connectGeneration += 1;
  clearReconnectTimer();
  stopHeartbeat();
  if (probeAbortController) {
    try {
      probeAbortController.abort();
    } catch {
      // Ignore abort errors.
    }
    probeAbortController = null;
  }
  probeInFlight = false;
  const sock = activeSocket;
  activeSocket = null;
  if (sock) {
    try {
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      sock.close();
    } catch {
      // Ignore close errors.
    }
  }
  bridgeState = 'disconnected';
  if (!suppressReconnect) {
    scheduleReconnect();
  }
}

function buildBridgeUrl(): string {
  const base = `ws://${DEFAULT_BRIDGE_HOST}:${bridgePort}`;
  if (bridgeToken && bridgeToken.trim().length > 0) {
    return `${base}?token=${encodeURIComponent(bridgeToken.trim())}`;
  }
  return base;
}

async function probeBridgeHealth(
  port: number,
  cancelController: AbortController,
): Promise<boolean> {
  const healthUrl = `http://${DEFAULT_BRIDGE_HOST}:${port}/health`;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let signal: AbortSignal;

  if (
    typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function' &&
    typeof AbortSignal.any === 'function'
  ) {
    signal = AbortSignal.any([
      cancelController.signal,
      AbortSignal.timeout(HEALTH_PROBE_TIMEOUT_MS),
    ]);
  } else if (
    typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function'
  ) {
    signal = AbortSignal.timeout(HEALTH_PROBE_TIMEOUT_MS);
  } else {
    fallbackTimer = setTimeout(() => {
      cancelController.abort();
    }, HEALTH_PROBE_TIMEOUT_MS);
    signal = cancelController.signal;
  }

  try {
    const res = await fetch(healthUrl, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
    }
  }
}

async function connectBridge(): Promise<void> {
  if (
    probeInFlight ||
    (activeSocket &&
      (activeSocket.readyState === WebSocket.OPEN ||
        activeSocket.readyState === WebSocket.CONNECTING))
  ) {
    return;
  }

  clearReconnectTimer();
  const generation = connectGeneration;
  const targetPort = bridgePort;
  const cancelController = new AbortController();
  probeInFlight = true;
  probeAbortController = cancelController;

  if (reconnectAttempt === 0) {
    bridgeState = 'connecting';
    void updateBadge();
    void broadcastUiState();
  }

  let healthy = false;
  try {
    healthy = await probeBridgeHealth(targetPort, cancelController);
  } finally {
    if (probeAbortController === cancelController) {
      probeAbortController = null;
      probeInFlight = false;
    }
  }

  if (
    generation !== connectGeneration ||
    (activeSocket &&
      (activeSocket.readyState === WebSocket.OPEN ||
        activeSocket.readyState === WebSocket.CONNECTING))
  ) {
    return;
  }

  if (!healthy) {
    bridgeState = 'disconnected';
    bridgeError = undefined;
    void updateBadge();
    void broadcastUiState();
    scheduleReconnect();
    return;
  }

  bridgeState = 'connecting';
  void updateBadge();
  void broadcastUiState();

  let ws: WebSocket;
  try {
    ws = new WebSocket(buildBridgeUrl());
  } catch (err) {
    bridgeState = 'disconnected';
    bridgeError =
      err instanceof Error ? err.message : 'Failed to create WebSocket';
    void updateBadge();
    void broadcastUiState();
    scheduleReconnect();
    return;
  }

  activeSocket = ws;

  ws.onopen = () => {
    if (ws !== activeSocket) {
      return;
    }
    reconnectAttempt = 0;
    bridgeState = 'connected';
    bridgeError = undefined;
    startHeartbeat();

    void (async () => {
      const tabs = await scanSupportedTabs(true);
      const manifest = chrome.runtime.getManifest();
      sendBridgeMessage({
        type: 'hello',
        version: PROTOCOL_VERSION,
        extensionVersion: manifest.version,
        extensionId: chrome.runtime.id,
        tabs,
        safetyMode,
        paused: globalPaused,
      });
      await updateBadge();
      await broadcastUiState();
    })();
  };

  ws.onmessage = (event: MessageEvent) => {
    if (ws !== activeSocket || typeof event.data !== 'string') {
      return;
    }
    void handleBridgeMessage(event.data);
  };

  ws.onerror = () => {
    if (ws !== activeSocket) {
      return;
    }
    bridgeError = `Unable to reach local bridge on port ${bridgePort}`;
  };

  ws.onclose = () => {
    if (ws !== activeSocket) {
      return;
    }
    activeSocket = null;
    stopHeartbeat();
    bridgeState = 'disconnected';
    void updateBadge();
    void broadcastUiState();
    scheduleReconnect();
  };
}

async function handleBridgeMessage(raw: string): Promise<void> {
  const msg = parseWireMessage(raw);
  if (!msg) {
    return;
  }

  switch (msg.type) {
    case 'welcome': {
      bridgeError = undefined;
      return;
    }

    case 'ping': {
      sendBridgeMessage({
        type: 'pong',
        ...(msg.id !== undefined ? { id: msg.id } : {}),
        timestamp: Date.now(),
      });
      return;
    }

    case 'list_tabs_request': {
      const tabs = await scanSupportedTabs(true);
      sendBridgeMessage({
        type: 'list_tabs_response',
        requestId: msg.requestId,
        tabs,
      });
      return;
    }

    case 'cancel_request': {
      for (const [approvalId, record] of pendingApprovals.entries()) {
        if (record.requestId === msg.requestId) {
          resolvePendingApproval(approvalId, {
            approved: false,
            reason: msg.reason ?? 'Request cancelled by bridge',
          });
        }
      }
      return;
    }

    case 'tool_request': {
      const result = await handleToolExecution(msg.tool, msg.params, {
        requestId: msg.requestId,
        timeoutMs: msg.timeoutMs,
      });

      if (result.ok) {
        sendBridgeMessage({
          type: 'tool_response',
          requestId: msg.requestId,
          ok: true,
          data: result.data,
          ...(result.text !== undefined ? { text: result.text } : {}),
          ...(result.approxTokens !== undefined
            ? { approxTokens: result.approxTokens }
            : {}),
          durationMs: result.durationMs,
        });
      } else {
        sendBridgeMessage({
          type: 'tool_response',
          requestId: msg.requestId,
          ok: false,
          error: result.error ?? 'Tool execution failed',
          ...(result.code !== undefined ? { code: result.code } : {}),
          durationMs: result.durationMs,
        });
      }
      return;
    }

    default:
      return;
  }
}

async function appendAuditEntry(entry: Omit<AuditEntry, 'id' | 'timestamp'>): Promise<void> {
  const fullEntry: AuditEntry = {
    id: createId('aud'),
    timestamp: Date.now(),
    ...entry,
  };
  auditLog = [fullEntry, ...auditLog].slice(0, MAX_AUDIT_ENTRIES);
  await persistAuditLog();
}

function summarizeAuditText(
  tool: ToolName,
  ok: boolean,
  detail: string,
): string {
  const cleaned = detail.replace(/\s+/g, ' ').trim();
  const clipped =
    cleaned.length > 140 ? `${cleaned.slice(0, 139).trimEnd()}…` : cleaned;
  return ok ? clipped || `${tool} succeeded` : `Error: ${clipped || 'failed'}`;
}

function resolvePendingApproval(
  approvalId: string,
  resolution: ApprovalResolution,
): boolean {
  const record = pendingApprovals.get(approvalId);
  if (!record) {
    return false;
  }
  clearTimeout(record.timer);
  pendingApprovals.delete(approvalId);
  record.resolve(resolution);
  void updateBadge();
  pushStatusToBridge();
  void broadcastUiState();
  return true;
}

function waitForUserApproval(
  approval: PendingApproval,
  requestId?: string,
  timeoutMs?: number,
): Promise<ApprovalResolution> {
  const effectiveTimeout =
    typeof timeoutMs === 'number' && timeoutMs > 0
      ? Math.min(timeoutMs, APPROVAL_TIMEOUT_MS)
      : APPROVAL_TIMEOUT_MS;

  return new Promise<ApprovalResolution>((resolve) => {
    const timer = setTimeout(() => {
      pendingApprovals.delete(approval.id);
      void updateBadge();
      pushStatusToBridge();
      void broadcastUiState();
      resolve({
        approved: false,
        reason: `Approval timed out after ${Math.round(effectiveTimeout / 1000)}s`,
      });
    }, effectiveTimeout);

    pendingApprovals.set(approval.id, {
      approval,
      ...(requestId !== undefined ? { requestId } : {}),
      resolve,
      timer,
    });

    void updateBadge();
    if (requestId) {
      sendBridgeMessage({
        type: 'approval_pending',
        requestId,
        approval,
      });
    }
    pushStatusToBridge();
    void broadcastUiState();
  });
}

function selectTargetTab(
  tool: ToolName,
  params: Record<string, unknown>,
  tabs: readonly TabInfo[],
): { tab: TabInfo } | { error: string; code: string } {
  let requiredApp: AdapterId | null = getToolApp(tool);
  if (!requiredApp && tool === 'diagnose_dom') {
    if (params['app'] === 'whatsapp' || params['app'] === 'gmail') {
      requiredApp = params['app'];
    }
  }

  const explicitTabId = params['tabId'];
  if (typeof explicitTabId === 'number') {
    const found = tabs.find((t) => t.tabId === explicitTabId);
    if (!found) {
      return {
        error: `Tab ${explicitTabId} is not an open WhatsApp Web or Gmail tab.`,
        code: 'TAB_NOT_FOUND',
      };
    }
    if (requiredApp && found.app !== requiredApp) {
      return {
        error: `Tab ${explicitTabId} is a ${found.app} tab, but ${tool} requires a ${requiredApp} tab.`,
        code: 'TAB_APP_MISMATCH',
      };
    }
    if (found.paused) {
      return {
        error: `Tab ${explicitTabId} (${found.app}) is paused. Unpause it in the extension to continue.`,
        code: 'TAB_PAUSED',
      };
    }
    return { tab: found };
  }

  const matching = requiredApp
    ? tabs.filter((t) => t.app === requiredApp)
    : [...tabs];

  if (matching.length === 0) {
    if (requiredApp === 'whatsapp') {
      return {
        error:
          'No open WhatsApp Web tab found. Open https://web.whatsapp.com in Chrome.',
        code: 'NO_TAB',
      };
    }
    if (requiredApp === 'gmail') {
      return {
        error: 'No open Gmail tab found. Open https://mail.google.com in Chrome.',
        code: 'NO_TAB',
      };
    }
    return {
      error:
        'No open WhatsApp Web or Gmail tab found. Open https://web.whatsapp.com or https://mail.google.com in Chrome.',
      code: 'NO_TAB',
    };
  }

  const available = matching.filter((t) => !t.paused);
  if (available.length === 0) {
    return {
      error: `All open ${requiredApp ?? 'supported'} tabs are paused. Unpause a tab in the extension to continue.`,
      code: 'TAB_PAUSED',
    };
  }

  const activeMatch = available.find((t) => t.active);
  if (activeMatch) {
    return { tab: activeMatch };
  }

  const sortedByRecency = [...available].sort(
    (a, b) =>
      (tabLastActiveAt.get(b.tabId) ?? 0) - (tabLastActiveAt.get(a.tabId) ?? 0),
  );
  const chosen = sortedByRecency[0];
  if (!chosen) {
    return {
      error: 'No available target tab found.',
      code: 'NO_TAB',
    };
  }
  return { tab: chosen };
}

export async function handleToolExecution(
  tool: ToolName,
  params: Record<string, unknown>,
  options: ToolExecutionOptions = {},
): Promise<ToolExecutionResult> {
  await ensureInitialized();

  const startTime = Date.now();
  const safeParams: Record<string, unknown> =
    typeof params === 'object' && params !== null && !Array.isArray(params)
      ? params
      : {};
  const format: OutputFormat =
    options.format ?? (safeParams['format'] === 'json' ? 'json' : 'compact');

  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    const durationMs = Date.now() - startTime;
    const error = 'Tool params must be a plain object.';
    await appendAuditEntry({
      tool,
      app: getToolApp(tool) ?? undefined,
      ok: false,
      durationMs,
      summary: summarizeAuditText(tool, false, error),
    });
    void broadcastUiState();
    return { ok: false, error, code: 'INVALID_PARAMS', durationMs };
  }

  const validation = validateToolParams(tool, safeParams);
  if (!validation.ok) {
    const durationMs = Date.now() - startTime;
    await appendAuditEntry({
      tool,
      app: getToolApp(tool) ?? undefined,
      ok: false,
      durationMs,
      summary: summarizeAuditText(tool, false, validation.error),
    });
    void broadcastUiState();
    return {
      ok: false,
      error: validation.error,
      code: 'INVALID_PARAMS',
      durationMs,
    };
  }

  // list_tabs runs directly in the background service worker.
  if (tool === 'list_tabs') {
    const tabs = await scanSupportedTabs(true);
    const text = formatToolResult('list_tabs', tabs, format);
    const approxTokens = estimateTokens(text);
    const durationMs = Date.now() - startTime;

    await appendAuditEntry({
      tool,
      ok: true,
      durationMs,
      approxTokens,
      summary: summarizeAuditText(tool, true, `Found ${tabs.length} tab(s)`),
    });
    void broadcastUiState();

    return {
      ok: true,
      data: tabs,
      text,
      approxTokens,
      durationMs,
    };
  }

  if (globalPaused) {
    const durationMs = Date.now() - startTime;
    const error =
      'Message Browser is globally paused. Resume it in the extension popup or side panel to allow tool execution.';
    await appendAuditEntry({
      tool,
      app: getToolApp(tool) ?? undefined,
      ok: false,
      durationMs,
      summary: summarizeAuditText(tool, false, error),
    });
    void broadcastUiState();
    return { ok: false, error, code: 'PAUSED', durationMs };
  }

  const openTabs = await scanSupportedTabs(false);
  const targetSelection = selectTargetTab(tool, params, openTabs);
  if ('error' in targetSelection) {
    const durationMs = Date.now() - startTime;
    await appendAuditEntry({
      tool,
      app: getToolApp(tool) ?? undefined,
      ok: false,
      durationMs,
      summary: summarizeAuditText(tool, false, targetSelection.error),
    });
    void broadcastUiState();
    return {
      ok: false,
      error: targetSelection.error,
      code: targetSelection.code,
      durationMs,
    };
  }

  const targetTab = targetSelection.tab;
  const gate = evaluateSafetyGate(tool, params, safetyMode, options.skipApproval);

  let effectiveTool: ToolName = tool;
  let effectiveParams: Record<string, unknown> = params;
  let effectiveSafetyMode: SafetyMode = safetyMode;

  if (gate.action === 'convert_to_draft') {
    effectiveTool = gate.rewrittenTool;
    effectiveParams = gate.rewrittenParams;
    effectiveSafetyMode = 'draft_only';
  } else if (gate.action === 'require_approval') {
    const approval: PendingApproval = {
      id: createId('apr'),
      tool,
      app: targetTab.app,
      tabId: targetTab.tabId,
      target: gate.target,
      ...(gate.subject !== undefined ? { subject: gate.subject } : {}),
      preview: gate.preview,
      params: { ...params },
      createdAt: Date.now(),
    };

    const decision = await waitForUserApproval(
      approval,
      options.requestId,
      options.timeoutMs,
    );

    if (!decision.approved && !decision.convertToDraft) {
      const outcome: WriteOutcome = {
        status: 'rejected',
        app: targetTab.app,
        action: tool,
        target: gate.target,
        preview: gate.preview,
        approvalId: approval.id,
        details: decision.reason ?? 'Rejected by user',
      };
      const text = formatToolResult(tool, outcome, format);
      const approxTokens = estimateTokens(text);
      const durationMs = Date.now() - startTime;

      await appendAuditEntry({
        tool,
        app: targetTab.app,
        tabId: targetTab.tabId,
        ok: true,
        durationMs,
        approxTokens,
        summary: summarizeAuditText(
          tool,
          true,
          `Rejected (${gate.target}): ${outcome.details ?? ''}`,
        ),
      });
      void broadcastUiState();

      return {
        ok: true,
        data: outcome,
        text,
        approxTokens,
        durationMs,
      };
    }

    if (globalPaused || pausedTabIds.has(targetTab.tabId)) {
      const outcome: WriteOutcome = {
        status: 'rejected',
        app: targetTab.app,
        action: tool,
        target: gate.target,
        preview: gate.preview,
        approvalId: approval.id,
        details: 'Paused while awaiting approval',
      };
      const text = formatToolResult(tool, outcome, format);
      const approxTokens = estimateTokens(text);
      const durationMs = Date.now() - startTime;

      await appendAuditEntry({
        tool,
        app: targetTab.app,
        tabId: targetTab.tabId,
        ok: true,
        durationMs,
        approxTokens,
        summary: summarizeAuditText(
          tool,
          true,
          `Rejected (${gate.target}): Paused while awaiting approval`,
        ),
      });
      void broadcastUiState();

      return {
        ok: true,
        data: outcome,
        text,
        approxTokens,
        durationMs,
      };
    }

    if (decision.convertToDraft) {
      const rewritten = rewriteToolToDraft(tool, params);
      effectiveTool = rewritten.tool;
      effectiveParams = rewritten.params;
      effectiveSafetyMode = 'draft_only';
    } else {
      // User explicitly approved this send action.
      effectiveSafetyMode = 'auto_send';
    }
  }

  const actionMessage: ExtensionInternalMessage = {
    kind: 'execute_adapter_action',
    tool: effectiveTool,
    params: effectiveParams,
    safetyMode: effectiveSafetyMode,
  };

  let contentResponse: ContentScriptResponse | undefined;
  try {
    contentResponse = await chrome.tabs.sendMessage<ContentScriptResponse>(
      targetTab.tabId,
      actionMessage,
    );
  } catch (err) {
    let finalErr: unknown = err;
    let recovered = false;

    if (isMissingReceiverError(err)) {
      const injected = await ensureContentScriptInjected(
        targetTab.tabId,
        targetTab.app,
      );
      if (injected) {
        await delay(CONTENT_INJECTION_RETRY_DELAY_MS);
        try {
          contentResponse = await chrome.tabs.sendMessage<ContentScriptResponse>(
            targetTab.tabId,
            actionMessage,
          );
          recovered = true;
        } catch (retryErr) {
          finalErr = retryErr;
        }
      }
    }

    if (!recovered) {
      const durationMs = Date.now() - startTime;
      const rawError =
        finalErr instanceof Error ? finalErr.message : String(finalErr);
      const error = isMissingReceiverError(finalErr)
        ? `Content script is not active on tab ${targetTab.tabId} (${targetTab.app}). Reload the tab and try again.`
        : `Failed to communicate with ${targetTab.app} tab ${targetTab.tabId}: ${rawError}`;

      await appendAuditEntry({
        tool: effectiveTool,
        app: targetTab.app,
        tabId: targetTab.tabId,
        ok: false,
        durationMs,
        summary: summarizeAuditText(effectiveTool, false, error),
      });
      void broadcastUiState();
      return { ok: false, error, code: 'CONTENT_UNAVAILABLE', durationMs };
    }
  }

  const durationMs = Date.now() - startTime;

  if (!contentResponse || !contentResponse.ok) {
    const error =
      contentResponse && !contentResponse.ok
        ? contentResponse.error
        : `No response from ${targetTab.app} content script.`;
    const code =
      contentResponse && !contentResponse.ok ? contentResponse.code : undefined;

    await appendAuditEntry({
      tool: effectiveTool,
      app: targetTab.app,
      tabId: targetTab.tabId,
      ok: false,
      durationMs,
      summary: summarizeAuditText(effectiveTool, false, error),
    });
    void broadcastUiState();
    return {
      ok: false,
      error,
      ...(code !== undefined ? { code } : {}),
      durationMs,
    };
  }

  const text = formatToolResult(effectiveTool, contentResponse.data, format);
  const approxTokens = estimateTokens(text);

  const firstLine = text.split('\n')[0] ?? `${effectiveTool} completed`;
  await appendAuditEntry({
    tool: effectiveTool,
    app: targetTab.app,
    tabId: targetTab.tabId,
    ok: true,
    durationMs,
    approxTokens,
    summary: summarizeAuditText(effectiveTool, true, firstLine),
  });
  void broadcastUiState();

  return {
    ok: true,
    data: contentResponse.data,
    text,
    approxTokens,
    durationMs,
  };
}

async function handleInternalMessage(
  msg: ExtensionInternalMessage,
  sender: chrome.runtime.MessageSender,
): Promise<unknown> {
  await ensureInitialized();

  switch (msg.kind) {
    case 'content_ready': {
      const tabId = sender.tab?.id;
      if (typeof tabId === 'number') {
        knownSupportedTabIds.add(tabId);
        tabContentState.set(tabId, {
          app: msg.app,
          authenticated: msg.authenticated,
          pageState: msg.pageState,
          url: msg.url,
        });
        if (!tabLastActiveAt.has(tabId)) {
          tabLastActiveAt.set(tabId, Date.now());
        }
      }
      await pushTabsToBridge();
      void broadcastUiState();
      return { ok: true };
    }

    case 'content_state': {
      const tabId = sender.tab?.id;
      if (typeof tabId === 'number') {
        knownSupportedTabIds.add(tabId);
        tabContentState.set(tabId, {
          app: msg.app,
          authenticated: msg.authenticated,
          pageState: msg.pageState,
          url: msg.url,
        });
      }
      await pushTabsToBridge();
      void broadcastUiState();
      return { ok: true };
    }

    case 'get_state': {
      const state = await buildUiState(true);
      return { ok: true, state };
    }

    case 'set_safety_mode': {
      safetyMode = msg.safetyMode;
      await persistConfig();
      pushStatusToBridge();
      const state = await buildUiState(false);
      void broadcastUiState();
      return { ok: true, state };
    }

    case 'set_global_pause': {
      globalPaused = msg.paused;
      await persistConfig();
      await updateBadge();
      pushStatusToBridge();
      const state = await buildUiState(false);
      void broadcastUiState();
      return { ok: true, state };
    }

    case 'set_tab_pause': {
      if (msg.paused) {
        pausedTabIds.add(msg.tabId);
      } else {
        pausedTabIds.delete(msg.tabId);
      }
      await persistConfig();
      await pushTabsToBridge();
      const state = await buildUiState(false);
      void broadcastUiState();
      return { ok: true, state };
    }

    case 'set_bridge_port': {
      if (
        !Number.isInteger(msg.port) ||
        msg.port < 1 ||
        msg.port > 65535
      ) {
        return {
          ok: false,
          error: 'Bridge port must be an integer between 1 and 65535.',
        };
      }
      bridgePort = msg.port;
      if (msg.token !== undefined) {
        const trimmed = msg.token.trim();
        bridgeToken = trimmed.length > 0 ? trimmed : undefined;
      }
      await persistConfig();
      reconnectAttempt = 0;
      bridgeError = undefined;
      disconnectBridge(true);
      void connectBridge();
      const state = await buildUiState(false);
      void broadcastUiState();
      return { ok: true, state };
    }

    case 'reconnect_bridge': {
      reconnectAttempt = 0;
      bridgeError = undefined;
      disconnectBridge(true);
      void connectBridge();
      const state = await buildUiState(false);
      return { ok: true, state };
    }

    case 'resolve_approval': {
      const resolved = resolvePendingApproval(msg.approvalId, {
        approved: msg.approved,
        convertToDraft: msg.convertToDraft,
        reason: msg.approved
          ? undefined
          : msg.convertToDraft
            ? 'Converted to draft by user'
            : 'Rejected by user',
      });
      if (!resolved) {
        return {
          ok: false,
          error: 'Approval request not found or already resolved.',
        };
      }
      return { ok: true };
    }

    case 'run_tool': {
      return handleToolExecution(msg.tool, msg.params, {
        format: msg.format,
        skipApproval: false,
      });
    }

    case 'clear_audit_log': {
      auditLog = [];
      await persistAuditLog();
      const state = await buildUiState(false);
      void broadcastUiState();
      return { ok: true, state };
    }

    case 'focus_tab': {
      try {
        const updated = await chrome.tabs.update(msg.tabId, { active: true });
        if (updated && typeof updated.windowId === 'number' && chrome.windows?.update) {
          await chrome.windows.update(updated.windowId, { focused: true });
        }
        tabLastActiveAt.set(msg.tabId, Date.now());
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to focus tab.',
        };
      }
    }

    case 'open_side_panel': {
      try {
        let targetTabId = msg.tabId ?? sender.tab?.id;
        let targetWindowId = sender.tab?.windowId;
        if (targetTabId === undefined) {
          const activeTabs = await chrome.tabs.query({
            active: true,
            lastFocusedWindow: true,
          });
          targetTabId = activeTabs[0]?.id;
          targetWindowId = activeTabs[0]?.windowId;
        }
        if (targetTabId !== undefined) {
          await chrome.sidePanel.open({ tabId: targetTabId });
        } else if (targetWindowId !== undefined) {
          await chrome.sidePanel.open({ windowId: targetWindowId });
        } else {
          return { ok: false, error: 'No active browser window found.' };
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Unable to open side panel.',
        };
      }
    }

    case 'state_changed':
    case 'ping_content':
    case 'execute_adapter_action':
      return undefined;
  }
}

chrome.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    sendResponse({ ok: false, error: 'Unauthorized sender' });
    return false;
  }
  if (!isInternalMessage(rawMessage)) {
    return false;
  }
  if (
    sender.tab !== undefined &&
    rawMessage.kind !== 'content_ready' &&
    rawMessage.kind !== 'content_state'
  ) {
    sendResponse({ ok: false, error: 'Unauthorized sender' });
    return false;
  }
  if (
    rawMessage.kind === 'state_changed' ||
    rawMessage.kind === 'ping_content' ||
    rawMessage.kind === 'execute_adapter_action'
  ) {
    return false;
  }

  void handleInternalMessage(rawMessage, sender)
    .then((response) => {
      sendResponse(response);
    })
    .catch((err) => {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    });

  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== KEEPALIVE_ALARM_NAME) {
    return;
  }

  void (async () => {
    await ensureInitialized();
    if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
      sendBridgeMessage({
        type: 'pong',
        id: 'keepalive',
        timestamp: Date.now(),
      });
    } else if (
      !probeInFlight &&
      (!activeSocket || activeSocket.readyState === WebSocket.CLOSED)
    ) {
      void connectBridge();
    }
  })();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    await ensureInitialized();
    const hadState = tabContentState.delete(tabId);
    const wasKnown = knownSupportedTabIds.delete(tabId);
    tabLastActiveAt.delete(tabId);
    const wasPaused = pausedTabIds.delete(tabId);
    if (wasPaused) {
      await persistConfig();
    }

    for (const [approvalId, record] of pendingApprovals.entries()) {
      if (record.approval.tabId === tabId) {
        resolvePendingApproval(approvalId, {
          approved: false,
          reason: 'Target browser tab was closed',
        });
      }
    }

    if (hadState || wasKnown || wasPaused) {
      await pushTabsToBridge();
      void broadcastUiState();
    }
  })();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url ?? tab.url;
  const app = detectAppFromUrl(url);
  const tracked =
    tabContentState.has(tabId) || knownSupportedTabIds.has(tabId);

  if (!app && !tracked) {
    return;
  }

  if (app) {
    knownSupportedTabIds.add(tabId);
  } else if (tracked) {
    tabContentState.delete(tabId);
    knownSupportedTabIds.delete(tabId);
  }

  if (
    changeInfo.status === 'complete' ||
    changeInfo.url !== undefined ||
    changeInfo.title !== undefined
  ) {
    void (async () => {
      await ensureInitialized();
      await pushTabsToBridge();
      void broadcastUiState();
    })();
  }
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  tabLastActiveAt.set(activeInfo.tabId, Date.now());
  void (async () => {
    await ensureInitialized();
    await pushTabsToBridge();
    void broadcastUiState();
  })();
});

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    await ensureKeepaliveAlarm();
    await ensureInitialized();
    await injectIntoExistingSupportedTabs();
  })();
});

chrome.runtime.onStartup.addListener(() => {
  void (async () => {
    await ensureKeepaliveAlarm();
    await ensureInitialized();
  })();
});

// Initialize immediately on service worker evaluation.
void ensureInitialized();
