import type {
  SafetyMode,
  SelectorHealthReport,
  ToolName,
  WhatsAppChatSummary,
  WhatsAppConversation,
  WhatsAppMediaType,
  WhatsAppMessage,
  WriteOutcome,
} from '@message-browser/shared';
import {
  delay,
  normalizeMultilineText,
  normalizeText,
  pressKey,
  safeClick,
  safeQuerySelector,
  safeQuerySelectorAll,
  setRichTextInput,
  setStandardInput,
  waitForCondition,
  waitForSelector,
} from './dom-actions.js';
import { SelectorEngine, type SelectorSpec } from './selector-engine.js';

export const WHATSAPP_SELECTORS = {
  appLoaded: {
    key: 'appLoaded',
    required: true,
    candidates: [
      {
        tier: 'data',
        selector: '[data-testid="chat-list"]',
        description: 'WhatsApp chat list data-testid',
      },
      {
        tier: 'aria',
        selector: '[aria-label="Chat list"]',
        description: 'Chat list ARIA label',
      },
      {
        tier: 'structural',
        selector: '#pane-side',
        description: 'Sidebar pane container',
      },
    ],
  },
  qrCode: {
    key: 'qrCode',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '[data-testid="qrcode"]',
        description: 'QR login container testid',
      },
      {
        tier: 'aria',
        selector: 'canvas[aria-label*="Scan" i]',
        description: 'QR scan canvas ARIA label',
      },
      {
        tier: 'data',
        selector: '[data-ref]',
        description: 'QR code data-ref token element',
      },
    ],
  },
  chatRows: {
    key: 'chatRows',
    required: true,
    candidates: [
      {
        tier: 'data',
        selector: '[data-testid="cell-frame-container"]',
        description: 'Chat list row cell-frame container',
      },
      {
        tier: 'aria',
        selector: '#pane-side [role="listitem"]',
        description: 'Chat list ARIA listitem',
      },
      {
        tier: 'aria',
        selector: '#pane-side [role="row"]',
        description: 'Chat list ARIA grid row',
      },
    ],
  },
  searchBox: {
    key: 'searchBox',
    required: true,
    candidates: [
      {
        tier: 'data',
        selector: '[data-testid="chat-list-search"]',
        description: 'Chat list search input testid',
      },
      {
        tier: 'data',
        selector: '[contenteditable="true"][data-tab="3"]',
        description: 'WhatsApp chat search contenteditable data-tab=3',
      },
      {
        tier: 'data',
        selector: '#side [data-lexical-editor="true"]',
        description: 'Sidebar Lexical search editor',
      },
      {
        tier: 'aria',
        selector: '[aria-label*="Search or start" i]',
        description: 'Search or start ARIA label input',
      },
      {
        tier: 'aria',
        selector: '[aria-placeholder*="Search or start" i]',
        description: 'Search or start ARIA placeholder input',
      },
      {
        tier: 'aria',
        selector: 'input[aria-label*="Search" i]',
        description: 'Native search ARIA input',
      },
      {
        tier: 'aria',
        selector: '[role="textbox"][aria-label*="Search" i]',
        description: 'ARIA textbox with Search label',
      },
      {
        tier: 'aria',
        selector: '#side [contenteditable="true"][role="textbox"]',
        description: 'Sidebar ARIA textbox',
      },
      {
        tier: 'structural',
        selector: '#side input, #side [contenteditable="true"]',
        description: 'Sidebar input or contenteditable fallback',
      },
      {
        tier: 'structural',
        selector: 'input[placeholder*="Search" i]',
        description: 'Native search placeholder input fallback',
      },
    ],
  },
  searchClear: {
    key: 'searchClear',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '[data-testid="search-clear"]',
        description: 'Search clear button testid',
      },
      {
        tier: 'aria',
        selector: 'button[aria-label*="Cancel search" i]',
        description: 'Cancel search ARIA button',
      },
      {
        tier: 'aria',
        selector: 'button[aria-label*="Clear" i]',
        description: 'Clear search ARIA button',
      },
    ],
  },
  conversationPanel: {
    key: 'conversationPanel',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '[data-testid="conversation-panel-wrapper"]',
        description: 'Conversation panel wrapper testid',
      },
      {
        tier: 'structural',
        selector: '#main',
        description: 'Main conversation region',
      },
      {
        tier: 'structural',
        selector: '[role="application"] #main',
        description: 'Application main conversation region',
      },
    ],
  },
  conversationHeader: {
    key: 'conversationHeader',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '[data-testid="conversation-header"]',
        description: 'Conversation header testid',
      },
      {
        tier: 'structural',
        selector: '#main header',
        description: 'Main header structural fallback',
      },
    ],
  },
  messageRows: {
    key: 'messageRows',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '#main [data-id]',
        description: 'Message rows with data-id',
      },
      {
        tier: 'data',
        selector: '#main [data-testid="msg-container"]',
        description: 'Message container testid',
      },
      {
        tier: 'aria',
        selector: '#main [role="row"]',
        description: 'Message ARIA row',
      },
    ],
  },
  composeBox: {
    key: 'composeBox',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '[data-testid="conversation-compose-box-input"][contenteditable="true"]',
        description: 'Compose box contenteditable testid',
      },
      {
        tier: 'data',
        selector: '[data-testid="conversation-compose-box-input"] [contenteditable="true"]',
        description: 'Contenteditable inside compose box wrapper testid',
      },
      {
        tier: 'data',
        selector: '#main footer [data-lexical-editor="true"][contenteditable="true"]',
        description: 'Footer Lexical compose editor',
      },
      {
        tier: 'aria',
        selector: '#main footer [role="textbox"][contenteditable="true"]',
        description: 'Footer ARIA textbox compose box',
      },
      {
        tier: 'structural',
        selector: '#main footer [contenteditable="true"]',
        description: 'Footer contenteditable fallback',
      },
    ],
  },
  sendButton: {
    key: 'sendButton',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '#main footer span[data-icon="wds-ic-send-filled"]',
        description: '2025/2026 WDS filled send icon in footer',
      },
      {
        tier: 'data',
        selector: '#main footer button[data-testid="send"]',
        description: 'Footer send button testid',
      },
      {
        tier: 'data',
        selector: '#main footer [data-testid="send"]',
        description: 'Footer send element testid',
      },
      {
        tier: 'data',
        selector: '#main footer span[data-icon="send"]',
        description: 'Footer legacy send icon',
      },
      {
        tier: 'aria',
        selector: '#main footer button[aria-label*="Send" i]',
        description: 'Footer send ARIA button',
      },
    ],
  },
} as const satisfies Record<string, SelectorSpec>;

