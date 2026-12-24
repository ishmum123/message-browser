import {
  DEFAULT_BRIDGE_PORT,
  buildFreeAiRelayPrompt,
  getToolApp,
  toolRequiresApproval,
  type AdapterId,
  type AuditEntry,
  type BridgeConnectionState,
  type ExtensionInternalMessage,
  type ExtensionUiState,
  type FreeAiActionPayload,
  type PendingApproval,
  type SafetyMode,
  type SelectorHealthReport,
  type TabInfo,
  type ToolName,
  type WriteOutcome,
} from '@message-browser/shared';
import { extractActionJson } from './relay-parser.js';

interface StateResponse {
  ok?: boolean;
  state?: ExtensionUiState;
  error?: string;
}

interface ToolRunResponse {
  ok: boolean;
  data?: unknown;
  text?: string;
  approxTokens?: number;
  error?: string;
  code?: string;
  durationMs?: number;
}

type SidePanelTabId = 'home' | 'activity' | 'webchat';

interface AppCatalogItem {
  id: AdapterId;
  name: string;
  openLabel: string;
  url: string;
}

interface PromptIdea {
  app: AdapterId;
  text: string;
}

interface ExtractPreset {
  label: string;
  tool: ToolName;
  params: Record<string, unknown>;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const APP_CATALOG: readonly AppCatalogItem[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    openLabel: 'Open Gmail',
    url: 'https://mail.google.com',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Web',
    openLabel: 'Open WhatsApp',
    url: 'https://web.whatsapp.com',
  },
];

const WORKSHOP_PROMPTS: readonly PromptIdea[] = [
  {
    app: 'gmail',
    text: 'Summarize my last 10 unread emails and tell me which ones need a reply.',
  },
  {
    app: 'gmail',
    text: 'Open the most important unread email and draft a polite, concise reply.',
  },
  {
    app: 'whatsapp',
    text: 'Check my unread WhatsApp messages and list who is waiting on me.',
  },
  {
    app: 'whatsapp',
    text: 'Read my latest WhatsApp chat and summarize what was decided.',
  },
  {
    app: 'whatsapp',
    text: "Send a WhatsApp message to [Name] saying I'm on my way!",
  },
];

const EXTRACT_PRESETS: Record<string, ExtractPreset> = {
  'gm-list': {
    label: 'Gmail Inbox',
    tool: 'gmail_list_threads',
    params: { limit: 20, view: 'inbox' },
  },
  'gm-unread': {
    label: 'Unread Emails',
    tool: 'gmail_list_threads',
    params: { limit: 20, unreadOnly: true, view: 'inbox' },
  },
  'gm-read': {
    label: 'Open Email',
    tool: 'gmail_read_thread',
    params: { expandCollapsed: true },
  },
  'wa-list': {
    label: 'WhatsApp Chats',
    tool: 'whatsapp_list_chats',
    params: { limit: 20 },
  },
  'wa-unread': {
    label: 'Unread WhatsApp Chats',
    tool: 'whatsapp_list_chats',
    params: { limit: 20, unreadOnly: true },
  },
  'wa-read': {
    label: 'Open WhatsApp Chat',
    tool: 'whatsapp_read_messages',
    params: { limit: 30 },
  },
};

const AUDIT_DESCRIPTIONS: Record<ToolName, string> = {
  gmail_list_threads: 'Checked your Gmail inbox',
  gmail_search: 'Searched Gmail',
  gmail_open_thread: 'Opened an email conversation',
  gmail_read_thread: 'Read an email thread',
  gmail_compose_draft: 'Created a Gmail draft',
  gmail_send_email: 'Sent an email',
  gmail_reply_thread: 'Replied to an email',
  whatsapp_list_chats: 'Checked your WhatsApp chats',
  whatsapp_search_chats: 'Searched WhatsApp chats',
  whatsapp_open_chat: 'Opened a WhatsApp chat',
  whatsapp_read_messages: 'Read WhatsApp messages',
  whatsapp_draft_message: 'Drafted a WhatsApp message',
  whatsapp_send_message: 'Sent a WhatsApp message',
  list_tabs: 'Checked connected apps',
  diagnose_dom: 'Checked page health',
};

const ACTION_PREVIEW_LABELS: Record<ToolName, string> = {
  gmail_list_threads: 'Check your Gmail inbox',
  gmail_search: 'Search Gmail',
  gmail_open_thread: 'Open an email conversation',
  gmail_read_thread: 'Read an email thread',
  gmail_compose_draft: 'Create a Gmail draft',
  gmail_send_email: 'Send an email',
  gmail_reply_thread: 'Reply to an email',
  whatsapp_list_chats: 'Check your WhatsApp chats',
  whatsapp_search_chats: 'Search WhatsApp chats',
  whatsapp_open_chat: 'Open a WhatsApp chat',
  whatsapp_read_messages: 'Read WhatsApp messages',
  whatsapp_draft_message: 'Draft a WhatsApp message',
  whatsapp_send_message: 'Send a WhatsApp message',
  list_tabs: 'Check connected apps',
  diagnose_dom: 'Check page health',
};

export function describeAuditEntry(entry: AuditEntry): string {
  return AUDIT_DESCRIPTIONS[entry.tool] ?? 'Completed an AI action';
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 45) {
    return 'just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${diffHr}h ago`;
  }
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function describeApprovalAction(tool: ToolName): string {
  switch (tool) {
    case 'gmail_send_email':
      return 'New email';
    case 'gmail_reply_thread':
      return 'Email reply';
    case 'whatsapp_send_message':
      return 'WhatsApp message';
    default:
      return 'Message to send';
  }
}

