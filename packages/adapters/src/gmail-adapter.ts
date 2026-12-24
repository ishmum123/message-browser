import type {
  GmailMessage,
  GmailThreadDetail,
  GmailThreadSummary,
  GmailView,
  SafetyMode,
  SelectorDiagnostic,
  SelectorHealthReport,
  SelectorTier,
  ToolName,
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
} from './dom-actions.js';
import { SelectorEngine, type SelectorSpec } from './selector-engine.js';

export const GMAIL_SELECTORS = {
  mainRegion: {
    key: 'mainRegion',
    required: true,
    candidates: [
      {
        tier: 'aria',
        selector: '[role="main"]',
        description: 'Gmail main landmark region',
      },
      {
        tier: 'data',
        selector: 'div[gh="tl"]',
        description: 'Gmail thread list gh container',
      },
    ],
  },
  threadRows: {
    key: 'threadRows',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '[role="main"] [role="row"][data-legacy-thread-id]',
        description: 'Thread row with legacy thread ID',
      },
      {
        tier: 'aria',
        selector: '[role="main"] tr[role="row"]',
        description: 'Thread list table row',
      },
      {
        tier: 'aria',
        selector: '[role="main"] [role="row"]',
        description: 'Thread list ARIA row',
      },
      {
        tier: 'structural',
        selector: '[role="main"] table tbody tr',
        description: 'Thread list table row fallback',
      },
    ],
  },
  searchInput: {
    key: 'searchInput',
    required: true,
    candidates: [
      {
        tier: 'aria',
        selector: 'form[role="search"] input[name="q"]',
        description: 'Search landmark input',
      },
      {
        tier: 'aria',
        selector: 'input[aria-label*="Search mail" i]',
        description: 'Search mail ARIA input',
      },
      {
        tier: 'structural',
        selector: 'input[name="q"]',
        description: 'Search query input fallback',
      },
    ],
  },
  composeButton: {
    key: 'composeButton',
    required: true,
    candidates: [
      {
        tier: 'data',
        selector: '[gh="cm"]',
        description: 'Gmail compose gh attribute',
      },
      {
        tier: 'aria',
        selector: '[role="button"][aria-label*="Compose" i]',
        description: 'Compose ARIA button',
      },
      {
        tier: 'aria',
        selector: 'div[role="button"].T-I-KE',
        description: 'Gmail ARIA Compose button (.T-I-KE)',
      },
      {
        tier: 'structural',
        selector: '.T-I-KE',
        description: 'Legacy Gmail compose button class fallback',
      },
    ],
  },
  composeDialog: {
    key: 'composeDialog',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: '[role="dialog"][aria-label*="New Message" i]',
        description: 'New Message compose dialog',
      },
      {
        tier: 'aria',
        selector: '[role="dialog"]:has(input[name="subjectbox"])',
        description: 'Dialog containing subjectbox',
      },
      {
        tier: 'aria',
        selector: '[role="dialog"]',
        description: 'Generic ARIA dialog fallback',
      },
    ],
  },
  composeTo: {
    key: 'composeTo',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: 'input[aria-label*="To" i]',
        description: 'Compose To ARIA input',
      },
      {
        tier: 'data',
        selector: 'input[peoplekit-id]',
        description: 'Compose PeopleKit recipient input',
      },
      {
        tier: 'aria',
        selector: '[role="combobox"]',
        description: 'Compose recipient combobox',
      },
      {
        tier: 'structural',
        selector: '[name="to"]',
        description: 'Compose To name attribute fallback',
      },
    ],
  },
  composeCc: {
    key: 'composeCc',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: 'input[aria-label*="Cc" i]',
        description: 'Compose Cc ARIA input',
      },
      {
        tier: 'structural',
        selector: '[name="cc"]',
        description: 'Compose Cc name attribute fallback',
      },
    ],
  },
  composeBcc: {
    key: 'composeBcc',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: 'input[aria-label*="Bcc" i]',
        description: 'Compose Bcc ARIA input',
      },
      {
        tier: 'structural',
        selector: '[name="bcc"]',
        description: 'Compose Bcc name attribute fallback',
      },
    ],
  },
  composeSubject: {
    key: 'composeSubject',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: 'input[aria-label*="Subject" i]',
        description: 'Subject ARIA input',
      },
      {
        tier: 'structural',
        selector: 'input[name="subjectbox"]',
        description: 'Compose dialog subjectbox fallback',
      },
    ],
  },
  composeBody: {
    key: 'composeBody',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: 'div[aria-label*="Message Body" i][contenteditable="true"]',
        description: 'Compose dialog Message Body textbox',
      },
      {
        tier: 'aria',
        selector: '[role="textbox"][contenteditable="true"]',
        description: 'Compose dialog ARIA textbox',
      },
      {
        tier: 'structural',
        selector: '.Am.Al.editable[contenteditable="true"]',
        description: 'Legacy Gmail compose editable class',
      },
    ],
  },
  composeSend: {
    key: 'composeSend',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: '[role="button"][aria-label^="Send" i]',
        description: 'Compose dialog Send ARIA button (prefix match)',
      },
      {
        tier: 'data',
        selector: '[data-tooltip^="Send" i]',
        description: 'Compose dialog Send tooltip button (prefix match)',
      },
      {
        tier: 'aria',
        selector: '[role="button"][aria-label^="Send"]',
        description: 'Compose dialog Send button (case-sensitive prefix fallback)',
      },
      {
        tier: 'aria',
        selector: '[role="button"][aria-label*="Send" i]',
        description: 'Compose dialog Send ARIA button (contains fallback)',
      },
      {
        tier: 'data',
        selector: '[data-tooltip*="Send" i]',
        description: 'Compose dialog Send tooltip button (contains fallback)',
      },
    ],
  },
  threadSubject: {
    key: 'threadSubject',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '[role="main"] h2[data-legacy-thread-id]',
        description: 'Thread heading with legacy thread ID',
      },
      {
        tier: 'data',
        selector: '[role="main"] h2[data-thread-perm-id]',
        description: 'Thread heading with perm thread ID',
      },
      {
        tier: 'structural',
        selector: '[role="main"] h2',
        description: 'Main heading structural fallback',
      },
    ],
  },
  threadMessages: {
    key: 'threadMessages',
    required: false,
    candidates: [
      {
        tier: 'data',
        selector: '[role="main"] [data-message-id]',
        description: 'Thread messages with data-message-id',
      },
      {
        tier: 'aria',
        selector: '[role="main"] [role="listitem"]',
        description: 'Thread messages ARIA listitem',
      },
      {
        tier: 'structural',
        selector: '[role="main"] .adn.ads',
        description: 'Legacy Gmail message container class',
      },
    ],
  },
  replyButton: {
    key: 'replyButton',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector:
          '[role="main"] [role="button"][aria-label^="Reply" i]:not([aria-label*="all" i])',
        description: 'Reply ARIA button excluding Reply all',
      },
      {
        tier: 'aria',
        selector:
          '[role="main"] span[role="link"][aria-label*="Reply" i]:not([aria-label*="all" i])',
        description: 'Reply link excluding Reply all',
      },
      {
        tier: 'aria',
        selector: '[role="main"] span[role="link"][aria-label*="Reply" i]',
        description: 'Reply ARIA link',
      },
      {
        tier: 'data',
        selector: '[role="main"] [data-tooltip="Reply"]',
        description: 'Reply tooltip attribute',
      },
    ],
  },
  replyAllButton: {
    key: 'replyAllButton',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: '[role="main"] [role="button"][aria-label*="Reply all" i]',
        description: 'Reply all ARIA button',
      },
      {
        tier: 'data',
        selector: '[role="main"] [data-tooltip*="Reply all" i]',
        description: 'Reply all tooltip attribute',
      },
      {
        tier: 'aria',
        selector: '[role="main"] [role="button"][aria-label*="Reply all"]',
        description: 'Reply all ARIA button (case-sensitive fallback)',
      },
    ],
  },
  replyBody: {
    key: 'replyBody',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector:
          '[role="main"] div[aria-label*="Message Body" i][contenteditable="true"]',
        description: 'Inline reply Message Body textbox',
      },
      {
        tier: 'aria',
        selector: '[role="main"] [role="textbox"][contenteditable="true"]',
        description: 'Inline reply ARIA textbox',
      },
    ],
  },
  replySend: {
    key: 'replySend',
    required: false,
    candidates: [
      {
        tier: 'aria',
        selector: '[role="main"] [role="button"][aria-label^="Send" i]',
        description: 'Inline reply Send ARIA button (prefix match)',
      },
      {
        tier: 'data',
        selector: '[role="main"] [data-tooltip^="Send" i]',
        description: 'Inline reply Send tooltip button (prefix match)',
      },
      {
        tier: 'aria',
        selector: '[role="main"] [role="button"][aria-label^="Send"]',
        description: 'Inline reply Send button (case-sensitive prefix fallback)',
      },
      {
        tier: 'aria',
        selector: '[role="main"] [role="button"][aria-label*="Send" i]',
        description: 'Inline reply Send ARIA button (contains fallback)',
      },
      {
        tier: 'data',
        selector: '[role="main"] [data-tooltip*="Send" i]',
        description: 'Inline reply Send tooltip button (contains fallback)',
      },
    ],
  },
} as const satisfies Record<string, SelectorSpec>;