const TIME_PATTERN =
  /^(?:yesterday|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}:\d{2}(?:\s?[ap]\.?m\.?)?|\d{1,2}[\/.-]\d{1,2}(?:[\/.-]\d{2,4})?|\d{4}-\d{2}-\d{2})$/i;

function slugify(value: string): string {
  const slug = normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'chat';
}

function deduplicateNestedElements<T extends Element>(elements: T[]): T[] {
  const elementSet = new Set<Element>(elements);
  return elements.filter((el) => {
    let parent = el.parentElement;
    while (parent) {
      if (elementSet.has(parent)) {
        return false;
      }
      parent = parent.parentElement;
    }
    return true;
  });
}

function extractRichNodeText(node: Node): string {
  if (node.nodeType === 3) {
    return node.nodeValue ?? '';
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') {
    return '\n';
  }
  if (tag === 'IMG') {
    return el.getAttribute('alt') ?? '';
  }
  let out = '';
  for (const child of Array.from(el.childNodes)) {
    out += extractRichNodeText(child);
  }
  return out;
}

function isUtilityOrFolderRow(
  row: Element,
  name: string,
  timestamp: string,
  lastMessage: string,
): boolean {
  if (
    safeQuerySelector(
      row,
      '[data-icon*="archived" i], [data-icon*="lock" i], [data-testid*="archived" i], [data-testid*="locked" i]',
    )
  ) {
    return true;
  }

  try {
    if (
      row.closest?.(
        'button[aria-label*="Archived" i], [role="button"][aria-label*="Archived" i], button[aria-label*="Locked chats" i], [role="button"][aria-label*="Locked chats" i], [data-testid*="archived" i], [data-testid*="locked" i]',
      )
    ) {
      return true;
    }
  } catch {
    // Ignore selector syntax errors in minimal DOMs
  }

  const normalizedName = normalizeText(name).toLowerCase();
  if (
    !timestamp &&
    !lastMessage &&
    (normalizedName === 'archived' || normalizedName === 'locked chats')
  ) {
    return true;
  }

  return false;
}

function hasExplicitGroupSenderSpan(row: Element): boolean {
  const lastMsgEl = safeQuerySelector(row, '[data-testid="last-msg-status"]');
  if (lastMsgEl?.parentElement) {
    const siblings = Array.from(lastMsgEl.parentElement.childNodes);
    const targetIdx = siblings.indexOf(lastMsgEl);
    if (targetIdx > 0) {
      let hasAuthorEl = false;
      let hasColonSep = false;
      for (let i = 0; i < targetIdx; i++) {
        const node = siblings[i];
        if (!node) {
          continue;
        }
        if (node.nodeType === 1) {
          const txt = normalizeText(node.textContent);
          if (txt === ':') {
            hasColonSep = true;
          } else if (txt.length > 0) {
            hasAuthorEl = true;
            if (txt.endsWith(':')) {
              hasColonSep = true;
            }
          }
        } else if (node.nodeType === 3) {
          if (/^\s*:/.test(node.nodeValue ?? '')) {
            hasColonSep = true;
          }
        }
      }
      if (hasAuthorEl && hasColonSep) {
        return true;
      }
    }
  }

  const dirAutoSpans = safeQuerySelectorAll(row, 'span[dir="auto"]');
  for (const span of dirAutoSpans) {
    if (span.closest?.('[data-testid="cell-frame-title"]')) {
      continue;
    }
    const text = normalizeText(span.textContent);
    if (!text) {
      continue;
    }
    const next = span.nextSibling;
    if (next && next.nodeType === 3 && /^\s*:/.test(next.nodeValue ?? '')) {
      return true;
    }
    const nextEl = span.nextElementSibling;
    if (
      nextEl &&
      normalizeText(nextEl.textContent) === ':' &&
      nextEl.nextSibling !== null
    ) {
      return true;
    }
  }

  return false;
}