// Top bar elements
const spConnectionPill = document.getElementById('sp-connection-pill') as HTMLSpanElement;
const spConnectionText = document.getElementById('sp-connection-text') as HTMLSpanElement;
const spPendingPill = document.getElementById('sp-pending-pill') as HTMLButtonElement;
const spPendingText = document.getElementById('sp-pending-text') as HTMLSpanElement;
const spPauseBtn = document.getElementById('sp-pause-btn') as HTMLButtonElement;

// Tabs navigation & panels
const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-btn'));
const tabBadgeHome = document.getElementById('tab-badge-home') as HTMLSpanElement;
const panelHome = document.getElementById('panel-home') as HTMLElement;
const panelActivity = document.getElementById('panel-activity') as HTMLElement;
const panelWebchat = document.getElementById('panel-webchat') as HTMLElement;

// Tab 1: Home elements
const approvalsSection = document.getElementById('approvals-section') as HTMLDivElement;
const approvalsCount = document.getElementById('approvals-count') as HTMLSpanElement;
const homeFeedbackBanner = document.getElementById('home-feedback-banner') as HTMLDivElement;
const approvalsList = document.getElementById('approvals-list') as HTMLDivElement;
const promptIdeasList = document.getElementById('prompt-ideas-list') as HTMLDivElement;
const homeAppsList = document.getElementById('home-apps-list') as HTMLDivElement;
const spSafetyButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>('#sp-safety-options [data-safety]'),
);

// Tab 2: Activity elements
const activityCount = document.getElementById('activity-count') as HTMLSpanElement;
const activityClearBtn = document.getElementById('activity-clear-btn') as HTMLButtonElement;
const activityList = document.getElementById('activity-list') as HTMLDivElement;

// Tab 3: Web Chat elements
const extractButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>('[data-extract]'),
);
const relayExtractStatus = document.getElementById('relay-extract-status') as HTMLDivElement;
const relayOutput = document.getElementById('relay-output') as HTMLTextAreaElement;
const relayCopyPromptBtn = document.getElementById('relay-copy-prompt-btn') as HTMLButtonElement;
const relayCopyRawBtn = document.getElementById('relay-copy-raw-btn') as HTMLButtonElement;
const relayActionInput = document.getElementById('relay-action-input') as HTMLTextAreaElement;
const relayActionClearBtn = document.getElementById('relay-action-clear-btn') as HTMLButtonElement;
const relayActionPreview = document.getElementById('relay-action-preview') as HTMLDivElement;
const relayExecuteHint = document.getElementById('relay-execute-hint') as HTMLSpanElement;
const relayExecuteBtn = document.getElementById('relay-execute-btn') as HTMLButtonElement;
const relayResultBox = document.getElementById('relay-result-box') as HTMLDivElement;

// Collapsible Advanced & Troubleshooting elements
const spBridgePort = document.getElementById('sp-bridge-port') as HTMLInputElement;
const spBridgeToken = document.getElementById('sp-bridge-token') as HTMLInputElement;
const spBridgeSaveBtn = document.getElementById('sp-bridge-save-btn') as HTMLButtonElement;
const spBridgeFeedback = document.getElementById('sp-bridge-feedback') as HTMLDivElement;
const diagRunAllBtn = document.getElementById('diag-run-all-btn') as HTMLButtonElement;
const diagReportsList = document.getElementById('diag-reports-list') as HTMLDivElement;

// Local UI state
let currentState: ExtensionUiState | null = null;
let activeTab: SidePanelTabId = 'home';
let bridgeInputsInitialized = false;
let lastExtractedContext = '';
let lastExtractedLabel = '';
let parsedActionPayload: FreeAiActionPayload | null = null;
let actionExecuting = false;
let lastKnownApprovalIds = new Set<string>();
let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
const healthReports = new Map<number, { tabTitle: string; report: SelectorHealthReport }>();

async function sendInternal<T = StateResponse>(
  message: ExtensionInternalMessage,
): Promise<T | null> {
  try {
    return await chrome.runtime.sendMessage<T>(message);
  } catch {
    return null;
  }
}

function setActiveTab(tabId: SidePanelTabId): void {
  activeTab = tabId;
  for (const btn of tabButtons) {
    const isMatch = btn.dataset['tab'] === tabId;
    btn.classList.toggle('active', isMatch);
    btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
  }
  panelHome.classList.toggle('hidden', tabId !== 'home');
  panelActivity.classList.toggle('hidden', tabId !== 'activity');
  panelWebchat.classList.toggle('hidden', tabId !== 'webchat');
}

function formatConnectionLabel(state: BridgeConnectionState): string {
  switch (state) {
    case 'connected':
      return 'Connected to AI';
    case 'connecting':
      return 'Connecting…';
    case 'disconnected':
      return 'Waiting for AI';
  }
}

function createChip(label: string, extraClass: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = `chip ${extraClass}`;
  el.textContent = label;
  return el;
}

function createAppIcon(app: AdapterId): HTMLSpanElement {
  const box = document.createElement('span');
  box.className =
    app === 'gmail'
      ? 'app-icon-box app-icon-gmail'
      : 'app-icon-box app-icon-whatsapp';
  box.setAttribute('aria-hidden', 'true');

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  if (app === 'gmail') {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '5');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '14');
    rect.setAttribute('rx', '2');
    svg.appendChild(rect);

    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'm3 7 9 6 9-6');
    svg.appendChild(path);
  } else {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute(
      'd',
      'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z',
    );
    svg.appendChild(path);
  }

  box.appendChild(svg);
  return box;
}

function isSelectorHealthReport(value: unknown): value is SelectorHealthReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'app' in value &&
    'pageState' in value &&
    'diagnostics' in value &&
    Array.isArray((value as { diagnostics?: unknown }).diagnostics)
  );
}