const THREAD_VIEW_ONLY_KEYS = new Set<string>([
  'threadSubject',
  'threadMessages',
  'replyButton',
  'replyAllButton',
  'replyBody',
  'replySend',
]);

const COMPOSE_SCOPED_KEYS = new Set<string>([
  'composeTo',
  'composeCc',
  'composeBcc',
  'composeSubject',
  'composeBody',
  'composeSend',
]);

const VIEW_HASH_MAP: Record<GmailView, string> = {
  inbox: '#inbox',
  sent: '#sent',
  drafts: '#drafts',
  starred: '#starred',
  all: '#all',
};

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

function extractCleanBodyText(node: Node): string {
  if (node.nodeType === 3) {
    return node.nodeValue ?? '';
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'NOSCRIPT') {
    return '';
  }
  if (tag === 'BR') {
    return '\n';
  }
  const isBlock =
    tag === 'P' ||
    tag === 'DIV' ||
    tag === 'LI' ||
    tag === 'TR' ||
    tag === 'H1' ||
    tag === 'H2' ||
    tag === 'H3' ||
    tag === 'H4' ||
    tag === 'H5' ||
    tag === 'H6';

  let content = '';
  for (const child of Array.from(el.childNodes)) {
    content += extractCleanBodyText(child);
  }
  if (isBlock && content && !content.endsWith('\n')) {
    return `${content}\n`;
  }
  return content;
}

function isElementVisible(el: Element): boolean {
  if (el.isConnected === false) {
    return false;
  }
  const view = el.ownerDocument?.defaultView;
  let current: Element | null = el;
  while (current) {
    const htmlEl = current as HTMLElement;
    if (htmlEl.hidden) {
      return false;
    }
    const style = htmlEl.style;
    if (style && (style.display === 'none' || style.visibility === 'hidden')) {
      return false;
    }
    if (view && typeof view.getComputedStyle === 'function') {
      try {
        const computed = view.getComputedStyle(current);
        if (
          computed &&
          (computed.display === 'none' || computed.visibility === 'hidden')
        ) {
          return false;
        }
      } catch {
        // Ignore getComputedStyle errors in synthetic DOMs
      }
    }
    current = current.parentElement;
  }
  return true;
}

function findVisibleMessageBody(item: Element): Element | null {
  const candidates = safeQuerySelectorAll(
    item,
    '.a3s, [data-message-body], [data-testid="message-body"]',
  );
  return candidates.find((el) => isElementVisible(el)) ?? null;
}

export class GmailAdapter {
  private readonly doc: Document;
  private readonly engine: SelectorEngine;

  constructor(doc: Document = globalThis.document) {
    this.doc = doc;
    this.engine = new SelectorEngine(doc);
  }

  detectState(): { authenticated: boolean; pageState: string } {
    const url = this.doc.location?.href ?? '';
    const hasMain = Boolean(
      this.engine.queryOne(GMAIL_SELECTORS.mainRegion, this.doc),
    );
    const hasCompose = Boolean(
      this.engine.queryOne(GMAIL_SELECTORS.composeButton, this.doc),
    );
    const hasSearch = Boolean(
      this.engine.queryOne(GMAIL_SELECTORS.searchInput, this.doc),
    );

    if (!hasMain && !hasCompose && !hasSearch) {
      const isLoginPage =
        /accounts\.google\.com/i.test(url) ||
        Boolean(
          safeQuerySelector(
            this.doc,
            'input[type="password"], input[name="identifier"], form[action*="signin" i]',
          ),
        );
      if (isLoginPage) {
        return { authenticated: false, pageState: 'login' };
      }
      return { authenticated: false, pageState: 'loading' };
    }

    const threadMessages = this.engine.queryAll(
      GMAIL_SELECTORS.threadMessages,
      this.doc,
    ).elements;
    const threadSubject = this.engine.queryOne(
      GMAIL_SELECTORS.threadSubject,
      this.doc,
    );
    const threadRows = this.engine.queryAll(
      GMAIL_SELECTORS.threadRows,
      this.doc,
    ).elements;

    if (threadMessages.length > 0 || (threadSubject && threadRows.length === 0)) {
      return { authenticated: true, pageState: 'thread_view' };
    }

    return { authenticated: true, pageState: 'thread_list' };
  }

