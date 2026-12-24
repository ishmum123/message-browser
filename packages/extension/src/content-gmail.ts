import { GmailAdapter } from '@message-browser/adapters';
import type {
  ContentScriptResponse,
  ExtensionInternalMessage,
} from '@message-browser/shared';

const LOADED_KEY = '__messageBrowserContentLoaded_gmail';
const STATE_DEBOUNCE_MS = 400;
const STATE_POLL_INTERVAL_MS = 5000;

interface DetectedPageState {
  authenticated: boolean;
  pageState: string;
}

function bootstrap(): void {
  const win = window as unknown as Record<string, unknown>;
  if (win[LOADED_KEY] === true) {
    return;
  }
  win[LOADED_KEY] = true;

  const adapter = new GmailAdapter(document);

  let lastReportedKey = '';
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let observer: MutationObserver | null = null;

  function isExtensionContextValid(): boolean {
    try {
      return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id);
    } catch {
      return false;
    }
  }

  function safeDetectState(): DetectedPageState {
    try {
      return adapter.detectState();
    } catch {
      return { authenticated: false, pageState: 'error' };
    }
  }

  function notifyBackground(message: ExtensionInternalMessage): void {
    if (!isExtensionContextValid()) {
      cleanup();
      return;
    }
    try {
      const result = chrome.runtime.sendMessage(message);
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Background service worker may be waking up or reloading; ignore.
        });
      }
    } catch {
      cleanup();
    }
  }

  function reportStateIfChanged(): void {
    if (!isExtensionContextValid()) {
      cleanup();
      return;
    }

    const state = safeDetectState();
    const url = location.href;
    const key = `${state.authenticated}|${state.pageState}|${url}`;
    if (key === lastReportedKey) {
      return;
    }
    lastReportedKey = key;

    notifyBackground({
      kind: 'content_state',
      app: 'gmail',
      url,
      authenticated: state.authenticated,
      pageState: state.pageState,
    });
  }

  function scheduleStateCheck(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      reportStateIfChanged();
    }, STATE_DEBOUNCE_MS);
  }

  function onHashChange(): void {
    scheduleStateCheck();
  }

  function cleanup(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (observer !== null) {
      observer.disconnect();
      observer = null;
    }
    window.removeEventListener('hashchange', onHashChange);
    delete win[LOADED_KEY];
  }

  function isInternalMessage(value: unknown): value is ExtensionInternalMessage {
    return (
      typeof value === 'object' &&
      value !== null &&
      'kind' in value &&
      typeof (value as { kind?: unknown }).kind === 'string'
    );
  }

  chrome.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || sender.tab !== undefined) {
      return false;
    }
    if (!isInternalMessage(rawMessage)) {
      return false;
    }

    if (rawMessage.kind === 'ping_content') {
      const state = safeDetectState();
      const response: ContentScriptResponse = {
        ok: true,
        data: {
          app: 'gmail',
          authenticated: state.authenticated,
          pageState: state.pageState,
          url: location.href,
          title: document.title,
        },
      };
      sendResponse(response);
      return false;
    }

    if (rawMessage.kind === 'execute_adapter_action') {
      void (async () => {
        try {
          const data = await adapter.executeTool(
            rawMessage.tool,
            rawMessage.params,
            rawMessage.safetyMode,
          );
          const response: ContentScriptResponse = { ok: true, data };
          sendResponse(response);
        } catch (err) {
          const message =
            err instanceof Error ? err.message : String(err ?? 'Unknown error');
          const response: ContentScriptResponse = {
            ok: false,
            error: message,
          };
          sendResponse(response);
        } finally {
          scheduleStateCheck();
        }
      })();
      return true;
    }

    return false;
  });

  function init(): void {
    const initialState = safeDetectState();
    lastReportedKey = `${initialState.authenticated}|${initialState.pageState}|${location.href}`;

    notifyBackground({
      kind: 'content_ready',
      app: 'gmail',
      url: location.href,
      title: document.title,
      authenticated: initialState.authenticated,
      pageState: initialState.pageState,
    });

    if (document.body) {
      observer = new MutationObserver(() => {
        scheduleStateCheck();
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: false,
      });
    }

    window.addEventListener('hashchange', onHashChange);

    pollTimer = setInterval(() => {
      reportStateIfChanged();
    }, STATE_POLL_INTERVAL_MS);

    window.addEventListener('pagehide', cleanup, { once: true });
  }

  init();
}

bootstrap();