function isWriteOutcome(value: unknown): value is WriteOutcome {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { status?: unknown }).status === 'string' &&
    typeof (value as { action?: unknown }).action === 'string'
  );
}

async function copyTextWithFeedback(
  button: HTMLButtonElement,
  text: string,
  originalLabel: string,
): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied!';
    button.classList.add('btn-copied');
    setTimeout(() => {
      button.textContent = originalLabel;
      button.classList.remove('btn-copied');
    }, 1500);
  } catch {
    button.textContent = 'Could not copy';
    setTimeout(() => {
      button.textContent = originalLabel;
    }, 1600);
  }
}

function renderPromptIdeas(): void {
  promptIdeasList.replaceChildren();
  for (const idea of WORKSHOP_PROMPTS) {
    const card = document.createElement('div');
    card.className = 'prompt-card';

    const body = document.createElement('div');
    body.className = 'prompt-body';

    const badgeRow = document.createElement('div');
    badgeRow.className = 'chip-row';
    badgeRow.appendChild(
      createChip(
        idea.app === 'gmail' ? 'Gmail' : 'WhatsApp',
        idea.app === 'gmail' ? 'badge-gmail' : 'badge-whatsapp',
      ),
    );
    body.appendChild(badgeRow);

    const textEl = document.createElement('div');
    textEl.className = 'prompt-text';
    textEl.textContent = `“${idea.text}”`;
    body.appendChild(textEl);
    card.appendChild(body);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-xs prompt-copy-btn';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => {
      void copyTextWithFeedback(copyBtn, idea.text, 'Copy');
    });
    card.appendChild(copyBtn);

    promptIdeasList.appendChild(card);
  }
}

function showHomeFeedback(
  text: string,
  tone: 'ok' | 'warn' | 'err',
): void {
  if (feedbackTimer !== null) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }

  homeFeedbackBanner.textContent = text;
  homeFeedbackBanner.className =
    tone === 'ok'
      ? 'alert-banner alert-banner-ok'
      : tone === 'err'
        ? 'alert-banner alert-banner-err'
        : 'alert-banner';

  feedbackTimer = setTimeout(() => {
    feedbackTimer = null;
    homeFeedbackBanner.className = 'alert-banner hidden';
    homeFeedbackBanner.textContent = '';
  }, 5500);
}

function renderApprovalCard(approval: PendingApproval): HTMLDivElement {
  const card = document.createElement('div');
  card.className = 'approval-card';

  const header = document.createElement('div');
  header.className = 'approval-header';

  const left = document.createElement('div');
  left.className = 'chip-row';
  left.appendChild(
    createChip(
      approval.app === 'whatsapp' ? 'WhatsApp' : 'Gmail',
      approval.app === 'whatsapp' ? 'badge-whatsapp' : 'badge-gmail',
    ),
  );
  left.appendChild(createChip(describeApprovalAction(approval.tool), 'badge-neutral'));
  header.appendChild(left);

  const timeEl = document.createElement('span');
  timeEl.className = 'muted-text';
  timeEl.dataset['timestamp'] = String(approval.createdAt);
  timeEl.textContent = formatRelativeTime(approval.createdAt);
  header.appendChild(timeEl);
  card.appendChild(header);

  const metaList = document.createElement('div');
  metaList.className = 'approval-meta-list';

  const toRow = document.createElement('div');
  toRow.className = 'preview-kv';
  const toKey = document.createElement('span');
  toKey.className = 'preview-k';
  toKey.textContent = 'To:';
  const toVal = document.createElement('span');
  toVal.className = 'preview-v';
  toVal.textContent = approval.target;
  toRow.appendChild(toKey);
  toRow.appendChild(toVal);
  metaList.appendChild(toRow);

  if (approval.subject) {
    const subjRow = document.createElement('div');
    subjRow.className = 'preview-kv';
    const subjKey = document.createElement('span');
    subjKey.className = 'preview-k';
    subjKey.textContent = 'Subject:';
    const subjVal = document.createElement('span');
    subjVal.className = 'preview-v';
    subjVal.textContent = approval.subject;
    subjRow.appendChild(subjKey);
    subjRow.appendChild(subjVal);
    metaList.appendChild(subjRow);
  }

  card.appendChild(metaList);

  const preview = document.createElement('div');
  preview.className = 'approval-preview';
  preview.textContent = approval.preview || '(empty message)';
  card.appendChild(preview);

  const actions = document.createElement('div');
  actions.className = 'approval-actions';

  const disableAll = (): void => {
    for (const btn of Array.from(actions.querySelectorAll('button'))) {
      btn.disabled = true;
    }
  };

  const enableAll = (): void => {
    for (const btn of Array.from(actions.querySelectorAll('button'))) {
      btn.disabled = false;
    }
  };

  const refreshState = (): void => {
    void sendInternal({ kind: 'get_state' }).then((stateRes) => {
      if (stateRes?.state) {
        renderState(stateRes.state);
      }
    });
  };

  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.className = 'btn btn-sm btn-approve';
  sendBtn.textContent = 'Send Now';
  sendBtn.addEventListener('click', () => {
    disableAll();
    void sendInternal({
      kind: 'resolve_approval',
      approvalId: approval.id,
      approved: true,
    }).then((res) => {
      if (res?.ok) {
        showHomeFeedback(`Sending your message to ${approval.target}.`, 'ok');
      } else {
        enableAll();
        showHomeFeedback(res?.error ?? 'Could not send this message.', 'err');
        refreshState();
      }
    });
  });
  actions.appendChild(sendBtn);

  const draftBtn = document.createElement('button');
  draftBtn.type = 'button';
  draftBtn.className = 'btn btn-sm btn-draft';
  draftBtn.textContent = 'Save as Draft';
  draftBtn.addEventListener('click', () => {
    disableAll();
    void sendInternal({
      kind: 'resolve_approval',
      approvalId: approval.id,
      approved: true,
      convertToDraft: true,
    }).then((res) => {
      if (res?.ok) {
        showHomeFeedback(`Saved as a draft for ${approval.target}.`, 'warn');
      } else {
        enableAll();
        showHomeFeedback(res?.error ?? 'Could not save this draft.', 'err');
        refreshState();
      }
    });
  });
  actions.appendChild(draftBtn);

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-sm btn-cancel';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => {
    disableAll();
    void sendInternal({
      kind: 'resolve_approval',
      approvalId: approval.id,
      approved: false,
    }).then((res) => {
      if (res?.ok) {
        showHomeFeedback(`Cancelled — nothing was sent to ${approval.target}.`, 'warn');
      } else {
        enableAll();
        showHomeFeedback(res?.error ?? 'Could not cancel this message.', 'err');
        refreshState();
      }
    });
  });
  actions.appendChild(cancelBtn);

  card.appendChild(actions);
  return card;
}