  diagnose(): SelectorHealthReport {
    const state = this.detectState();
    const visibleComposeDialogs = this.findVisibleComposeDialogs();
    const activeComposeDialog = visibleComposeDialogs[0] ?? null;

    const diagnostics: SelectorDiagnostic[] = [];
    const missingRequired: string[] = [];
    let fellBackToStructural = false;

    const recordDiagnosis = (
      spec: SelectorSpec,
      required: boolean,
      root: ParentNode,
    ): void => {
      const res = this.engine.diagnose([{ ...spec, required }], root);
      diagnostics.push(...res.diagnostics);
      missingRequired.push(...res.missingRequired);
      if (res.degraded && res.missingRequired.length === 0) {
        fellBackToStructural = true;
      }
    };

    const recordInactive = (key: string): void => {
      diagnostics.push({
        key,
        matched: false,
        tier: null,
        selector: null,
        count: 0,
      });
    };

    for (const spec of Object.values(GMAIL_SELECTORS)) {
      let required = Boolean(spec.required);
      if (state.pageState === 'login') {
        required = false;
      } else if (state.pageState === 'loading') {
        required = spec.key === 'mainRegion';
      } else if (state.pageState === 'thread_view') {
        required =
          spec.key === 'mainRegion' ||
          spec.key === 'searchInput' ||
          spec.key === 'composeButton' ||
          spec.key === 'threadSubject' ||
          spec.key === 'threadMessages';
      }

      if (spec.key === 'composeDialog') {
        if (visibleComposeDialogs.length === 0) {
          recordInactive(spec.key);
        } else {
          let matchedTier: SelectorTier | null = null;
          let matchedSelector: string | null = null;
          for (const candidate of spec.candidates) {
            const matches = safeQuerySelectorAll(
              this.doc,
              candidate.selector,
            ).filter(
              (el) => isElementVisible(el) && this.isComposeDialogElement(el),
            );
            if (matches.length > 0) {
              matchedTier = candidate.tier;
              matchedSelector = candidate.selector;
              break;
            }
          }
          diagnostics.push({
            key: spec.key,
            matched: true,
            tier: matchedTier ?? 'aria',
            selector: matchedSelector,
            count: visibleComposeDialogs.length,
          });
        }
        continue;
      }

      if (COMPOSE_SCOPED_KEYS.has(spec.key)) {
        if (activeComposeDialog) {
          recordDiagnosis(spec, false, activeComposeDialog);
        } else {
          recordInactive(spec.key);
        }
        continue;
      }

      if (THREAD_VIEW_ONLY_KEYS.has(spec.key)) {
        if (state.pageState === 'thread_view') {
          recordDiagnosis(spec, required, this.doc);
        } else {
          recordInactive(spec.key);
        }
        continue;
      }

      if (spec.key === 'threadRows' && state.pageState === 'thread_view') {
        recordInactive(spec.key);
        continue;
      }

      recordDiagnosis(spec, required, this.doc);
    }

    return {
      app: 'gmail',
      url: this.doc.location?.href ?? '',
      pageState: state.pageState,
      authenticated: state.authenticated,
      degraded: missingRequired.length > 0 || fellBackToStructural,
      diagnostics,
      missingRequired,
      timestamp: new Date().toISOString(),
    };
  }