export function parsePrePlainText(raw: string | null | undefined): {
  timestamp: string;
  sender: string;
} {
  const cleaned = normalizeText(raw);
  if (!cleaned) {
    return { timestamp: '', sender: '' };
  }

  const withColon = cleaned.match(/^\[([^\]]+)\]\s*(.*?):\s*$/);
  if (withColon) {
    return {
      timestamp: normalizeText(withColon[1]),
      sender: normalizeText(withColon[2]),
    };
  }

  const withoutColon = cleaned.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (withoutColon) {
    return {
      timestamp: normalizeText(withoutColon[1]),
      sender: normalizeText(withoutColon[2]).replace(/:\s*$/, ''),
    };
  }

  return { timestamp: '', sender: '' };
}

export class WhatsAppAdapter {
  private readonly doc: Document;
  private readonly engine: SelectorEngine;

  constructor(doc: Document = globalThis.document) {
    this.doc = doc;
    this.engine = new SelectorEngine(doc);
  }

  detectState(): { authenticated: boolean; pageState: string } {
    const appLoaded = this.engine.queryOne(WHATSAPP_SELECTORS.appLoaded, this.doc);
    if (appLoaded) {
      const panel = this.engine.queryOne(
        WHATSAPP_SELECTORS.conversationPanel,
        this.doc,
      );
      if (panel) {
        const hasHeader = Boolean(
          this.engine.queryOne(WHATSAPP_SELECTORS.conversationHeader, this.doc),
        );
        const hasCompose = Boolean(
          this.engine.queryOne(WHATSAPP_SELECTORS.composeBox, this.doc),
        );
        const hasMessages =
          this.engine.queryAll(WHATSAPP_SELECTORS.messageRows, this.doc).elements
            .length > 0;
        if (hasHeader || hasCompose || hasMessages) {
          return { authenticated: true, pageState: 'chat_open' };
        }
      }
      return { authenticated: true, pageState: 'chat_list' };
    }

    const qrCode = this.engine.queryOne(WHATSAPP_SELECTORS.qrCode, this.doc);
    if (qrCode) {
      return { authenticated: false, pageState: 'qr_login' };
    }

    return { authenticated: false, pageState: 'loading' };
  }

  diagnose(): SelectorHealthReport {
    const state = this.detectState();
    const specs: SelectorSpec[] = Object.values(WHATSAPP_SELECTORS).map((spec) => {
      let required = Boolean(spec.required);
      if (state.pageState === 'qr_login') {
        required = spec.key === 'qrCode';
      } else if (state.pageState === 'loading') {
        required = spec.key === 'appLoaded';
      } else if (state.pageState === 'chat_open') {
        required =
          spec.key === 'appLoaded' ||
          spec.key === 'chatRows' ||
          spec.key === 'searchBox' ||
          spec.key === 'conversationPanel' ||
          spec.key === 'conversationHeader' ||
          spec.key === 'composeBox';
      }
      return {
        ...spec,
        required,
      };
    });

    const result = this.engine.diagnose(specs, this.doc);

    return {
      app: 'whatsapp',
      url: this.doc.location?.href ?? '',
      pageState: state.pageState,
      authenticated: state.authenticated,
      degraded: result.degraded,
      diagnostics: result.diagnostics,
      missingRequired: result.missingRequired,
      timestamp: new Date().toISOString(),
    };
  }

  private getActiveChatHeaderInfo(): {
    chatName: string;
    subtitle: string;
    isGroup: boolean;
  } {
    const headerMatch = this.engine.queryOne(
      WHATSAPP_SELECTORS.conversationHeader,
      this.doc,
    );
    if (!headerMatch) {
      return { chatName: '', subtitle: '', isGroup: false };
    }
    const header = headerMatch.element;

    const titleEl =
      safeQuerySelector(header, '[data-testid="conversation-info-header-chat-title"]') ??
      safeQuerySelector(header, 'span[title]') ??
      safeQuerySelector(header, '[dir="auto"]');
    const chatName = normalizeText(
      titleEl?.getAttribute('title') || titleEl?.textContent,
    );

    let subtitle = '';
    const subtitleEl = safeQuerySelector(
      header,
      '[data-testid="conversation-info-header-chat-subtitle"]',
    );
    if (subtitleEl) {
      subtitle = normalizeText(
        subtitleEl.getAttribute('title') || subtitleEl.textContent,
      );
    } else {
      const candidates = [
        ...safeQuerySelectorAll(header, 'span[title]'),
        ...safeQuerySelectorAll(header, '[dir="auto"]'),
      ];
      for (const candidate of candidates) {
        const text = normalizeText(
          candidate.getAttribute('title') || candidate.textContent,
        );
        if (text && text !== chatName) {
          subtitle = text;
          break;
        }
      }
    }

    const hasGroupIcon = Boolean(
      safeQuerySelector(
        header,
        '[data-icon*="group" i], [data-testid*="group" i], [aria-label*="group" i]',
      ),
    );
    const isGroup =
      hasGroupIcon ||
      subtitle.includes(',') ||
      /\b(?:participants?|members?)\b/i.test(subtitle);

    return { chatName, subtitle, isGroup };
  }