function renderNotOpenAppRow(app: AppCatalogItem): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'app-row';

  const top = document.createElement('div');
  top.className = 'app-row-top';

  const identity = document.createElement('div');
  identity.className = 'app-identity';
  identity.appendChild(createAppIcon(app.id));

  const nameWrap = document.createElement('div');
  nameWrap.className = 'app-name-wrap';
  const nameEl = document.createElement('span');
  nameEl.className = 'app-name';
  nameEl.textContent = app.name;
  nameWrap.appendChild(nameEl);
  identity.appendChild(nameWrap);
  top.appendChild(identity);

  top.appendChild(createChip('Not open', 'badge-neutral'));
  row.appendChild(top);

  const actions = document.createElement('div');
  actions.className = 'app-row-actions';

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'btn btn-xs btn-soft-accent';
  openBtn.textContent = app.openLabel;
  openBtn.addEventListener('click', () => {
    void chrome.tabs.create({ url: app.url, active: true });
  });
  actions.appendChild(openBtn);
  row.appendChild(actions);

  return row;
}

function renderOpenAppRow(
  app: AppCatalogItem,
  tab: TabInfo,
  showTabSubtitle: boolean,
): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'app-row';

  const top = document.createElement('div');
  top.className = 'app-row-top';

  const identity = document.createElement('div');
  identity.className = 'app-identity';
  identity.appendChild(createAppIcon(app.id));

  const nameWrap = document.createElement('div');
  nameWrap.className = 'app-name-wrap';

  const nameEl = document.createElement('span');
  nameEl.className = 'app-name';
  nameEl.textContent = app.name;
  nameWrap.appendChild(nameEl);

  if (showTabSubtitle && tab.title) {
    const subEl = document.createElement('span');
    subEl.className = 'app-subtitle';
    subEl.textContent = tab.title;
    nameWrap.appendChild(subEl);
  }

  identity.appendChild(nameWrap);
  top.appendChild(identity);

  if (tab.authenticated === false) {
    top.appendChild(createChip('Sign in needed', 'badge-warn'));
  } else if (tab.paused) {
    top.appendChild(createChip('Paused', 'badge-warn'));
  } else if (tab.authenticated === true) {
    top.appendChild(createChip('Ready', 'badge-ok'));
  } else {
    top.appendChild(createChip('Opening…', 'badge-neutral'));
  }

  row.appendChild(top);

  const actions = document.createElement('div');
  actions.className = 'app-row-actions';

  const focusBtn = document.createElement('button');
  focusBtn.type = 'button';
  focusBtn.className =
    tab.authenticated === false ? 'btn btn-xs btn-draft' : 'btn btn-xs';
  focusBtn.textContent = tab.authenticated === false ? 'Open Tab' : 'Switch to Tab';
  focusBtn.addEventListener('click', () => {
    void sendInternal({ kind: 'focus_tab', tabId: tab.tabId });
  });
  actions.appendChild(focusBtn);

  if (tab.authenticated !== false) {
    const pauseBtn = document.createElement('button');
    pauseBtn.type = 'button';
    pauseBtn.className = tab.paused ? 'btn btn-xs btn-paused' : 'btn btn-xs';
    pauseBtn.textContent = tab.paused ? 'Resume' : 'Pause';
    pauseBtn.addEventListener('click', () => {
      void sendInternal({
        kind: 'set_tab_pause',
        tabId: tab.tabId,
        paused: !tab.paused,
      }).then((res) => {
        if (res?.state) {
          renderState(res.state);
        }
      });
    });
    actions.appendChild(pauseBtn);
  }

  row.appendChild(actions);
  return row;
}

function renderHomeApps(tabs: TabInfo[]): void {
  homeAppsList.replaceChildren();
  for (const app of APP_CATALOG) {
    const matching = tabs.filter((t) => t.app === app.id);
    if (matching.length === 0) {
      homeAppsList.appendChild(renderNotOpenAppRow(app));
    } else {
      const showSub = matching.length > 1;
      for (const tab of matching) {
        homeAppsList.appendChild(renderOpenAppRow(app, tab, showSub));
      }
    }
  }
}

function renderSafetySelection(mode: SafetyMode): void {
  for (const btn of spSafetyButtons) {
    const isSelected = btn.dataset['safety'] === mode;
    btn.classList.toggle('selected', isSelected);
    btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
  }
}