  private extractThreadRowsWithElements(): Array<{
    row: Element;
    summary: GmailThreadSummary;
  }> {
    const match = this.engine.queryAll(GMAIL_SELECTORS.threadRows, this.doc);
    const rows = deduplicateNestedElements(match.elements);
    const results: Array<{ row: Element; summary: GmailThreadSummary }> = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      if (!row) {
        continue;
      }

      const rawThreadId =
        row.getAttribute('data-legacy-thread-id') ??
        row.getAttribute('data-thread-id') ??
        safeQuerySelector(row, '[data-legacy-thread-id]')?.getAttribute(
          'data-legacy-thread-id',
        ) ??
        safeQuerySelector(row, '[data-thread-id]')?.getAttribute(
          'data-thread-id',
        );
      const threadId = rawThreadId ? normalizeText(rawThreadId) : `row-${idx + 1}`;

      // Unread detection
      let unread = false;
      const dataUnread = row.getAttribute('data-unread');
      if (dataUnread === 'true') {
        unread = true;
      } else if (dataUnread === 'false') {
        unread = false;
      } else if (row.classList.contains('zE')) {
        unread = true;
      } else if (row.classList.contains('yO')) {
        unread = false;
      } else if (/\bunread\b/i.test(row.getAttribute('aria-label') ?? '')) {
        unread = true;
      } else if (
        safeQuerySelector(row, '[data-unread="true"], .zF, .bqe, b, strong')
      ) {
        unread = true;
      }

      // Starred detection (explicitly exclude "Not starred")
      const starCandidates = safeQuerySelectorAll(
        row,
        '[aria-label*="Star" i], [data-tooltip*="Star" i], span[title*="Star" i]',
      );
      const starred = starCandidates.some((el) => {
        const label = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('data-tooltip') ?? ''} ${el.getAttribute('title') ?? ''}`;
        return /\bstarred\b/i.test(label) && !/\bnot\s+starred\b/i.test(label);
      });

      // Senders
      const senderEls = [
        ...safeQuerySelectorAll(row, '[email]'),
        ...safeQuerySelectorAll(row, '.yX span[name], .yW span[name], .yX .zF, .yX .yP'),
      ];
      const senders: string[] = [];
      for (const el of senderEls) {
        const name = normalizeText(
          el.getAttribute('name') || el.textContent || el.getAttribute('email'),
        );
        if (name && !senders.includes(name)) {
          senders.push(name);
        }
      }

      // Subject
      let subject = '';
      const subjectCandidates = [
        safeQuerySelector(row, '.bog'),
        safeQuerySelector(row, '.bqe'),
        safeQuerySelector(row, '[data-thread-id]'),
        safeQuerySelector(row, '[data-legacy-thread-id]'),
      ];
      for (const el of subjectCandidates) {
        if (!el || el === row) {
          continue;
        }
        const text = normalizeText(el.textContent);
        if (text) {
          subject = text;
          break;
        }
      }

      // Snippet
      const snippetEl = safeQuerySelector(row, '.y2, [data-testid="snippet"]');
      const snippet = normalizeText(snippetEl?.textContent).replace(
        /^[\s\-–—]+/,
        '',
      );

      // Date
      let date = '';
      const dateEl =
        safeQuerySelector(row, 'td.xW span[title]') ??
        safeQuerySelector(row, 'td.xW') ??
        safeQuerySelectorAll(row, 'td[title], span[title]').find((el) => {
          const title = el.getAttribute('title') ?? '';
          if (/\bstar/i.test(title) || el.hasAttribute('email')) {
            return false;
          }
          return normalizeText(el.textContent || title).length > 0;
        }) ??
        null;
      if (dateEl) {
        date = normalizeText(dateEl.textContent || dateEl.getAttribute('title'));
      } else {
        const cells = safeQuerySelectorAll(row, 'td');
        for (let c = cells.length - 1; c >= 0; c--) {
          const cellText = normalizeText(cells[c]?.textContent);
          if (cellText && cellText !== subject && cellText !== snippet) {
            date = cellText;
            break;
          }
        }
      }

      // Attachment indicator
      const hasAttachment = Boolean(
        safeQuerySelector(
          row,
          '[aria-label*="attachment" i], [data-tooltip*="attachment" i], [title*="attachment" i], img[alt*="attachment" i], .brd',
        ),
      );

      // Labels
      const labelEls = safeQuerySelectorAll(row, '.av, [data-label]');
      const labels: string[] = [];
      for (const el of labelEls) {
        const lbl = normalizeText(
          el.getAttribute('data-label') || el.textContent,
        );
        if (lbl && !labels.includes(lbl)) {
          labels.push(lbl);
        }
      }

      results.push({
        row,
        summary: {
          threadId,
          index: idx,
          subject,
          senders,
          snippet,
          date,
          unread,
          starred,
          hasAttachment,
          labels,
        },
      });
    }

    return results;
  }

  async listThreads(opts?: {
    limit?: number;
    unreadOnly?: boolean;
    view?: GmailView;
  }): Promise<GmailThreadSummary[]> {
    const limit = opts?.limit ?? 20;
    const unreadOnly = Boolean(opts?.unreadOnly);

    if (opts?.view) {
      const targetHash = VIEW_HASH_MAP[opts.view];
      const win = this.doc.defaultView;
      if (win?.location && win.location.hash !== targetHash) {
        try {
          win.location.hash = targetHash;
          await delay(150);
        } catch {
          // Ignore hash assignment errors in restricted environments
        }
      }
    }

    let threads = this.extractThreadRowsWithElements().map(
      (entry) => entry.summary,
    );
    if (unreadOnly) {
      threads = threads.filter((thread) => thread.unread);
    }

    return threads.slice(0, Math.max(0, limit));
  }

  async search(
    query: string,
    opts?: { limit?: number },
  ): Promise<GmailThreadSummary[]> {
    const limit = opts?.limit ?? 20;
    const inputMatch = this.engine.queryOne<HTMLInputElement>(
      GMAIL_SELECTORS.searchInput,
      this.doc,
    );

    const getRowSignature = (): string =>
      this.extractThreadRowsWithElements()
        .map((entry) => `${entry.summary.threadId}:${entry.summary.subject}`)
        .join('|');
    const beforeState = this.detectState().pageState;
    const beforeSignature = getRowSignature();

    if (inputMatch) {
      setStandardInput(inputMatch.element, query);
      pressKey(inputMatch.element, 'Enter');
    }

    const win = this.doc.defaultView;
    const searchHash = `#search/${encodeURIComponent(query)}`;
    if (win?.location && win.location.hash !== searchHash) {
      try {
        win.location.hash = searchHash;
      } catch {
        // Ignore hash assignment errors
      }
    }

    if (!inputMatch && !win?.location) {
      throw new Error('Gmail search input not found');
    }

    await waitForCondition(
      () => {
        const currentState = this.detectState().pageState;
        const currentSignature = getRowSignature();
        if (
          currentSignature.length > 0 &&
          (currentSignature !== beforeSignature ||
            (beforeState === 'thread_view' && currentState === 'thread_list'))
        ) {
          return true;
        }
        return false;
      },
      { timeoutMs: 1200, root: this.doc },
    );

    return this.listThreads({ limit });
  }

  async openThread(opts: {
    threadId?: string;
    subjectContains?: string;
    index?: number;
  }): Promise<{ opened: boolean; threadId: string; subject: string }> {
    const entries = this.extractThreadRowsWithElements();
    let match: { row: Element; summary: GmailThreadSummary } | undefined;

    if (opts.threadId) {
      match = entries.find((entry) => entry.summary.threadId === opts.threadId);
    } else if (opts.subjectContains) {
      const needle = normalizeText(opts.subjectContains).toLowerCase();
      match = entries.find(
        (entry) =>
          entry.summary.subject.toLowerCase().includes(needle) ||
          entry.summary.snippet.toLowerCase().includes(needle),
      );
    } else if (typeof opts.index === 'number') {
      if (
        Number.isInteger(opts.index) &&
        opts.index >= 0 &&
        opts.index < entries.length
      ) {
        match = entries[opts.index];
      }
    } else {
      throw new Error('Provide threadId, subjectContains, or index to open a thread');
    }

    if (!match) {
      return {
        opened: false,
        threadId: opts.threadId ?? '',
        subject: opts.subjectContains ?? '',
      };
    }

    const clickTarget =
      safeQuerySelector(match.row, '.bog, .bqe, [data-thread-id]') ?? match.row;
    safeClick(clickTarget);

    const enteredThreadView = await waitForCondition(
      () => this.detectState().pageState === 'thread_view',
      { timeoutMs: 2000, root: this.doc },
    );

    if (!enteredThreadView) {
      return {
        opened: false,
        threadId: match.summary.threadId,
        subject: match.summary.subject,
      };
    }

    const subjectMatch = this.engine.queryOne(
      GMAIL_SELECTORS.threadSubject,
      this.doc,
    );
    const activeSubject = subjectMatch
      ? normalizeText(subjectMatch.element.textContent)
      : '';

    return {
      opened: true,
      threadId: match.summary.threadId,
      subject: activeSubject || match.summary.subject,
    };
  }

  async readThread(opts?: {
    expandCollapsed?: boolean;
    includeQuoted?: boolean;
  }): Promise<GmailThreadDetail> {
    const expandCollapsed = opts?.expandCollapsed !== false;
    const includeQuoted = Boolean(opts?.includeQuoted);

    if (expandCollapsed) {
      const initialMsgs = deduplicateNestedElements(
        this.engine.queryAll(GMAIL_SELECTORS.threadMessages, this.doc).elements,
      );
      let clickedAny = false;
      for (const item of initialMsgs) {
        // Never click triggers inside a message that already has a visible body
        if (findVisibleMessageBody(item)) {
          continue;
        }
        let collapsedTrigger: Element | null = null;
        if (
          item.getAttribute('aria-expanded') === 'false' ||
          item.classList.contains('kv') ||
          item.classList.contains('kQ')
        ) {
          collapsedTrigger = item;
        } else {
          collapsedTrigger =
            safeQuerySelector(item, '.kv, .kQ') ??
            Array.from(item.children).find(
              (child) =>
                child.getAttribute('aria-expanded') === 'false' &&
                child.tagName.toUpperCase() !== 'BUTTON' &&
                child.getAttribute('role') !== 'button',
            ) ??
            safeQuerySelector(item, '.gE, .ads > div:first-child') ??
            null;
        }
        if (collapsedTrigger) {
          safeClick(collapsedTrigger);
          clickedAny = true;
        }
      }
      if (clickedAny) {
        await delay(150);
      }
    }

    const subjectMatch = this.engine.queryOne(
      GMAIL_SELECTORS.threadSubject,
      this.doc,
    );
    const subject = subjectMatch
      ? normalizeText(subjectMatch.element.textContent)
      : '';

    const hashSegment = (this.doc.location?.hash ?? '')
      .replace(/^#/, '')
      .split('/')
      .filter(Boolean)
      .pop();

    const mainEl =
      this.engine.queryOne(GMAIL_SELECTORS.mainRegion, this.doc)?.element ??
      this.doc;

    const threadId = normalizeText(
      subjectMatch?.element.getAttribute('data-legacy-thread-id') ??
        subjectMatch?.element.getAttribute('data-thread-perm-id') ??
        safeQuerySelector(mainEl, '[data-legacy-thread-id]')?.getAttribute(
          'data-legacy-thread-id',
        ) ??
        hashSegment ??
        'current-thread',
    );

    const labelEls = safeQuerySelectorAll(
      mainEl,
      '.hN, [data-label], [aria-label^="Search for all messages with label" i]',
    );
    const labels: string[] = [];
    for (const el of labelEls) {
      const label = normalizeText(el.getAttribute('data-label') || el.textContent);
      if (label && !labels.includes(label)) {
        labels.push(label);
      }
    }

    const msgMatch = this.engine.queryAll(
      GMAIL_SELECTORS.threadMessages,
      this.doc,
    );
    const msgElements = deduplicateNestedElements(msgMatch.elements);
    const messages: GmailMessage[] = [];

    for (let idx = 0; idx < msgElements.length; idx++) {
      const item = msgElements[idx];
      if (!item) {
        continue;
      }

      const messageId = normalizeText(
        item.getAttribute('data-message-id') ??
          item.getAttribute('data-legacy-message-id') ??
          safeQuerySelector(item, '[data-message-id]')?.getAttribute(
            'data-message-id',
          ) ??
          `msg-${idx + 1}`,
      );

      const visibleBodyEl = findVisibleMessageBody(item);
      const bodyEl =
        visibleBodyEl ??
        safeQuerySelector(item, '.a3s') ??
        safeQuerySelector(item, '[data-message-body]') ??
        safeQuerySelector(item, '[data-testid="message-body"]');

      const isCollapsed =
        !visibleBodyEl &&
        (item.getAttribute('aria-expanded') === 'false' ||
          item.classList.contains('kv') ||
          item.classList.contains('kQ') ||
          Boolean(safeQuerySelector(item, '.kv, .kQ')));

      // Sender
      const senderEl =
        safeQuerySelector(item, '.gD[email]') ??
        safeQuerySelector(item, '.gD') ??
        safeQuerySelector(item, '[email]');
      const senderEmail = normalizeText(senderEl?.getAttribute('email'));
      const senderName = normalizeText(
        senderEl?.getAttribute('name') || senderEl?.textContent || senderEmail,
      );

      // Recipients (exclude body and sender)
      const recipientEls = [
        ...safeQuerySelectorAll(item, '.hb [email], .g2[email], .g2 [email]'),
        ...safeQuerySelectorAll(item, '[email]'),
      ];
      const recipients: string[] = [];
      for (const el of recipientEls) {
        if (el === senderEl) {
          continue;
        }
        if (bodyEl && bodyEl.contains(el)) {
          continue;
        }
        const addr = normalizeText(
          el.getAttribute('email') || el.getAttribute('name') || el.textContent,
        );
        if (addr && addr !== senderEmail && !recipients.includes(addr)) {
          recipients.push(addr);
        }
      }

      // Date
      const dateEl =
        safeQuerySelector(item, '.g3') ??
        safeQuerySelectorAll(item, 'span[title]').find(
          (el) =>
            el !== senderEl &&
            !el.hasAttribute('email') &&
            (!bodyEl || !bodyEl.contains(el)),
        ) ??
        null;
      const date = normalizeText(
        dateEl?.getAttribute('title') || dateEl?.textContent,
      );

      // Body text
      let bodyText = '';
      if (bodyEl) {
        const clone = bodyEl.cloneNode(true) as Element;
        if (!includeQuoted) {
          const quotedNodes = safeQuerySelectorAll(
            clone,
            '.gmail_quote, .gmail_extra, .gmail_quote_container, blockquote',
          );
          for (const q of quotedNodes) {
            q.remove();
          }
        }
        bodyText = normalizeMultilineText(extractCleanBodyText(clone));
      }

      // Attachments
      const attachmentEls = safeQuerySelectorAll(
        item,
        '.aV3, [download_url], [data-tooltip*="Download" i], [aria-label*="Attachment" i]',
      );
      const attachments: string[] = [];
      for (const el of attachmentEls) {
        const downloadUrl = el.getAttribute('download_url');
        let filename = '';
        if (downloadUrl) {
          // Gmail download_url format: "mime:filename:url"
          const parts = downloadUrl.split(':');
          if (parts.length >= 2 && parts[1]) {
            filename = normalizeText(decodeURIComponentSafe(parts[1]));
          }
        }
        if (!filename) {
          filename = normalizeText(
            el.textContent || el.getAttribute('aria-label'),
          );
        }
        if (filename && !attachments.includes(filename)) {
          attachments.push(filename);
        }
      }

      messages.push({
        messageId,
        senderName,
        senderEmail,
        recipients,
        date,
        bodyText,
        isCollapsed,
        attachments,
      });
    }

    return {
      threadId,
      subject,
      labels,
      messages,
    };
  }

  private async fillRecipientField(
    el: Element,
    rawRecipients: string,
  ): Promise<void> {
    const addresses = rawRecipients
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);

    if (addresses.length === 0) {
      return;
    }

    const isInput =
      el.tagName.toUpperCase() === 'INPUT' ||
      el.tagName.toUpperCase() === 'TEXTAREA';

    if (!isInput) {
      setRichTextInput(el as HTMLElement, addresses.join(', '), {
        mode: 'gmail',
        clearFirst: true,
      });
      pressKey(el, 'Enter');
      await delay(40);
      return;
    }

    const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
    if (addresses.length === 1) {
      setStandardInput(inputEl, addresses[0] ?? '');
      pressKey(inputEl, 'Enter');
      await delay(40);
      return;
    }

    // Enter first recipient; if Gmail converts it into a chip (clearing input),
    // continue one-by-one; otherwise populate the full comma-separated string.
    setStandardInput(inputEl, addresses[0] ?? '');
    pressKey(inputEl, 'Enter');
    await delay(40);

    if (inputEl.value.trim() === '') {
      for (let i = 1; i < addresses.length; i++) {
        setStandardInput(inputEl, addresses[i] ?? '');
        pressKey(inputEl, 'Enter');
        await delay(40);
      }
    } else {
      setStandardInput(inputEl, addresses.join(', '));
      pressKey(inputEl, 'Enter');
      await delay(40);
    }
  }

  private isComposeDialogElement(el: Element): boolean {
    const ariaLabel = el.getAttribute('aria-label') ?? '';
    if (/new\s+message/i.test(ariaLabel)) {
      return true;
    }
    return Boolean(
      safeQuerySelector(
        el,
        'input[name="subjectbox"], [aria-label*="New Message" i], div[aria-label*="Message Body" i]',
      ),
    );
  }

  private findVisibleComposeDialogs(): Element[] {
    const seen = new Set<Element>();
    const ordered: Element[] = [];
    for (const candidate of GMAIL_SELECTORS.composeDialog.candidates) {
      const matches = safeQuerySelectorAll(this.doc, candidate.selector);
      for (const el of matches) {
        if (
          !seen.has(el) &&
          isElementVisible(el) &&
          this.isComposeDialogElement(el)
        ) {
          seen.add(el);
          ordered.push(el);
        }
      }
    }
    // Fallback for Gmail docked compose layouts that omit role="dialog" on the outer wrapper
    if (ordered.length === 0) {
      const subjectInputs = safeQuerySelectorAll(
        this.doc,
        'input[name="subjectbox"]',
      );
      for (const subj of subjectInputs) {
        if (!isElementVisible(subj)) {
          continue;
        }
        const container =
          subj.closest('[role="dialog"], [role="region"], .M9, .nH.Hd') ??
          subj.closest('form')?.parentElement ??
          subj.closest('form');
        if (container && !seen.has(container) && isElementVisible(container)) {
          seen.add(container);
          ordered.push(container);
        }
      }
    }
    return ordered;
  }

  private isCleanComposeDialog(dialog: Element): boolean {
    const toMatch = this.engine.queryOne(GMAIL_SELECTORS.composeTo, dialog);
    const subjectMatch = this.engine.queryOne<HTMLInputElement>(
      GMAIL_SELECTORS.composeSubject,
      dialog,
    );
    const bodyMatch = this.engine.queryOne<HTMLElement>(
      GMAIL_SELECTORS.composeBody,
      dialog,
    );
    if (!toMatch && !subjectMatch && !bodyMatch) {
      return false;
    }

    if (toMatch) {
      const toEl = toMatch.element;
      const tag = toEl.tagName.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (normalizeText((toEl as HTMLInputElement).value).length > 0) {
          return false;
        }
      } else if (normalizeText(toEl.textContent).length > 0) {
        return false;
      }
    }

    // Reject dialogs with existing recipient chips or populated To values
    const existingToInputs = safeQuerySelectorAll<HTMLInputElement>(
      dialog,
      'input[name="to"]',
    );
    if (existingToInputs.some((inp) => normalizeText(inp.value).length > 0)) {
      return false;
    }
    const existingChips = safeQuerySelectorAll(
      dialog,
      '[data-hovercard-id], .vR, [role="listbox"] [role="option"]',
    );
    if (existingChips.some((chip) => isElementVisible(chip))) {
      return false;
    }

    return true;
  }