  private extractChatRowsWithElements(): Array<{
    row: Element;
    summary: WhatsAppChatSummary;
  }> {
    const match = this.engine.queryAll(WHATSAPP_SELECTORS.chatRows, this.doc);
    const rows = deduplicateNestedElements(match.elements);
    const activeHeaderName = this.getActiveChatHeaderInfo().chatName.toLowerCase();

    const results: Array<{ row: Element; summary: WhatsAppChatSummary }> = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      if (!row) {
        continue;
      }

      // Chat name
      const titleEl =
        safeQuerySelector(row, '[data-testid="cell-frame-title"] span[title]') ??
        safeQuerySelector(row, '[data-testid="cell-frame-title"]') ??
        safeQuerySelector(row, 'span[title]') ??
        safeQuerySelectorAll(row, '[dir="auto"]').find(
          (el) => normalizeText(el.textContent).length > 0,
        ) ??
        null;

      const name = normalizeText(
        titleEl?.getAttribute('title') || titleEl?.textContent,
      );
      if (!name) {
        continue;
      }

      // Timestamp
      let timestamp = '';
      const secondaryEl = safeQuerySelector(
        row,
        '[data-testid="cell-frame-secondary"]',
      );
      if (secondaryEl) {
        timestamp = normalizeText(secondaryEl.textContent);
      } else {
        const spans = safeQuerySelectorAll(row, 'span, div');
        for (const el of spans) {
          if (el.children.length > 0) {
            continue;
          }
          const txt = normalizeText(el.textContent);
          if (txt && txt !== name && TIME_PATTERN.test(txt)) {
            timestamp = txt;
            break;
          }
        }
      }

      // Last message
      let lastMessage = '';
      const lastMsgEl = safeQuerySelector(row, '[data-testid="last-msg-status"]');
      if (lastMsgEl) {
        const direct = normalizeText(lastMsgEl.textContent);
        if (direct && direct !== name && direct !== timestamp) {
          lastMessage = direct;
        } else if (lastMsgEl.parentElement) {
          const parentText = normalizeText(lastMsgEl.parentElement.textContent);
          if (parentText && parentText !== name && parentText !== timestamp) {
            lastMessage = parentText;
          }
        }
      }

      if (!lastMessage) {
        const titledSpans = safeQuerySelectorAll(row, 'span[title]');
        for (const span of titledSpans) {
          const txt = normalizeText(span.getAttribute('title') || span.textContent);
          if (txt && txt !== name && txt !== timestamp) {
            lastMessage = txt;
            break;
          }
        }
      }

      if (!lastMessage) {
        const dirAutoEls = safeQuerySelectorAll(row, '[dir="auto"]');
        for (const el of dirAutoEls) {
          const txt = normalizeText(el.textContent);
          if (txt && txt !== name && txt !== timestamp && !/^\d+$/.test(txt)) {
            lastMessage = txt;
            break;
          }
        }
      }

      if (isUtilityOrFolderRow(row, name, timestamp, lastMessage)) {
        continue;
      }

      // Unread count
      let unreadCount = 0;
      const unreadEl =
        safeQuerySelector(row, '[data-testid="icon-unread-count"]') ??
        safeQuerySelector(row, '[aria-label*="unread" i]');
      if (unreadEl) {
        const textSource = `${unreadEl.textContent ?? ''} ${unreadEl.getAttribute('aria-label') ?? ''}`;
        const digitMatch = textSource.match(/(\d+)/);
        if (digitMatch && digitMatch[1]) {
          unreadCount = Number.parseInt(digitMatch[1], 10);
        } else {
          unreadCount = 1;
        }
      }

      // Flags
      const isMuted = Boolean(
        safeQuerySelector(
          row,
          '[data-icon*="muted" i], [aria-label*="muted" i], [data-testid*="muted" i]',
        ),
      );
      const isPinned = Boolean(
        safeQuerySelector(
          row,
          '[data-icon*="pinned" i], [aria-label*="pinned" i], [data-testid*="pinned" i]',
        ),
      );
      const hasGroupIcon = Boolean(
        safeQuerySelector(
          row,
          '[data-icon*="group" i], [data-testid*="group" i], [aria-label*="group" i]',
        ),
      );
      const isGroup = hasGroupIcon || hasExplicitGroupSenderSpan(row);

      const selected =
        row.getAttribute('aria-selected') === 'true' ||
        Boolean(row.closest?.('[aria-selected="true"]')) ||
        Boolean(safeQuerySelector(row, '[aria-selected="true"]')) ||
        (activeHeaderName.length > 0 && name.toLowerCase() === activeHeaderName);

      const rawId =
        row.getAttribute('data-id') ??
        row.closest?.('[data-id]')?.getAttribute('data-id') ??
        safeQuerySelector(row, '[data-id]')?.getAttribute('data-id');
      const id = rawId ? normalizeText(rawId) : `${slugify(name)}-${idx}`;

      results.push({
        row,
        summary: {
          id,
          name,
          lastMessage,
          timestamp,
          unreadCount,
          isMuted,
          isGroup,
          isPinned,
          selected,
        },
      });
    }