function renderActivityEntry(entry: AuditEntry): HTMLDivElement {
  const item = document.createElement('div');
  item.className = 'activity-item';

  const dot = document.createElement('span');
  dot.className = entry.ok
    ? 'activity-dot activity-dot-ok'
    : 'activity-dot activity-dot-err';
  dot.setAttribute('aria-hidden', 'true');
  item.appendChild(dot);

  const body = document.createElement('div');
  body.className = 'activity-body';

  const top = document.createElement('div');
  top.className = 'activity-top';

  const title = document.createElement('span');
  title.className = 'activity-title';
  title.textContent = describeAuditEntry(entry);
  top.appendChild(title);

  const time = document.createElement('span');
  time.className = 'activity-time';
  time.dataset['timestamp'] = String(entry.timestamp);
  time.textContent = formatRelativeTime(entry.timestamp);
  top.appendChild(time);

  body.appendChild(top);

  const metaRow = document.createElement('div');
  metaRow.className = 'activity-meta-row';

  if (entry.app) {
    metaRow.appendChild(
      createChip(
        entry.app === 'whatsapp' ? 'WhatsApp' : 'Gmail',
        entry.app === 'whatsapp' ? 'badge-whatsapp' : 'badge-gmail',
      ),
    );
  }

  if (!entry.ok && entry.summary) {
    const detail = document.createElement('span');
    detail.className = 'activity-detail activity-detail-err';
    detail.textContent = entry.summary;
    metaRow.appendChild(detail);
  }

  if (metaRow.childNodes.length > 0) {
    body.appendChild(metaRow);
  }

  item.appendChild(body);
  return item;
}

function renderActivityLog(entries: AuditEntry[]): void {
  activityCount.textContent = String(entries.length);
  activityList.replaceChildren();
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent =
      'No activity yet. When your AI checks emails or messages, it will show up here.';
    activityList.appendChild(empty);
    return;
  }
  for (const entry of entries) {
    activityList.appendChild(renderActivityEntry(entry));
  }
}

function summarizeActionTarget(payload: FreeAiActionPayload): string {
  const p = payload.params;
  const candidate =
    p['chatName'] ??
    p['to'] ??
    p['subjectContains'] ??
    p['query'] ??
    p['view'];
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return candidate.trim();
  }
  const app = getToolApp(payload.tool);
  if (app === 'whatsapp') {
    return 'Current WhatsApp chat';
  }
  if (app === 'gmail') {
    return 'Current Gmail conversation';
  }
  return 'Your open apps';
}

function updateActionPreview(): void {
  const raw = relayActionInput.value;
  if (!raw.trim()) {
    parsedActionPayload = null;
    relayActionPreview.className = 'preview-box hidden';
    relayActionPreview.replaceChildren();
    relayExecuteHint.textContent = '';
    relayExecuteBtn.disabled = true;
    return;
  }

  const parsed = extractActionJson(raw);
  relayActionPreview.replaceChildren();

  if (!parsed.ok) {
    parsedActionPayload = null;
    relayActionPreview.className = 'preview-box invalid';
    relayActionPreview.textContent =
      'No runnable suggestion found yet. Paste the full suggestion from your AI chat.';
    relayExecuteHint.textContent = '';
    relayExecuteBtn.disabled = true;
    return;
  }

  parsedActionPayload = parsed.payload;
  relayActionPreview.className = 'preview-box valid';

  const makeRow = (key: string, value: string): HTMLDivElement => {
    const row = document.createElement('div');
    row.className = 'preview-kv';
    const k = document.createElement('span');
    k.className = 'preview-k';
    k.textContent = `${key}:`;
    const v = document.createElement('span');
    v.className = 'preview-v';
    v.textContent = value;
    row.appendChild(k);
    row.appendChild(v);
    return row;
  };

  const friendlyAction =
    ACTION_PREVIEW_LABELS[parsed.payload.tool] ?? 'Run suggested action';
  relayActionPreview.appendChild(makeRow('Action', friendlyAction));
  relayActionPreview.appendChild(
    makeRow('Where', summarizeActionTarget(parsed.payload)),
  );

  const subject = parsed.payload.params['subject'];
  if (typeof subject === 'string' && subject.trim().length > 0) {
    relayActionPreview.appendChild(makeRow('Subject', subject.trim()));
  }

  const messageText =
    parsed.payload.params['text'] ?? parsed.payload.params['body'];
  if (typeof messageText === 'string' && messageText.trim().length > 0) {
    const msgBox = document.createElement('div');
    msgBox.className = 'preview-message-box';
    msgBox.textContent = messageText.trim();
    relayActionPreview.appendChild(msgBox);
  }

  if (parsed.payload.note) {
    relayActionPreview.appendChild(makeRow('Note', parsed.payload.note));
  }

  const needsApproval = toolRequiresApproval(
    parsed.payload.tool,
    parsed.payload.params,
  );
  const mode = currentState?.safetyMode ?? 'require_approval';
  if (needsApproval && mode === 'require_approval') {
    relayExecuteHint.textContent =
      'You will be asked to confirm before anything is sent.';
  } else if (needsApproval && mode === 'draft_only') {
    relayExecuteHint.textContent =
      'Drafts only mode is on — this will be saved as a draft.';
  } else if (needsApproval && mode === 'auto_send') {
    relayExecuteHint.textContent = 'Ready to run right away.';
  } else {
    relayExecuteHint.textContent = 'Safe to run.';
  }

  relayExecuteBtn.disabled = actionExecuting;
}

function showRelayResult(
  text: string,
  tone: 'ok' | 'warn' | 'err',
): void {
  relayResultBox.className = `result-box ${tone}`;
  relayResultBox.textContent = text;
}