  private async revealOptionalRecipientField(
    dialog: Element,
    kind: 'cc' | 'bcc',
  ): Promise<Element | null> {
    const spec =
      kind === 'cc' ? GMAIL_SELECTORS.composeCc : GMAIL_SELECTORS.composeBcc;
    const findVisible = (): Element | null =>
      this.engine
        .queryAll(spec, dialog)
        .elements.find((el) => isElementVisible(el)) ?? null;

    const visibleExisting = findVisible();
    if (visibleExisting) {
      return visibleExisting;
    }

    const labelRe = kind === 'cc' ? /^cc$/i : /^bcc$/i;
    const triggerSelector =
      kind === 'cc'
        ? '[aria-label*="Add Cc" i], [data-tooltip*="Add Cc" i], [aria-label*="Cc recipients" i]'
        : '[aria-label*="Add Bcc" i], [data-tooltip*="Add Bcc" i], [aria-label*="Bcc recipients" i]';

    let trigger =
      safeQuerySelectorAll(dialog, triggerSelector).find((el) =>
        isElementVisible(el),
      ) ?? null;
    if (!trigger) {
      const links = safeQuerySelectorAll(
        dialog,
        'span[role="link"], button, [role="button"]',
      );
      trigger =
        links.find(
          (el) =>
            isElementVisible(el) && labelRe.test(normalizeText(el.textContent)),
        ) ?? null;
    }

    if (trigger) {
      safeClick(trigger);
      const revealed = await waitForCondition(findVisible, {
        timeoutMs: 1000,
        root: dialog,
      });
      if (revealed) {
        return revealed;
      }
    }

    return this.engine.queryOne(spec, dialog)?.element ?? null;
  }

