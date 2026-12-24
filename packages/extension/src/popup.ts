import {
  DEFAULT_BRIDGE_PORT,
  type AdapterId,
  type BridgeConnectionState,
  type ExtensionInternalMessage,
  type ExtensionUiState,
  type SafetyMode,
  type TabInfo,
} from '@message-browser/shared';

interface StateResponse {
  ok?: boolean;
  state?: ExtensionUiState;
  error?: string;
}

interface AppCatalogItem {
  id: AdapterId;
  name: string;
  openLabel: string;
  url: string;
}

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

const SVG_NS = 'http://www.w3.org/2000/svg';

const globalPauseBtn = document.getElementById('global-pause-btn') as HTMLButtonElement;
const heroStatusCard = document.getElementById('hero-status-card') as HTMLElement;
const heroStatusTitle = document.getElementById('hero-status-title') as HTMLDivElement;
const heroStatusSubtext = document.getElementById('hero-status-subtext') as HTMLDivElement;
const heroPausedPill = document.getElementById('hero-paused-pill') as HTMLSpanElement;
const pendingBanner = document.getElementById('pending-banner') as HTMLDivElement;
const pendingBannerText = document.getElementById('pending-banner-text') as HTMLSpanElement;
const pendingReviewBtn = document.getElementById('pending-review-btn') as HTMLButtonElement;
const appsList = document.getElementById('apps-list') as HTMLDivElement;
const safetyButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>('#safety-options [data-safety]'),
);
const bridgePortInput = document.getElementById('bridge-port-input') as HTMLInputElement;
const bridgeTokenInput = document.getElementById('bridge-token-input') as HTMLInputElement;
const bridgeSaveBtn = document.getElementById('bridge-save-btn') as HTMLButtonElement;
const bridgeFeedback = document.getElementById('bridge-feedback') as HTMLDivElement;
const openSidepanelBtn = document.getElementById('open-sidepanel-btn') as HTMLButtonElement;
const sidepanelFeedback = document.getElementById('sidepanel-feedback') as HTMLDivElement | null;

let currentState: ExtensionUiState | null = null;
let bridgeInputsInitialized = false;
let currentWindowId: number | undefined;
let activeTabId: number | undefined;

async function sendInternal<T = StateResponse>(
  message: ExtensionInternalMessage,
): Promise<T | null> {
  try {
    return await chrome.runtime.sendMessage<T>(message);
  } catch {
    return null;
  }
}

function setBridgeFeedback(
  text: string,
  tone: 'neutral' | 'ok' | 'err' = 'neutral',
): void {
  bridgeFeedback.textContent = text;
  bridgeFeedback.className = 'feedback-line';
  if (tone === 'ok') {
    bridgeFeedback.classList.add('feedback-ok');
  } else if (tone === 'err') {
    bridgeFeedback.classList.add('feedback-err');
  } else {
    bridgeFeedback.classList.add('muted-text');
  }
}