async function runExtractPreset(presetKey: string): Promise<void> {
  const preset = EXTRACT_PRESETS[presetKey];
  if (!preset) {
    return;
  }

  for (const btn of extractButtons) {
    btn.disabled = true;
  }
  relayExtractStatus.textContent = `Copying ${preset.label}…`;

  const resp = await sendInternal<ToolRunResponse>({
    kind: 'run_tool',
    tool: preset.tool,
    params: preset.params,
    format: 'compact',
  });

  for (const btn of extractButtons) {
    btn.disabled = false;
  }

  if (!resp || !resp.ok) {
    lastExtractedContext = '';
    lastExtractedLabel = '';
    relayOutput.value = '';
    relayExtractStatus.textContent =
      resp?.error ??
      `Please open ${getToolApp(preset.tool) === 'gmail' ? 'Gmail' : 'WhatsApp Web'} first and try again.`;
    relayCopyPromptBtn.disabled = true;
    relayCopyRawBtn.disabled = true;
    return;
  }

  const text =
    typeof resp.text === 'string'
      ? resp.text
      : JSON.stringify(resp.data ?? null, null, 2);

  lastExtractedContext = text;
  lastExtractedLabel = preset.label;
  relayOutput.value = text;
  relayExtractStatus.textContent = `${preset.label} ready — click "Copy Ready-to-Paste Prompt" below.`;
  relayCopyPromptBtn.disabled = text.trim().length === 0;
  relayCopyRawBtn.disabled = text.trim().length === 0;
}

async function executeParsedAction(): Promise<void> {
  if (!parsedActionPayload || actionExecuting) {
    return;
  }

  const payload = parsedActionPayload;
  actionExecuting = true;
  relayExecuteBtn.disabled = true;
  relayExecuteBtn.textContent = 'Running…';

  const needsApproval =
    toolRequiresApproval(payload.tool, payload.params) &&
    (currentState?.safetyMode ?? 'require_approval') === 'require_approval';

  if (needsApproval) {
    showRelayResult(
      'Review this message on the Home tab to confirm before sending.',
      'warn',
    );
  } else {
    showRelayResult('Running your suggestion…', 'warn');
  }

  const resp = await sendInternal<ToolRunResponse>({
    kind: 'run_tool',
    tool: payload.tool,
    params: payload.params,
    format: 'compact',
  });

  actionExecuting = false;
  relayExecuteBtn.textContent = 'Run Safely';
  updateActionPreview();

  if (!resp || !resp.ok) {
    showRelayResult(
      resp?.error ?? 'Could not complete that suggestion. Please check your open tab and try again.',
      'err',
    );
    return;
  }

  if (isWriteOutcome(resp.data)) {
    const outcome = resp.data;
    if (outcome.status === 'sent') {
      showRelayResult(`Sent to ${outcome.target}.`, 'ok');
    } else if (outcome.status === 'drafted') {
      showRelayResult(`Saved as a draft for ${outcome.target}.`, 'ok');
    } else if (outcome.status === 'rejected') {
      showRelayResult(`Cancelled — nothing was sent to ${outcome.target}.`, 'warn');
    } else if (outcome.status === 'error') {
      showRelayResult(outcome.error ?? 'Could not finish that action.', 'err');
    } else {
      showRelayResult('Waiting for your confirmation on the Home tab.', 'warn');
    }
    return;
  }

  const outputText =
    typeof resp.text === 'string' && resp.text.trim().length > 0
      ? resp.text
      : 'Done!';
  showRelayResult(outputText, 'ok');
}

async function runDomHealthCheckForTab(
  tab: TabInfo,
  deferRender = false,
): Promise<string | null> {
  const resp = await sendInternal<ToolRunResponse>({
    kind: 'run_tool',
    tool: 'diagnose_dom',
    params: { tabId: tab.tabId },
    format: 'compact',
  });

  const label = tab.title || (tab.app === 'whatsapp' ? 'WhatsApp Web' : 'Gmail');

  if (resp?.ok && isSelectorHealthReport(resp.data)) {
    healthReports.set(tab.tabId, {
      tabTitle: label,
      report: resp.data,
    });
    if (!deferRender) {
      renderDiagnostics();
    }
    return null;
  }

  const errorMsg =
    resp?.error ?? `Page health check failed for tab #${tab.tabId} (${label}).`;
  if (!deferRender) {
    renderDiagnostics(errorMsg);
  }
  return `Tab #${tab.tabId} (${label}): ${errorMsg}`;
}