  private async fillComposeDialog(opts: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
  }): Promise<{ ok: true; dialog: Element } | { ok: false; error: string }> {
    let dialog: Element | null = null;
    const composeBtn = this.engine.queryOne(
      GMAIL_SELECTORS.composeButton,
      this.doc,
    );

    if (composeBtn && isElementVisible(composeBtn.element)) {
      const existingVisibleComposeDialogs = new Set<Element>(
        this.findVisibleComposeDialogs(),
      );
      safeClick(composeBtn.element);
      dialog = await waitForCondition(
        () =>
          this.findVisibleComposeDialogs().find(
            (el) => !existingVisibleComposeDialogs.has(el),
          ) ?? null,
        { timeoutMs: 4000, root: this.doc },
      );
      if (!dialog) {
        return { ok: false, error: 'Gmail compose dialog did not open' };
      }
    } else {
      // Fallback only when composeButton is absent (e.g. compose-only test state):
      // never append recipients onto an existing populated dialog.
      dialog =
        this.findVisibleComposeDialogs().find((el) =>
          this.isCleanComposeDialog(el),
        ) ?? null;
      if (!dialog) {
        return { ok: false, error: 'Gmail compose button not found' };
      }
    }

    const toEl = await waitForCondition(
      () =>
        this.engine
          .queryAll(GMAIL_SELECTORS.composeTo, dialog)
          .elements.find((el) => isElementVisible(el)) ??
        this.engine.queryOne(GMAIL_SELECTORS.composeTo, dialog)?.element ??
        null,
      { timeoutMs: 1500, root: dialog },
    );
    if (!toEl) {
      return { ok: false, error: 'Gmail compose "To" field not found' };
    }
    await this.fillRecipientField(toEl, opts.to);

    if (opts.cc) {
      const ccEl = await this.revealOptionalRecipientField(dialog, 'cc');
      if (ccEl) {
        await this.fillRecipientField(ccEl, opts.cc);
      }
    }

    if (opts.bcc) {
      const bccEl = await this.revealOptionalRecipientField(dialog, 'bcc');
      if (bccEl) {
        await this.fillRecipientField(bccEl, opts.bcc);
      }
    }

    const subjectEl =
      this.engine
        .queryAll<HTMLInputElement>(GMAIL_SELECTORS.composeSubject, dialog)
        .elements.find((el) => isElementVisible(el)) ??
      this.engine.queryOne<HTMLInputElement>(
        GMAIL_SELECTORS.composeSubject,
        dialog,
      )?.element ??
      null;
    if (!subjectEl) {
      return { ok: false, error: 'Gmail compose "Subject" field not found' };
    }
    setStandardInput(subjectEl, opts.subject);

    const bodyEl =
      this.engine
        .queryAll<HTMLElement>(GMAIL_SELECTORS.composeBody, dialog)
        .elements.find((el) => isElementVisible(el)) ??
      this.engine.queryOne<HTMLElement>(GMAIL_SELECTORS.composeBody, dialog)
        ?.element ??
      null;
    if (!bodyEl) {
      return { ok: false, error: 'Gmail compose "Message Body" field not found' };
    }
    const inserted = setRichTextInput(bodyEl, opts.body, {
      mode: 'gmail',
      clearFirst: true,
    });
    if (!inserted) {
      return { ok: false, error: 'Failed to populate Gmail compose body' };
    }

    return { ok: true, dialog };
  }

  private findVisibleGmailErrorAlert(): string | null {
    const alertDialogs = safeQuerySelectorAll(this.doc, '[role="alertdialog"]');
    for (const el of alertDialogs) {
      if (isElementVisible(el)) {
        const text = normalizeText(el.textContent);
        if (text) {
          return text;
        }
      }
    }

    const alerts = safeQuerySelectorAll(this.doc, '[role="alert"]');
    for (const el of alerts) {
      if (!isElementVisible(el)) {
        continue;
      }
      const text = normalizeText(el.textContent);
      if (
        text &&
        !/\b(?:message\s+sent|sending|draft\s+saved|saving|undo|view\s+message)\b/i.test(
          text,
        )
      ) {
        return text;
      }
    }

    return null;
  }

  private hasMessageSentAlert(): boolean {
    const statusEls = safeQuerySelectorAll(
      this.doc,
      '[role="alert"], [role="status"]',
    );
    return statusEls.some(
      (el) =>
        isElementVisible(el) &&
        /\bmessage\s+sent\b/i.test(normalizeText(el.textContent)),
    );
  }

  async composeDraft(opts: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
  }): Promise<WriteOutcome> {
    const preview = `${opts.subject}: ${opts.body}`;
    const filled = await this.fillComposeDialog(opts);
    if (!filled.ok) {
      return {
        status: 'error',
        app: 'gmail',
        action: 'compose_draft',
        target: opts.to,
        preview,
        error: filled.error,
      };
    }

    return {
      status: 'drafted',
      app: 'gmail',
      action: 'compose_draft',
      target: opts.to,
      preview,
      details: 'Draft composed in Gmail (not sent).',
    };
  }

  async sendEmail(opts: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
  }): Promise<WriteOutcome> {
    const preview = `${opts.subject}: ${opts.body}`;
    const filled = await this.fillComposeDialog(opts);
    if (!filled.ok) {
      return {
        status: 'error',
        app: 'gmail',
        action: 'send_email',
        target: opts.to,
        preview,
        error: filled.error,
      };
    }

    const dialog = filled.dialog;
    const sendEl = await waitForCondition(
      () =>
        this.engine
          .queryAll(GMAIL_SELECTORS.composeSend, dialog)
          .elements.find((el) => isElementVisible(el)) ??
        this.engine.queryOne(GMAIL_SELECTORS.composeSend, dialog)?.element ??
        null,
      { timeoutMs: 1000, root: dialog },
    );
    if (!sendEl) {
      return {
        status: 'error',
        app: 'gmail',
        action: 'send_email',
        target: opts.to,
        preview,
        error: 'Gmail Send button not found in compose dialog',
      };
    }

    safeClick(sendEl);

    const verification = await waitForCondition<
      { outcome: 'sent' } | { outcome: 'error'; error: string }
    >(
      () => {
        if (!dialog.isConnected || !isElementVisible(dialog)) {
          return { outcome: 'sent' };
        }
        if (this.hasMessageSentAlert()) {
          return { outcome: 'sent' };
        }
        const errorAlert = this.findVisibleGmailErrorAlert();
        if (errorAlert) {
          return { outcome: 'error', error: errorAlert };
        }
        return false;
      },
      { timeoutMs: 1500, root: this.doc },
    );

    if (verification?.outcome === 'error') {
      return {
        status: 'error',
        app: 'gmail',
        action: 'send_email',
        target: opts.to,
        preview,
        error: `Gmail rejected send: ${verification.error}`,
      };
    }

    if (dialog.isConnected && isElementVisible(dialog)) {
      const trailingError = this.findVisibleGmailErrorAlert();
      if (trailingError) {
        return {
          status: 'error',
          app: 'gmail',
          action: 'send_email',
          target: opts.to,
          preview,
          error: `Gmail rejected send: ${trailingError}`,
        };
      }
    }

    return {
      status: 'sent',
      app: 'gmail',
      action: 'send_email',
      target: opts.to,
      preview,
      details: 'Email sent via Gmail compose dialog.',
    };
  }

  async replyThread(opts: {
    body: string;
    replyAll?: boolean;
    draftOnly?: boolean;
  }): Promise<WriteOutcome> {
    const action = opts.replyAll
      ? opts.draftOnly
        ? 'reply_all_draft'
        : 'reply_all'
      : opts.draftOnly
        ? 'reply_draft'
        : 'reply';

    const state = this.detectState();
    const subjectMatch = this.engine.queryOne(
      GMAIL_SELECTORS.threadSubject,
      this.doc,
    );
    const target =
      (subjectMatch ? normalizeText(subjectMatch.element.textContent) : '') ||
      'current thread';

    if (state.pageState !== 'thread_view') {
      return {
        status: 'error',
        app: 'gmail',
        action,
        target,
        preview: opts.body,
        error: 'No Gmail thread is currently open',
      };
    }

    const findLastVisibleReplyBody = (): HTMLElement | null => {
      const bodies = this.engine
        .queryAll<HTMLElement>(GMAIL_SELECTORS.replyBody, this.doc)
        .elements.filter((el) => isElementVisible(el));
      return bodies[bodies.length - 1] ?? null;
    };

    let replyBodyEl = findLastVisibleReplyBody();

    if (!replyBodyEl) {
      const btnSpec = opts.replyAll
        ? GMAIL_SELECTORS.replyAllButton
        : GMAIL_SELECTORS.replyButton;
      const visibleReplyBtns = this.engine
        .queryAll(btnSpec, this.doc)
        .elements.filter((el) => isElementVisible(el));
      const replyBtn = visibleReplyBtns[visibleReplyBtns.length - 1];
      if (!replyBtn) {
        return {
          status: 'error',
          app: 'gmail',
          action,
          target,
          preview: opts.body,
          error: opts.replyAll
            ? 'Gmail Reply All button not found'
            : 'Gmail Reply button not found',
        };
      }
      safeClick(replyBtn);
      replyBodyEl = await waitForCondition<HTMLElement>(
        findLastVisibleReplyBody,
        { timeoutMs: 2500, root: this.doc },
      );
    }

    if (!replyBodyEl) {
      return {
        status: 'error',
        app: 'gmail',
        action,
        target,
        preview: opts.body,
        error: 'Gmail reply composer did not open',
      };
    }

    const inserted = setRichTextInput(replyBodyEl, opts.body, {
      mode: 'gmail',
      clearFirst: true,
    });
    if (!inserted) {
      return {
        status: 'error',
        app: 'gmail',
        action,
        target,
        preview: opts.body,
        error: 'Failed to populate Gmail reply composer',
      };
    }

    if (opts.draftOnly) {
      return {
        status: 'drafted',
        app: 'gmail',
        action,
        target,
        preview: opts.body,
        details: 'Reply drafted in Gmail thread (not sent).',
      };
    }

    const sendEl = await waitForCondition(
      () => {
        const sendBtns = this.engine
          .queryAll(GMAIL_SELECTORS.replySend, this.doc)
          .elements.filter((el) => isElementVisible(el));
        return sendBtns[sendBtns.length - 1] ?? null;
      },
      { timeoutMs: 1000, root: this.doc },
    );
    if (!sendEl) {
      return {
        status: 'error',
        app: 'gmail',
        action,
        target,
        preview: opts.body,
        error: 'Gmail reply Send button not found',
      };
    }

    safeClick(sendEl);

    return {
      status: 'sent',
      app: 'gmail',
      action,
      target,
      preview: opts.body,
      details: opts.replyAll
        ? 'Reply All sent in Gmail thread.'
        : 'Reply sent in Gmail thread.',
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

      case 'gmail_list_threads': {
        const view =
          params['view'] === 'inbox' ||
          params['view'] === 'sent' ||
          params['view'] === 'drafts' ||
          params['view'] === 'starred' ||
          params['view'] === 'all'
            ? (params['view'] as GmailView)
            : undefined;
        return this.listThreads({
          limit: typeof params['limit'] === 'number' ? params['limit'] : undefined,
          unreadOnly:
            typeof params['unreadOnly'] === 'boolean'
              ? params['unreadOnly']
              : undefined,
          view,
        });
      }

      case 'gmail_search': {
        const query = typeof params['query'] === 'string' ? params['query'] : '';
        return this.search(query, {
          limit: typeof params['limit'] === 'number' ? params['limit'] : undefined,
        });
      }

      case 'gmail_open_thread':
        return this.openThread({
          threadId:
            typeof params['threadId'] === 'string'
              ? params['threadId']
              : undefined,
          subjectContains:
            typeof params['subjectContains'] === 'string'
              ? params['subjectContains']
              : undefined,
          index: typeof params['index'] === 'number' ? params['index'] : undefined,
        });

      case 'gmail_read_thread':
        return this.readThread({
          expandCollapsed:
            typeof params['expandCollapsed'] === 'boolean'
              ? params['expandCollapsed']
              : undefined,
          includeQuoted:
            typeof params['includeQuoted'] === 'boolean'
              ? params['includeQuoted']
              : undefined,
        });

      case 'gmail_compose_draft':
        return this.composeDraft({
          to: typeof params['to'] === 'string' ? params['to'] : '',
          subject:
            typeof params['subject'] === 'string' ? params['subject'] : '',
          body: typeof params['body'] === 'string' ? params['body'] : '',
          cc: typeof params['cc'] === 'string' ? params['cc'] : undefined,
          bcc: typeof params['bcc'] === 'string' ? params['bcc'] : undefined,
        });

      case 'gmail_send_email': {
        const emailOpts = {
          to: typeof params['to'] === 'string' ? params['to'] : '',
          subject:
            typeof params['subject'] === 'string' ? params['subject'] : '',
          body: typeof params['body'] === 'string' ? params['body'] : '',
          cc: typeof params['cc'] === 'string' ? params['cc'] : undefined,
          bcc: typeof params['bcc'] === 'string' ? params['bcc'] : undefined,
        };
        if (safetyMode === 'draft_only') {
          const drafted = await this.composeDraft(emailOpts);
          return {
            ...drafted,
            details:
              drafted.status === 'drafted'
                ? 'Safety mode "draft_only" enforced: saved as draft instead of sending.'
                : drafted.details,
          };
        }
        return this.sendEmail(emailOpts);
      }

      case 'gmail_reply_thread': {
        const body = typeof params['body'] === 'string' ? params['body'] : '';
        const replyAll = Boolean(params['replyAll']);
        const forcedDraft = safetyMode === 'draft_only';
        const draftOnly = forcedDraft ? true : Boolean(params['draftOnly']);
        const outcome = await this.replyThread({ body, replyAll, draftOnly });
        if (forcedDraft && outcome.status === 'drafted') {
          return {
            ...outcome,
            details:
              'Safety mode "draft_only" enforced: saved reply as draft instead of sending.',
          };
        }
        return outcome;
      }

      default:
        throw new Error(`GmailAdapter does not support tool: ${tool}`);
    }
  }
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