function createChip(label: string, extraClass: string): HTMLSpanElement {
  const chip = document.createElement('span');
  chip.className = `chip ${extraClass}`;
  chip.textContent = label;
  return chip;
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

function renderHeroStatus(
  bridgeState: BridgeConnectionState,
  globalPaused: boolean,
): void {
  heroStatusCard.className = `hero-card hero-${bridgeState}`;
  if (bridgeState === 'connected') {
    heroStatusTitle.textContent = 'Connected to AI';
    heroStatusSubtext.textContent = 'Ready to help with Gmail & WhatsApp';
  } else if (bridgeState === 'connecting') {
    heroStatusTitle.textContent = 'Connecting…';
    heroStatusSubtext.textContent = 'Linking with Antigravity…';
  } else {
    heroStatusTitle.textContent = 'Waiting for Antigravity';
    heroStatusSubtext.textContent = 'Open Antigravity to connect automatically';
  }
  heroPausedPill.classList.toggle('hidden', !globalPaused);
}

function renderSafetySelection(mode: SafetyMode): void {
  for (const btn of safetyButtons) {
    const isSelected = btn.dataset['safety'] === mode;
    btn.classList.toggle('selected', isSelected);
    btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
  }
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

function renderApps(tabs: TabInfo[]): void {
  appsList.replaceChildren();
  for (const app of APP_CATALOG) {
    const matching = tabs.filter((t) => t.app === app.id);
    if (matching.length === 0) {
      appsList.appendChild(renderNotOpenAppRow(app));
    } else {
      const showSub = matching.length > 1;
      for (const tab of matching) {
        appsList.appendChild(renderOpenAppRow(app, tab, showSub));
      }
    }
  }
}

function renderState(state: ExtensionUiState): void {
  currentState = state;

  renderHeroStatus(state.bridgeState, state.globalPaused);

  globalPauseBtn.textContent = state.globalPaused ? 'Resume AI' : 'Pause AI';
  globalPauseBtn.className = state.globalPaused
    ? 'btn btn-xs btn-paused'
    : 'btn btn-xs';

  const pendingCount = state.pendingApprovals.length;
  if (pendingCount > 0) {
    pendingBanner.classList.remove('hidden');
    pendingBannerText.textContent =
      pendingCount === 1
        ? '1 message waiting for your approval'
        : `${pendingCount} messages waiting for your approval`;
  } else {
    pendingBanner.classList.add('hidden');
  }

  renderApps(state.tabs);
  renderSafetySelection(state.safetyMode);

  // Sync advanced settings inputs when user is not editing them
  const editingPort = document.activeElement === bridgePortInput;
  const editingToken = document.activeElement === bridgeTokenInput;
  if (!bridgeInputsInitialized || !editingPort) {
    bridgePortInput.value = String(state.bridgePort || DEFAULT_BRIDGE_PORT);
  }
  if (!bridgeInputsInitialized || !editingToken) {
    bridgeTokenInput.value = state.bridgeToken ?? '';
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

function showSidePanelError(message: string): void {
  if (sidepanelFeedback) {
    sidepanelFeedback.textContent = message;
    sidepanelFeedback.classList.remove('hidden');
    sidepanelFeedback.scrollIntoView({ block: 'nearest' });
  }
}

function openSidePanel(): void {
  if (sidepanelFeedback) {
    sidepanelFeedback.textContent = '';
    sidepanelFeedback.classList.add('hidden');
  }

  const options: chrome.sidePanel.OpenOptions | null =
    currentWindowId !== undefined
      ? { windowId: currentWindowId }
      : activeTabId !== undefined
        ? { tabId: activeTabId }
        : null;

  if (!options) {
    showSidePanelError('Please click inside a browser window and try again.');
    return;
  }

  // Must remain synchronous inside the user click gesture (Chrome MV3 rule)
  chrome.sidePanel
    .open(options)
    .then(() => {
      window.close();
    })
    .catch((err: unknown) => {
      const msg =
        err instanceof Error ? err.message : 'Unable to open assistant panel.';
      showSidePanelError(`Unable to open assistant panel: ${msg}`);
    });
}

globalPauseBtn.addEventListener('click', () => {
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

for (const btn of safetyButtons) {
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

pendingReviewBtn.addEventListener('click', () => {
  openSidePanel();
});

openSidepanelBtn.addEventListener('click', () => {
  openSidePanel();
});

bridgeSaveBtn.addEventListener('click', () => {
  const port = Number.parseInt(bridgePortInput.value.trim(), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    setBridgeFeedback('Port must be between 1 and 65535.', 'err');
    return;
  }
  const token = bridgeTokenInput.value.trim();
  bridgeSaveBtn.disabled = true;
  setBridgeFeedback('Saving & reconnecting…', 'neutral');

  void (async () => {
    const saveRes = await sendInternal({
      kind: 'set_bridge_port',
      port,
      token,
    });
    if (!saveRes?.ok) {
      setBridgeFeedback(saveRes?.error ?? 'Failed to update connection settings.', 'err');
      bridgeSaveBtn.disabled = false;
      return;
    }
    if (saveRes.state) {
      renderState(saveRes.state);
    }
    bridgeSaveBtn.disabled = false;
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

void chrome.tabs
  .query({ active: true, currentWindow: true })
  .then((tabs) => {
    const activeTab = tabs[0];
    if (activeTab) {
      currentWindowId = activeTab.windowId;
      activeTabId = activeTab.id;
    }
  })
  .catch(() => {
    // Active window/tab lookup failure will be surfaced if user clicks open side panel.
  });

void sendInternal({ kind: 'get_state' }).then((res) => {
  if (res?.state) {
    renderState(res.state);
  }
});