function renderDiagnostics(errorBanner?: string | string[]): void {
  diagReportsList.replaceChildren();

  const errors =
    typeof errorBanner === 'string'
      ? [errorBanner]
      : Array.isArray(errorBanner)
        ? errorBanner
        : [];
  for (const errText of errors) {
    const errDiv = document.createElement('div');
    errDiv.className = 'alert-banner alert-banner-err';
    errDiv.textContent = errText;
    diagReportsList.appendChild(errDiv);
  }

  if (healthReports.size === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent =
      'Click "Check Page Health" to verify Gmail and WhatsApp Web page selectors.';
    diagReportsList.appendChild(empty);
    return;
  }

  for (const [tabId, entry] of healthReports.entries()) {
    const { report, tabTitle } = entry;
    const card = document.createElement('div');
    card.className = 'diag-card';

    const top = document.createElement('div');
    top.className = 'chip-row';
    top.appendChild(
      createChip(
        report.app === 'whatsapp' ? 'WhatsApp' : 'Gmail',
        report.app === 'whatsapp' ? 'badge-whatsapp' : 'badge-gmail',
      ),
    );
    top.appendChild(createChip(`Tab #${tabId}`, 'badge-neutral'));
    top.appendChild(
      createChip(
        report.degraded ? 'DEGRADED' : 'HEALTHY',
        report.degraded ? 'badge-err' : 'badge-ok',
      ),
    );
    card.appendChild(top);

    const meta = document.createElement('div');
    meta.className = 'chip-row';
    meta.appendChild(createChip(`State: ${report.pageState}`, 'badge-neutral'));
    meta.appendChild(
      createChip(
        `Signed in: ${report.authenticated ? 'Yes' : 'No'}`,
        report.authenticated ? 'badge-ok' : 'badge-warn',
      ),
    );
    const titleSpan = document.createElement('span');
    titleSpan.className = 'muted-text';
    titleSpan.textContent = tabTitle;
    meta.appendChild(titleSpan);
    card.appendChild(meta);

    if (report.missingRequired.length > 0) {
      const missingDiv = document.createElement('div');
      missingDiv.className = 'alert-banner alert-banner-err';
      missingDiv.textContent = `Missing required: ${report.missingRequired.join(', ')}`;
      card.appendChild(missingDiv);
    }

    const table = document.createElement('table');
    table.className = 'diag-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const heading of ['Selector Key', 'Tier', 'Count']) {
      const th = document.createElement('th');
      th.textContent = heading;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const diag of report.diagnostics) {
      const tr = document.createElement('tr');

      const keyTd = document.createElement('td');
      keyTd.className = 'mono';
      keyTd.textContent = diag.key;
      tr.appendChild(keyTd);

      const tierTd = document.createElement('td');
      if (diag.matched) {
        const tierLabel = diag.tier ?? 'matched';
        const tierClass =
          diag.tier === 'data'
            ? 'badge-ok'
            : diag.tier === 'aria'
              ? 'badge-accent'
              : 'badge-warn';
        tierTd.appendChild(createChip(tierLabel, tierClass));
      } else {
        tierTd.appendChild(createChip('MISSING', 'badge-err'));
      }
      tr.appendChild(tierTd);

      const countTd = document.createElement('td');
      countTd.className = 'mono';
      countTd.textContent = String(diag.count);
      tr.appendChild(countTd);

      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    card.appendChild(table);

    diagReportsList.appendChild(card);
  }
}

function setBridgeFeedback(text: string, tone: 'neutral' | 'ok' | 'err'): void {
  spBridgeFeedback.textContent = text;
  spBridgeFeedback.className = 'feedback-line';
  if (tone === 'ok') {
    spBridgeFeedback.classList.add('feedback-ok');
  } else if (tone === 'err') {
    spBridgeFeedback.classList.add('feedback-err');
  } else {
    spBridgeFeedback.classList.add('muted-text');
  }
}

function renderState(state: ExtensionUiState): void {
  const hadApprovalIds = lastKnownApprovalIds;
  const nextApprovalIds = new Set(state.pendingApprovals.map((a) => a.id));
  let hasBrandNewApproval = false;
  for (const id of nextApprovalIds) {
    if (!hadApprovalIds.has(id)) {
      hasBrandNewApproval = true;
      break;
    }
  }
  lastKnownApprovalIds = nextApprovalIds;
  currentState = state;

  // Compact top bar
  spConnectionPill.className = `pill pill-${state.bridgeState}`;
  spConnectionText.textContent = formatConnectionLabel(state.bridgeState);

  spPauseBtn.textContent = state.globalPaused ? 'Resume AI' : 'Pause AI';
  spPauseBtn.className = state.globalPaused
    ? 'btn btn-xs btn-paused'
    : 'btn btn-xs';

  const pendingNum = state.pendingApprovals.length;
  if (pendingNum > 0) {
    spPendingText.textContent =
      pendingNum === 1 ? '1 waiting for OK' : `${pendingNum} waiting for OK`;
    spPendingPill.classList.remove('hidden');
    tabBadgeHome.textContent = String(pendingNum);
    tabBadgeHome.classList.remove('hidden');
  } else {
    spPendingPill.classList.add('hidden');
    tabBadgeHome.classList.add('hidden');
  }

  // Auto-switch to Home whenever a brand-new pending approval arrives
  if (hasBrandNewApproval && activeTab !== 'home') {
    setActiveTab('home');
  }

  // Update Web Chat safety hint if an action is currently previewed
  if (relayActionInput.value.trim().length > 0) {
    updateActionPreview();
  }

  // Tab 1: Waiting for Your OK
  approvalsCount.textContent = String(pendingNum);
  approvalsList.replaceChildren();
  if (pendingNum > 0) {
    approvalsSection.classList.remove('hidden');
    for (const approval of state.pendingApprovals) {
      approvalsList.appendChild(renderApprovalCard(approval));
    }
  } else {
    approvalsSection.classList.add('hidden');
  }

  // Tab 1: Your Apps & Sending Safety
  renderHomeApps(state.tabs);
  renderSafetySelection(state.safetyMode);

  // Prune diagnostics for closed tabs
  const openTabIds = new Set(state.tabs.map((t) => t.tabId));
  let pruned = false;
  for (const existingId of Array.from(healthReports.keys())) {
    if (!openTabIds.has(existingId)) {
      healthReports.delete(existingId);
      pruned = true;
    }
  }
  if (pruned) {
    renderDiagnostics();
  }

  // Tab 2: Activity
  renderActivityLog(state.auditLog);

  // Advanced Footer: Connection settings
  const editingPort = document.activeElement === spBridgePort;
  const editingToken = document.activeElement === spBridgeToken;
  if (!bridgeInputsInitialized || !editingPort) {
    spBridgePort.value = String(state.bridgePort || DEFAULT_BRIDGE_PORT);
  }
  if (!bridgeInputsInitialized || !editingToken) {
    spBridgeToken.value = state.bridgeToken ?? '';
  }
  bridgeInputsInitialized = true;

  if (state.bridgeState === 'connected') {
    setBridgeFeedback(`Connected on port ${state.bridgePort}`, 'ok');
  } else if (state.bridgeError) {
    setBridgeFeedback(state.bridgeError, 'err');
  } else if (state.bridgeState === 'connecting') {
    setBridgeFeedback(`Connecting on port ${state.bridgePort}…`, 'neutral');
  } else {
    setBridgeFeedback('Waiting for local Antigravity connection.', 'neutral');
  }
}