    return results;
  }

  listChats(opts?: {
    limit?: number;
    unreadOnly?: boolean;
  }): WhatsAppChatSummary[] {
    const limit = opts?.limit ?? 20;
    const unreadOnly = Boolean(opts?.unreadOnly);

    let chats = this.extractChatRowsWithElements().map((entry) => entry.summary);
    if (unreadOnly) {
      chats = chats.filter((chat) => chat.unreadCount > 0);
    }
    return chats.slice(0, Math.max(0, limit));
  }

  private isNativeTextInput(
    el: Element,
  ): el is HTMLInputElement | HTMLTextAreaElement {
    const win = el.ownerDocument?.defaultView;
    if (
      (typeof HTMLInputElement !== 'undefined' &&
        el instanceof HTMLInputElement) ||
      (typeof HTMLTextAreaElement !== 'undefined' &&
        el instanceof HTMLTextAreaElement) ||
      (win?.HTMLInputElement && el instanceof win.HTMLInputElement) ||
      (win?.HTMLTextAreaElement && el instanceof win.HTMLTextAreaElement)
    ) {
      return true;
    }
    const tag = el.tagName?.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA';
  }

  private setSearchInput(searchEl: HTMLElement, value: string): void {
    if (this.isNativeTextInput(searchEl)) {
      setStandardInput(searchEl, value);
    } else {
      setRichTextInput(searchEl, value, {
        mode: 'lexical',
        clearFirst: true,
      });
    }
  }

  private clearSearch(searchEl: HTMLElement): void {
    const clearMatch = this.engine.queryOne(
      WHATSAPP_SELECTORS.searchClear,
      this.doc,
    );
    if (clearMatch) {
      safeClick(clearMatch.element);
    } else {
      pressKey(searchEl, 'Escape');
      this.setSearchInput(searchEl, '');
    }
  }

  async searchChats(
    query: string,
    opts?: { limit?: number; keepFilter?: boolean },
  ): Promise<WhatsAppChatSummary[]> {
    const limit = opts?.limit ?? 15;
    const searchMatch = this.engine.queryOne<HTMLElement>(
      WHATSAPP_SELECTORS.searchBox,
      this.doc,
    );
    if (!searchMatch) {
      throw new Error('WhatsApp search box not found');
    }

    const beforeSignature = this.extractChatRowsWithElements()
      .map((entry) => `${entry.summary.id}:${entry.summary.name}`)
      .join('|');

    this.setSearchInput(searchMatch.element, query);

    await delay(250);
    await waitForSelector(this.engine, WHATSAPP_SELECTORS.chatRows, {
      timeoutMs: 1200,
      root: this.doc,
    });

    const afterEntries = this.extractChatRowsWithElements();
    const afterSignature = afterEntries
      .map((entry) => `${entry.summary.id}:${entry.summary.name}`)
      .join('|');

    let chats = afterEntries.map((entry) => entry.summary);
    const trimmedQuery = normalizeText(query).toLowerCase();

    // If DOM didn't dynamically re-render (e.g. static fixture), filter locally
    if (trimmedQuery && afterSignature === beforeSignature) {
      chats = chats.filter(
        (chat) =>
          chat.name.toLowerCase().includes(trimmedQuery) ||
          chat.lastMessage.toLowerCase().includes(trimmedQuery),
      );
    }

    const results = chats.slice(0, Math.max(0, limit));

    if (opts?.keepFilter !== true) {
      this.clearSearch(searchMatch.element);
    }

    return results;
  }

  private findMatchingChatRow(opts: {
    chatName?: string;
    chatId?: string;
  }): { row: Element; summary: WhatsAppChatSummary } | null {
    const entries = this.extractChatRowsWithElements();

    if (opts.chatId) {
      const byId = entries.find((entry) => entry.summary.id === opts.chatId);
      if (byId) {
        return byId;
      }
    }

    if (opts.chatName) {
      const needle = normalizeText(opts.chatName).toLowerCase();
      if (!needle) {
        return null;
      }
      const exact = entries.find(
        (entry) => entry.summary.name.toLowerCase() === needle,
      );
      if (exact) {
        return exact;
      }
      const prefix = entries.find((entry) =>
        entry.summary.name.toLowerCase().startsWith(needle),
      );
      if (prefix) {
        return prefix;
      }
      const partial = entries.find((entry) =>
        entry.summary.name.toLowerCase().includes(needle),
      );
      if (partial) {
        return partial;
      }
    }

    return null;
  }

  async openChat(opts: {
    chatName?: string;
    chatId?: string;
  }): Promise<{ opened: boolean; chatName: string }> {
    if (!opts.chatName && !opts.chatId) {
      throw new Error('Either chatName or chatId must be provided');
    }

    const previousHeader = this.getActiveChatHeaderInfo().chatName;
    let match = this.findMatchingChatRow(opts);

    if (!match && opts.chatName) {
      const searchMatch = this.engine.queryOne<HTMLElement>(
        WHATSAPP_SELECTORS.searchBox,
        this.doc,
      );
      if (searchMatch) {
        this.setSearchInput(searchMatch.element, opts.chatName);
        await delay(250);
        match = this.findMatchingChatRow(opts);
      }
    }

    if (!match) {
      return {
        opened: false,
        chatName: opts.chatName ?? opts.chatId ?? '',
      };
    }

    const targetName = match.summary.name;
    safeClick(match.row);

    const updatedHeader = await waitForCondition(
      () => {
        const current = this.getActiveChatHeaderInfo().chatName;
        if (!current) {
          return false;
        }
        if (current.toLowerCase() === targetName.toLowerCase()) {
          return current;
        }
        if (previousHeader && current !== previousHeader) {
          return current;
        }
        return false;
      },
      { timeoutMs: 2000, root: this.doc },
    );

    if (!updatedHeader) {
      const finalHeader = this.getActiveChatHeaderInfo().chatName;
      if (
        !finalHeader ||
        finalHeader.toLowerCase() !== targetName.toLowerCase()
      ) {
        return {
          opened: false,
          chatName: targetName,
        };
      }
      return {
        opened: true,
        chatName: finalHeader,
      };
    }

    return {
      opened: true,
      chatName: updatedHeader,
    };
  }

  private detectMediaType(row: Element): WhatsAppMediaType | undefined {
    if (
      safeQuerySelector(
        row,
        '[data-testid="sticker"], img[data-testid*="sticker"], [aria-label*="Sticker" i]',
      )
    ) {
      return 'sticker';
    }
    if (
      safeQuerySelector(
        row,
        'video, [data-testid="video-pip"], [data-icon="media-play"], [aria-label*="Video" i]',
      )
    ) {
      return 'video';
    }
    if (
      safeQuerySelector(
        row,
        'audio, [data-testid="audio-play"], [data-icon="audio-play"], [aria-label*="Voice message" i], [aria-label*="Audio" i]',
      )
    ) {
      return 'audio';
    }
    if (
      safeQuerySelector(
        row,
        '[data-testid="document-thumb"], [data-icon*="document" i], [aria-label*="Document" i]',
      )
    ) {
      return 'document';
    }
    if (
      safeQuerySelector(
        row,
        '[data-testid="image-thumb"], [data-testid="media-url-provider"] img, img[src^="blob:"], [aria-label*="Photo" i], [aria-label*="Image" i]',
      )
    ) {
      return 'image';
    }
    return undefined;
  }

  private extractMessageText(
    row: Element,
    direction: 'in' | 'out' | 'system',
  ): string {
    const quotedContainer = safeQuerySelector(
      row,
      '[data-testid="quoted-message"]',
    );
    const selectableAll = safeQuerySelectorAll(row, '.selectable-text').filter(
      (el) => !quotedContainer || !quotedContainer.contains(el),
    );
    const topSelectable = deduplicateNestedElements(selectableAll);

    if (topSelectable.length > 0) {
      const parts = topSelectable
        .map((el) => normalizeMultilineText(extractRichNodeText(el)))
        .filter((part) => part.length > 0);
      return parts.join('\n');
    }

    if (direction === 'system') {
      return normalizeText(row.textContent);
    }

    return '';
  }

  private extractReactions(row: Element): string[] {
    const reactionEls = safeQuerySelectorAll(
      row,
      '[data-testid="reaction-bubble"], [aria-label*="reaction" i], [data-testid="msg-reaction"]',
    );
    const topReactions = deduplicateNestedElements(reactionEls);
    const reactions: string[] = [];

    for (const el of topReactions) {
      const text = normalizeText(el.textContent);
      if (text && !reactions.includes(text)) {
        reactions.push(text);
        continue;
      }
      const imgs = safeQuerySelectorAll(el, 'img[alt]');
      for (const img of imgs) {
        const alt = normalizeText(img.getAttribute('alt'));
        if (alt && !reactions.includes(alt)) {
          reactions.push(alt);
        }
      }
    }

    return reactions;
  }

  async readMessages(opts?: {
    chatName?: string;
    limit?: number;
  }): Promise<WhatsAppConversation> {
    const limit = opts?.limit ?? 30;
    const currentHeader = this.getActiveChatHeaderInfo();

    if (
      opts?.chatName &&
      normalizeText(opts.chatName).toLowerCase() !==
        currentHeader.chatName.toLowerCase()
    ) {
      const openResult = await this.openChat({ chatName: opts.chatName });
      if (!openResult.opened) {
        throw new Error(`Could not open WhatsApp chat "${opts.chatName}"`);
      }
    }

    const panel = this.engine.queryOne(
      WHATSAPP_SELECTORS.conversationPanel,
      this.doc,
    );
    if (!panel) {
      throw new Error('No WhatsApp conversation is currently open');
    }

    const header = this.getActiveChatHeaderInfo();
    const chatName = header.chatName || opts?.chatName || 'Unknown';

    const rowMatch = this.engine.queryAll(
      WHATSAPP_SELECTORS.messageRows,
      this.doc,
    );
    const rows = deduplicateNestedElements(rowMatch.elements);
    const parsedMessages: WhatsAppMessage[] = [];
    const distinctIncomingSenders = new Set<string>();

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      if (!row) {
        continue;
      }

      const dataId = row.getAttribute('data-id') ?? '';
      let direction: 'in' | 'out' | 'system';
      if (dataId.startsWith('true_')) {
        direction = 'out';
      } else if (dataId.startsWith('false_')) {
        direction = 'in';
      } else if (
        row.classList.contains('message-out') ||
        Boolean(safeQuerySelector(row, '[data-testid="tail-out"], .message-out'))
      ) {
        direction = 'out';
      } else if (
        row.classList.contains('message-in') ||
        Boolean(safeQuerySelector(row, '[data-testid="tail-in"], .message-in'))
      ) {
        direction = 'in';
      } else {
        direction = 'system';
      }

      const prePlainEl =
        row.hasAttribute('data-pre-plain-text')
          ? row
          : safeQuerySelector(row, '[data-pre-plain-text]');
      const prePlain = parsePrePlainText(
        prePlainEl?.getAttribute('data-pre-plain-text'),
      );

      // Timestamp fallback
      let timestamp = prePlain.timestamp;
      if (!timestamp) {
        const metaEl =
          safeQuerySelector(row, '[data-testid="msg-time"]') ??
          safeQuerySelector(row, '[data-testid="msg-meta"]');
        timestamp = normalizeText(metaEl?.textContent);
      }

      // Sender fallback
      let sender = prePlain.sender;
      if (!sender) {
        if (direction === 'out') {
          sender = 'You';
        } else if (direction === 'system') {
          sender = 'System';
        } else {
          const authorEl =
            safeQuerySelector(row, '[data-testid="author"]') ??
            safeQuerySelector(row, '[data-testid="msg-author"]') ??
            safeQuerySelector(row, 'span[aria-label$=":"]');
          const authorText = normalizeText(
            authorEl?.textContent || authorEl?.getAttribute('aria-label'),
          ).replace(/:\s*$/, '');
          sender = authorText || chatName;
        }
      }

      if (direction === 'in' && sender) {
        distinctIncomingSenders.add(sender);
      }

      const text = this.extractMessageText(row, direction);
      const quotedEl = safeQuerySelector(row, '[data-testid="quoted-message"]');
      const quotedText = quotedEl ? normalizeText(quotedEl.textContent) : '';
      const mediaType = this.detectMediaType(row);
      const reactions = this.extractReactions(row);

      if (!text && !mediaType && !quotedText) {
        continue;
      }

      const msg: WhatsAppMessage = {
        id: dataId || `msg-${idx}`,
        sender,
        timestamp,
        direction,
        text,
      };
      if (quotedText) {
        msg.quotedText = quotedText;
      }
      if (mediaType) {
        msg.mediaType = mediaType;
      }
      if (reactions.length > 0) {
        msg.reactions = reactions;
      }

      parsedMessages.push(msg);
    }

    const totalVisible = parsedMessages.length;
    const sliced =
      limit > 0 ? parsedMessages.slice(-limit) : [];

    const scrollContainer = safeQuerySelector<HTMLElement>(
      panel.element,
      '[data-testid="conversation-panel-messages"], [role="application"]',
    );
    const hasMoreAbove =
      totalVisible > sliced.length ||
      Boolean(scrollContainer && scrollContainer.scrollTop > 0) ||
      Boolean(
        safeQuerySelector(
          panel.element,
          '[data-testid="older-messages-button"], [aria-label*="older messages" i]',
        ),
      );

    const isGroup = header.isGroup || distinctIncomingSenders.size > 1;

    return {
      chatName,
      subtitle: header.subtitle,
      isGroup,
      messages: sliced,
      totalVisible,
      hasMoreAbove,
    };
  }

  private async prepareComposeBox(opts: {
    text: string;
    chatName?: string;
    action: string;
  }): Promise<
    | { ok: true; composeEl: HTMLElement; target: string }
    | { ok: false; outcome: WriteOutcome }
  > {
    if (opts.chatName) {
      const currentHeader = this.getActiveChatHeaderInfo().chatName;
      if (
        normalizeText(opts.chatName).toLowerCase() !==
        currentHeader.toLowerCase()
      ) {
        const openResult = await this.openChat({ chatName: opts.chatName });
        if (!openResult.opened) {
          return {
            ok: false,
            outcome: {
              status: 'error',
              app: 'whatsapp',
              action: opts.action,
              target: opts.chatName,
              preview: opts.text,
              error: `Could not open WhatsApp chat "${opts.chatName}"`,
            },
          };
        }
      }
    }

    const target =
      this.getActiveChatHeaderInfo().chatName || opts.chatName || 'current chat';

    const composeMatch = await waitForSelector<HTMLElement>(
      this.engine,
      WHATSAPP_SELECTORS.composeBox,
      { timeoutMs: 2000, root: this.doc },
    );

    if (!composeMatch) {
      return {
        ok: false,
        outcome: {
          status: 'error',
          app: 'whatsapp',
          action: opts.action,
          target,
          preview: opts.text,
          error: 'WhatsApp compose box not found',
        },
      };
    }

    const composeEl =
      composeMatch.element.getAttribute('contenteditable') === 'true'
        ? composeMatch.element
        : (safeQuerySelector<HTMLElement>(
            composeMatch.element,
            '[contenteditable="true"]',
          ) ?? composeMatch.element);

    // Click and focus composer so Lexical initializes its active selection
    safeClick(composeEl);
    if (typeof composeEl.focus === 'function') {
      try {
        composeEl.focus();
      } catch {
        // Ignore focus errors in headless DOMs
      }
    }
    await delay(40);

    const inserted = setRichTextInput(composeEl, opts.text, {
      mode: 'lexical',
      clearFirst: true,
    });

    const committed =
      inserted &&
      (normalizeText(opts.text) === '' ||
        Boolean(
          await waitForCondition(
            () => normalizeText(composeEl.textContent).length > 0,
            { timeoutMs: 700, root: composeEl },
          ),
        ));

    if (!committed) {
      return {
        ok: false,
        outcome: {
          status: 'error',
          app: 'whatsapp',
          action: opts.action,
          target,
          preview: opts.text,
          error: 'Failed to populate WhatsApp compose box',
        },
      };
    }

    return { ok: true, composeEl, target };
  }

  async draftMessage(opts: {
    text: string;
    chatName?: string;
  }): Promise<WriteOutcome> {
    const prep = await this.prepareComposeBox({
      text: opts.text,
      chatName: opts.chatName,
      action: 'draft_message',
    });

    if (!prep.ok) {
      return prep.outcome;
    }

    return {
      status: 'drafted',
      app: 'whatsapp',
      action: 'draft_message',
      target: prep.target,
      preview: opts.text,
      details: 'Draft inserted into WhatsApp composer (not sent).',
    };
  }

  async sendMessage(opts: {
    text: string;
    chatName?: string;
  }): Promise<WriteOutcome> {
    const prep = await this.prepareComposeBox({
      text: opts.text,
      chatName: opts.chatName,
      action: 'send_message',
    });

    if (!prep.ok) {
      return prep.outcome;
    }

    const getMessageCount = (): number =>
      deduplicateNestedElements(
        this.engine.queryAll(WHATSAPP_SELECTORS.messageRows, this.doc).elements,
      ).length;
    const preSendCount = getMessageCount();

    const sendMatch = await waitForSelector(
      this.engine,
      WHATSAPP_SELECTORS.sendButton,
      { timeoutMs: 800, root: this.doc },
    );

    let details: string;
    if (sendMatch) {
      const clickTarget =
        sendMatch.element.closest?.('button, [role="button"]') ??
        sendMatch.element;
      safeClick(clickTarget);
      details = 'Message sent via WhatsApp send button.';
    } else {
      pressKey(prep.composeEl, 'Enter');
      details = 'Message sent via Enter key fallback.';
    }

    const verified = await waitForCondition(
      () => {
        const composeEl = prep.composeEl.isConnected
          ? prep.composeEl
          : this.engine.queryOne<HTMLElement>(
              WHATSAPP_SELECTORS.composeBox,
              this.doc,
            )?.element;
        if (composeEl && normalizeText(composeEl.textContent) === '') {
          return true;
        }
        if (getMessageCount() > preSendCount) {
          return true;
        }
        return false;
      },
      { timeoutMs: 1500, root: this.doc },
    );

    if (!verified) {
      return {
        status: 'error',
        app: 'whatsapp',
        action: 'send_message',
        target: prep.target,
        preview: opts.text,
        error:
          'Send triggered but compose box did not clear or update messages; message may not have been sent.',
      };
    }

    return {
      status: 'sent',
      app: 'whatsapp',
      action: 'send_message',
      target: prep.target,
      preview: opts.text,
      details,
    };
  }

  async executeTool(
    tool: ToolName,
    params: Record<string, unknown>,
    safetyMode?: SafetyMode,
  ): Promise<unknown> {
    switch (tool) {
      case 'diagnose_dom':
        return this.diagnose();

      case 'whatsapp_list_chats':
        return this.listChats({
          limit: typeof params['limit'] === 'number' ? params['limit'] : undefined,
          unreadOnly:
            typeof params['unreadOnly'] === 'boolean'
              ? params['unreadOnly']
              : undefined,
        });

      case 'whatsapp_search_chats': {
        const query = typeof params['query'] === 'string' ? params['query'] : '';
        return this.searchChats(query, {
          limit: typeof params['limit'] === 'number' ? params['limit'] : undefined,
          keepFilter:
            typeof params['keepFilter'] === 'boolean'
              ? params['keepFilter']
              : undefined,
        });
      }

      case 'whatsapp_open_chat':
        return this.openChat({
          chatName:
            typeof params['chatName'] === 'string'
              ? params['chatName']
              : undefined,
          chatId:
            typeof params['chatId'] === 'string' ? params['chatId'] : undefined,
        });

      case 'whatsapp_read_messages':
        return this.readMessages({
          chatName:
            typeof params['chatName'] === 'string'
              ? params['chatName']
              : undefined,
          limit: typeof params['limit'] === 'number' ? params['limit'] : undefined,
        });

      case 'whatsapp_draft_message': {
        const text = typeof params['text'] === 'string' ? params['text'] : '';
        return this.draftMessage({
          text,
          chatName:
            typeof params['chatName'] === 'string'
              ? params['chatName']
              : undefined,
        });
      }

      case 'whatsapp_send_message': {
        const text = typeof params['text'] === 'string' ? params['text'] : '';
        const chatName =
          typeof params['chatName'] === 'string'
            ? params['chatName']
            : undefined;
        if (safetyMode === 'draft_only') {
          const drafted = await this.draftMessage({ text, chatName });
          return {
            ...drafted,
            details:
              drafted.status === 'drafted'
                ? 'Safety mode "draft_only" enforced: saved as draft instead of sending.'
                : drafted.details,
          };
        }
        return this.sendMessage({ text, chatName });
      }

      default:
        throw new Error(`WhatsAppAdapter does not support tool: ${tool}`);
    }
  }
}