// Event wiring
for (const btn of tabButtons) {
  btn.addEventListener('click', () => {
    const target = btn.dataset['tab'] as SidePanelTabId | undefined;
    if (target === 'home' || target === 'activity' || target === 'webchat') {
      setActiveTab(target);
    }
  });
}

spPendingPill.addEventListener('click', () => {
  setActiveTab('home');
  approvalsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

spPauseBtn.addEventListener('click', () => {
  const nextPaused = !(currentState?.globalPaused ?? false);
  void sendInternal({
    kind: 'set_global_pause',
    paused: nextPaused,
  }).then((res) => {
    if (res?.state) {
      renderState(res.state);
    }
  });
});

for (const btn of spSafetyButtons) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset['safety'] as SafetyMode | undefined;
    if (!mode) {
      return;
    }
    renderSafetySelection(mode);
    void sendInternal({
      kind: 'set_safety_mode',
      safetyMode: mode,
    }).then((res) => {
      if (res?.state) {
        renderState(res.state);
      }
    });
  });
}

for (const btn of extractButtons) {
  btn.addEventListener('click', () => {
    const key = btn.dataset['extract'];
    if (key) {
      void runExtractPreset(key);
    }
  });
}

relayCopyPromptBtn.addEventListener('click', () => {
  if (!lastExtractedContext) {
    return;
  }
  const prompt = buildFreeAiRelayPrompt(
    lastExtractedLabel || 'Messages',
    lastExtractedContext,
  );
  void copyTextWithFeedback(
    relayCopyPromptBtn,
    prompt,
    'Copy Ready-to-Paste Prompt',
  );
});

relayCopyRawBtn.addEventListener('click', () => {
  if (!lastExtractedContext) {
    return;
  }
  void copyTextWithFeedback(
    relayCopyRawBtn,
    lastExtractedContext,
    'Copy Text Only',
  );
});

relayActionInput.addEventListener('input', () => {
  updateActionPreview();
});

relayActionClearBtn.addEventListener('click', () => {
  relayActionInput.value = '';
  relayResultBox.className = 'result-box hidden';
  relayResultBox.textContent = '';
  updateActionPreview();
});

relayExecuteBtn.addEventListener('click', () => {
  void executeParsedAction();
});

activityClearBtn.addEventListener('click', () => {
  void sendInternal({ kind: 'clear_audit_log' }).then((res) => {
    if (res?.state) {
      renderState(res.state);
    }
  });
});

diagRunAllBtn.addEventListener('click', () => {
  const tabs = currentState?.tabs ?? [];
  if (tabs.length === 0) {
    renderDiagnostics('No open Gmail or WhatsApp Web tabs to check.');
    return;
  }
  diagRunAllBtn.disabled = true;
  diagRunAllBtn.textContent = 'Checking…';
  void (async () => {
    const errors: string[] = [];
    for (const tab of tabs) {
      const err = await runDomHealthCheckForTab(tab, true);
      if (err) {
        errors.push(err);
      }
    }
    renderDiagnostics(errors.length > 0 ? errors : undefined);
    diagRunAllBtn.disabled = false;
    diagRunAllBtn.textContent = 'Check Page Health';
  })();
});

spBridgeSaveBtn.addEventListener('click', () => {
  const port = Number.parseInt(spBridgePort.value.trim(), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    setBridgeFeedback('Port must be an integer between 1 and 65535.', 'err');
    return;
  }
  const token = spBridgeToken.value.trim();
  spBridgeSaveBtn.disabled = true;
  setBridgeFeedback('Saving & reconnecting…', 'neutral');

  void (async () => {
    const saveRes = await sendInternal({
      kind: 'set_bridge_port',
      port,
      token,
    });
    if (!saveRes?.ok) {
      setBridgeFeedback(
        saveRes?.error ?? 'Failed to save connection settings.',
        'err',
      );
      spBridgeSaveBtn.disabled = false;
      return;
    }
    if (saveRes.state) {
      renderState(saveRes.state);
    }
    spBridgeSaveBtn.disabled = false;
  })();
});

chrome.runtime.onMessage.addListener((rawMessage, sender) => {
  if (sender.id !== chrome.runtime.id || sender.tab !== undefined) {
    return;
  }
  if (
    typeof rawMessage === 'object' &&
    rawMessage !== null &&
    (rawMessage as { kind?: unknown }).kind === 'state_changed' &&
    'state' in rawMessage
  ) {
    const msg = rawMessage as Extract<ExtensionInternalMessage, { kind: 'state_changed' }>;
    renderState(msg.state);
  }
});

// Keep relative timestamps fresh in-place without disturbing open buttons
setInterval(() => {
  const timeNodes = document.querySelectorAll<HTMLElement>('[data-timestamp]');
  for (const node of timeNodes) {
    const ts = Number(node.dataset['timestamp']);
    if (Number.isFinite(ts)) {
      node.textContent = formatRelativeTime(ts);
    }
  }
}, 30_000);

// Initial render
renderPromptIdeas();
void sendInternal({ kind: 'get_state' }).then((res) => {
  if (res?.state) {
    renderState(res.state);
  }
});
