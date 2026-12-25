import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import type {
  GmailThreadDetail,
  GmailThreadSummary,
  SelectorHealthReport,
  WhatsAppChatSummary,
  WhatsAppConversation,
  WriteOutcome,
} from '@message-browser/shared';
import { FIXTURES_DIR, runChromeScenario } from './chrome-runner.js';

const WA_PRIMARY = resolve(FIXTURES_DIR, 'whatsapp.html');
const WA_DEGRADED = resolve(FIXTURES_DIR, 'whatsapp-degraded.html');
const GMAIL_PRIMARY = resolve(FIXTURES_DIR, 'gmail.html');
const GMAIL_DEGRADED = resolve(FIXTURES_DIR, 'gmail-degraded.html');

describe('Headless Chrome E2E — WhatsAppAdapter', () => {
  test('primary fixture: state, healthy diagnose, list/search/open/read/draft/send & draft_only safety', async () => {
    interface WaPrimaryResult {
      state: { authenticated: boolean; pageState: string };
      health: SelectorHealthReport;
      allChats: WhatsAppChatSummary[];
      unreadChats: WhatsAppChatSummary[];
      searchResults: WhatsAppChatSummary[];
      aliceMessages: WhatsAppConversation;
      draftOutcome: WriteOutcome;
      composeAfterDraft: string;
      sentCountAfterDraft: number;
      draftOnlyOutcome: WriteOutcome;
      sentCountAfterDraftOnly: number;
      sendOutcome: WriteOutcome;
      composeAfterSend: string;
      sentMessages: Array<{ chatName: string; text: string }>;
      openBob: { opened: boolean; chatName: string };
      bobMessages: WhatsAppConversation;
    }

    const res = await runChromeScenario<WaPrimaryResult>(
      WA_PRIMARY,
      `
      const adapter = new adapters.WhatsAppAdapter(document);
      const state = adapter.detectState();
      const health = adapter.diagnose();
      const allChats = adapter.listChats();
      const unreadChats = adapter.listChats({ unreadOnly: true });
      const aliceMessages = await adapter.readMessages({ limit: 30 });

      // Draft must populate composer without sending
      const draftOutcome = await adapter.draftMessage({ text: 'Draft lunch reply' });
      const composeEl = document.querySelector('[data-testid="conversation-compose-box-input"]');
      const composeAfterDraft = (composeEl && composeEl.textContent || '').trim();
      const sentCountAfterDraft = window.__sentMessages.length;

      // executeTool with safetyMode: 'draft_only' must convert send -> draft
      const draftOnlyOutcome = await adapter.executeTool(
        'whatsapp_send_message',
        { text: 'Should become draft only' },
        'draft_only',
      );
      const sentCountAfterDraftOnly = window.__sentMessages.length;

      // Actual sendMessage sends & clears compose box
      const sendOutcome = await adapter.sendMessage({ text: 'Hello Alice from Chrome!' });
      const composeAfterSend = (composeEl && composeEl.textContent || '').trim();
      const sentMessages = window.__sentMessages.slice();

      // Search filters chats
      const searchResults = await adapter.searchChats('Project');

      // Clear search and open Bob Smith
      document.querySelector('[data-testid="search-clear"]').click();
      const openBob = await adapter.openChat({ chatName: 'Bob Smith' });
      const bobMessages = await adapter.readMessages({ limit: 10 });

      return {
        state,
        health,
        allChats,
        unreadChats,
        searchResults,
        aliceMessages,
        draftOutcome,
        composeAfterDraft,
        sentCountAfterDraft,
        draftOnlyOutcome,
        sentCountAfterDraftOnly,
        sendOutcome,
        composeAfterSend,
        sentMessages,
        openBob,
        bobMessages,
      };
      `,
    );

    // State & Diagnose
    expect(res.state).toEqual({ authenticated: true, pageState: 'chat_open' });
    expect(res.health.app).toBe('whatsapp');
    expect(res.health.authenticated).toBe(true);
    expect(res.health.degraded).toBe(false);
    expect(res.health.missingRequired).toEqual([]);

    // List chats (all & unreadOnly)
    expect(res.allChats).toHaveLength(4);
    expect(res.allChats[0]?.name).toBe('Alice Johnson');
    expect(res.allChats[0]?.unreadCount).toBe(2);

    const alpha = res.allChats.find((c) => c.name === 'Project Alpha');
    expect(alpha).toBeDefined();
    expect(alpha?.unreadCount).toBe(0);
    expect(alpha?.isGroup).toBe(true);
    expect(alpha?.isMuted).toBe(true);
    expect(alpha?.isPinned).toBe(true);

    expect(res.unreadChats.map((c) => c.name)).toEqual([
      'Alice Johnson',
      'Bob Smith',
    ]);

    // Read messages (RTL marks stripped, 12h/24h parsed, directions, quotes, media, reactions)
    expect(res.aliceMessages.chatName).toBe('Alice Johnson');
    expect(res.aliceMessages.messages).toHaveLength(4);

    const [mSys, mIn1, mOut, mMedia] = res.aliceMessages.messages;
    expect(mSys?.direction).toBe('system');
    expect(mSys?.text).toContain('end-to-end encrypted');

    expect(mIn1?.direction).toBe('in');
    expect(mIn1?.sender).toBe('Alice Johnson');
    expect(mIn1?.sender.includes('\u200e')).toBe(false);
    expect(mIn1?.timestamp).toBe('10:35 AM, 12/21/2026');
    expect(mIn1?.text).toBe('Hey! Did you review the architecture doc?');
    expect(mIn1?.reactions).toEqual(['👍']);

    expect(mOut?.direction).toBe('out');
    expect(mOut?.sender).toBe('You');
    expect(mOut?.timestamp).toBe('14:05, 21/12/2026');
    expect(mOut?.quotedText).toBe('Hey! Did you review the architecture doc?');
    expect(mOut?.text).toBe('Yes, looks super clean!');

    expect(mMedia?.direction).toBe('in');
    expect(mMedia?.mediaType).toBe('image');
    expect(mMedia?.text).toBe('Are we still on for lunch?');
    expect(mMedia?.reactions).toEqual(['🎉']);

    // Draft & draft_only safety
    expect(res.draftOutcome.status).toBe('drafted');
    expect(res.composeAfterDraft).toBe('Draft lunch reply');
    expect(res.sentCountAfterDraft).toBe(0);

    expect(res.draftOnlyOutcome.status).toBe('drafted');
    expect(res.draftOnlyOutcome.details).toContain('draft_only');
    expect(res.sentCountAfterDraftOnly).toBe(0);

    // Send
    expect(res.sendOutcome.status).toBe('sent');
    expect(res.composeAfterSend).toBe('');
    expect(res.sentMessages).toHaveLength(1);
    expect(res.sentMessages[0]?.chatName).toBe('Alice Johnson');
    expect(res.sentMessages[0]?.text).toBe('Hello Alice from Chrome!');

    // Search & Open
    expect(res.searchResults.map((c) => c.name)).toEqual(['Project Alpha']);
    expect(res.openBob).toEqual({ opened: true, chatName: 'Bob Smith' });
    expect(res.bobMessages.chatName).toBe('Bob Smith');
    expect(res.bobMessages.messages[0]?.text).toBe('Sent over the Q4 numbers.');
  }, 30_000);

  test('degraded fixture: diagnose reports degraded=true with fallback tiers while list/read/send still succeed', async () => {
    interface WaDegradedResult {
      health: SelectorHealthReport;
      chats: WhatsAppChatSummary[];
      conversation: WhatsAppConversation;
      sendOutcome: WriteOutcome;
      sentMessages: Array<{ chatName: string; text: string }>;
    }

    const res = await runChromeScenario<WaDegradedResult>(
      WA_DEGRADED,
      `
      const adapter = new adapters.WhatsAppAdapter(document);
      const health = adapter.diagnose();
      const chats = adapter.listChats();
      const conversation = await adapter.readMessages({ limit: 10 });
      const sendOutcome = await adapter.sendMessage({ text: 'Sent via fallback!' });
      return {
        health,
        chats,
        conversation,
        sendOutcome,
        sentMessages: window.__sentMessages.slice(),
      };
      `,
    );

    expect(res.health.authenticated).toBe(true);
    expect(res.health.pageState).toBe('chat_open');
    expect(res.health.degraded).toBe(true);
    expect(res.health.missingRequired).toEqual([]);

    const tierByKey = Object.fromEntries(
      res.health.diagnostics.map((d) => [d.key, d.tier]),
    );
    expect(tierByKey['appLoaded']).toBe('structural');
    expect(tierByKey['chatRows']).toBe('aria');
    expect(tierByKey['searchBox']).toBe('structural');
    expect(tierByKey['conversationPanel']).toBe('structural');
    expect(tierByKey['conversationHeader']).toBe('structural');
    expect(tierByKey['messageRows']).toBe('aria');
    expect(tierByKey['composeBox']).toBe('structural');
    expect(tierByKey['sendButton']).toBe('aria');

    expect(res.chats).toHaveLength(2);
    expect(res.chats[0]?.name).toBe('Alice Johnson');
    expect(res.chats[0]?.unreadCount).toBe(2);

    expect(res.conversation.chatName).toBe('Alice Johnson');
    expect(res.conversation.messages).toHaveLength(2);
    expect(res.conversation.messages[0]?.text).toBe(
      'Message parsed via ARIA row fallback.',
    );

    expect(res.sendOutcome.status).toBe('sent');
    expect(res.sentMessages).toEqual([
      { chatName: 'Alice Johnson', text: 'Sent via fallback!' },
    ]);
  }, 30_000);

  test('regression hardening: searchChats clears filter, 1:1 colon preview is not group, and failed send returns error', async () => {
    interface WaHardeningResult {
      searchResults: WhatsAppChatSummary[];
      afterSearchChats: WhatsAppChatSummary[];
      keepFilterChats: WhatsAppChatSummary[];
      afterColonUpdateChats: WhatsAppChatSummary[];
      colonOneToOneIsGroup: boolean | undefined;
      explicitSenderGroupIsGroup: boolean | undefined;
      failedSendOutcome: WriteOutcome;
    }

    const res = await runChromeScenario<WaHardeningResult>(
      WA_PRIMARY,
      `
      const adapter = new adapters.WhatsAppAdapter(document);

      // 1. searchChats clears sidebar search afterward so listChats() returns all 4 chats
      const searchResults = await adapter.searchChats('Project');
      const afterSearchChats = adapter.listChats();

      // Also verify keepFilter: true preserves the filter
      await adapter.searchChats('Project', { keepFilter: true });
      const keepFilterChats = adapter.listChats();
      document.querySelector('[data-testid="search-clear"]').click();

      // 2. isGroup must be false for a 1:1 chat whose last message contains a colon
      const bobRow = document.querySelector('[data-id="chat-bob"]');
      const bobPreview = bobRow && bobRow.querySelector('[data-testid="last-msg-status"]');
      if (bobPreview) {
        bobPreview.setAttribute('title', 'Reminder: call at 5');
        bobPreview.textContent = 'Reminder: call at 5';
      }

      // Add a synthetic group chat row with NO group icon, only explicit sender span + ":" sibling
      const chatList = document.querySelector('[data-testid="chat-list"]');
      const groupRow = document.createElement('div');
      groupRow.setAttribute('data-testid', 'cell-frame-container');
      groupRow.setAttribute('role', 'listitem');
      groupRow.setAttribute('data-id', 'chat-span-group');
      groupRow.innerHTML =
        '<div data-testid="cell-frame-title"><span title="Design Sync">Design Sync</span></div>' +
        '<div data-testid="cell-frame-secondary">11:00 AM</div>' +
        '<div><span dir="auto">Maya</span><span>:</span> <span data-testid="last-msg-status">New mocks up</span></div>';
      chatList.appendChild(groupRow);

      const afterColonUpdateChats = adapter.listChats();
      const bobSummary = afterColonUpdateChats.find((c) => c.name === 'Bob Smith');
      const spanGroupSummary = afterColonUpdateChats.find((c) => c.name === 'Design Sync');

      // 3. sendMessage must return status: 'error' if clicking Send fails to clear compose / add msg
      const origSendBtn = document.getElementById('wa-send-btn');
      if (origSendBtn && origSendBtn.parentNode) {
        const brokenSendBtn = origSendBtn.cloneNode(true);
        origSendBtn.parentNode.replaceChild(brokenSendBtn, origSendBtn);
      }
      const failedSendOutcome = await adapter.sendMessage({
        text: 'This message will not actually send',
      });

      return {
        searchResults,
        afterSearchChats,
        keepFilterChats,
        afterColonUpdateChats,
        colonOneToOneIsGroup: bobSummary ? bobSummary.isGroup : undefined,
        explicitSenderGroupIsGroup: spanGroupSummary ? spanGroupSummary.isGroup : undefined,
        failedSendOutcome,
      };
      `,
      { virtualTimeBudgetMs: 10_000 },
    );

    expect(res.searchResults.map((c) => c.name)).toEqual(['Project Alpha']);
    expect(res.afterSearchChats).toHaveLength(4);
    expect(res.keepFilterChats).toHaveLength(1);
    expect(res.colonOneToOneIsGroup).toBe(false);
    expect(res.explicitSenderGroupIsGroup).toBe(true);
    expect(res.failedSendOutcome.status).toBe('error');
    expect(res.failedSendOutcome.error).toContain('compose box did not clear');
  }, 30_000);

  test('live-DOM regressions: native <input> searchBox outside #side and Archived folder row filtered from listChats', async () => {
    interface WaLiveRegressionResult {
      health: SelectorHealthReport;
      initialChats: WhatsAppChatSummary[];
      searchResults: WhatsAppChatSummary[];
      searchValueAfterSearch: string;
      afterSearchChats: WhatsAppChatSummary[];
    }

    const res = await runChromeScenario<WaLiveRegressionResult>(
      WA_PRIMARY,
      `
      const adapter = new adapters.WhatsAppAdapter(document);

      // 1. Replace #side Lexical search box + clear button with a native <input> outside #side
      const oldSearchBar = document.querySelector('#side .search-bar');
      if (oldSearchBar) oldSearchBar.remove();

      const appEl = document.getElementById('app');
      const nativeSearch = document.createElement('input');
      nativeSearch.type = 'text';
      nativeSearch.setAttribute('aria-label', 'Search or start a new chat');
      appEl.parentNode.insertBefore(nativeSearch, appEl);

      const chatList = document.querySelector('[data-testid="chat-list"]');
      const originalRows = Array.from(chatList.children);

      // 2. Inject Archived & Locked chats utility folder rows + a real chat with empty preview
      const archivedIconRow = document.createElement('div');
      archivedIconRow.setAttribute('data-testid', 'cell-frame-container');
      archivedIconRow.innerHTML =
        '<span data-icon="archived"></span>' +
        '<div data-testid="cell-frame-title"><span title="Archived">Archived</span></div>' +
        '<div><span dir="auto">3</span></div>';

      const archivedPlainRow = document.createElement('div');
      archivedPlainRow.setAttribute('data-testid', 'cell-frame-container');
      archivedPlainRow.innerHTML =
        '<div data-testid="cell-frame-title"><span title="Archived">Archived</span></div>';

      const lockedRow = document.createElement('div');
      lockedRow.setAttribute('data-testid', 'cell-frame-container');
      lockedRow.innerHTML =
        '<div data-testid="cell-frame-title"><span title="Locked chats">Locked chats</span></div>';

      const emptyPreviewRealChat = document.createElement('div');
      emptyPreviewRealChat.setAttribute('data-testid', 'cell-frame-container');
      emptyPreviewRealChat.setAttribute('data-id', 'chat-empty-preview');
      emptyPreviewRealChat.innerHTML =
        '<div data-testid="cell-frame-title"><span title="New Contact">New Contact</span></div>';

      const allInjectedAndOriginal = [
        archivedIconRow,
        archivedPlainRow,
        lockedRow,
        ...originalRows,
        emptyPreviewRealChat,
      ];

      function renderFiltered(query) {
        chatList.innerHTML = '';
        const q = (query || '').trim().toLowerCase();
        for (const row of allInjectedAndOriginal) {
          const text = (row.textContent || '').toLowerCase();
          if (!q || text.includes(q)) {
            chatList.appendChild(row);
          }
        }
      }

      nativeSearch.addEventListener('input', () => {
        renderFiltered(nativeSearch.value);
      });

      renderFiltered('');

      const health = adapter.diagnose();
      const initialChats = adapter.listChats();
      const searchResults = await adapter.searchChats('Project');
      const searchValueAfterSearch = nativeSearch.value;
      const afterSearchChats = adapter.listChats();

      return {
        health,
        initialChats,
        searchResults,
        searchValueAfterSearch,
        afterSearchChats,
      };
      `,
      { virtualTimeBudgetMs: 8000 },
    );

    expect(res.health.degraded).toBe(false);
    expect(res.health.missingRequired).toEqual([]);
    const searchDiag = res.health.diagnostics.find((d) => d.key === 'searchBox');
    expect(searchDiag?.matched).toBe(true);
    expect(searchDiag?.tier).toBe('aria');

    // Archived & Locked chats folder rows must be skipped; real empty-preview chat stays
    const initialNames = res.initialChats.map((c) => c.name);
    expect(initialNames).not.toContain('Archived');
    expect(initialNames).not.toContain('Locked chats');
    expect(initialNames).toContain('New Contact');
    expect(res.initialChats).toHaveLength(5);

    // Native <input> search works and clears after searchChats()
    expect(res.searchResults.map((c) => c.name)).toEqual(['Project Alpha']);
    expect(res.searchValueAfterSearch).toBe('');
    expect(res.afterSearchChats).toHaveLength(5);
    expect(res.afterSearchChats.map((c) => c.name)).not.toContain('Archived');
  }, 30_000);

  test('regression: multi-line Lexical compose clears leftover draft and never duplicates via paste fallback', async () => {
    interface MultiLineNoDupeResult {
      draftOutcome: WriteOutcome;
      composeText: string;
      pasteCount: number;
      lineOneOccurrences: number;
    }

    const res = await runChromeScenario<MultiLineNoDupeResult>(
      WA_PRIMARY,
      `
      const composeEl = document.querySelector('[data-testid="conversation-compose-box-input"]');
      composeEl.innerHTML = '<p>Old leftover draft</p>';

      let pasteCount = 0;
      composeEl.addEventListener('paste', (ev) => {
        pasteCount++;
        const pasted = ev.clipboardData ? ev.clipboardData.getData('text/plain') : '';
        if (pasted) {
          const p = document.createElement('p');
          p.textContent = pasted;
          composeEl.appendChild(p);
        }
      });

      const adapter = new adapters.WhatsAppAdapter(document);
      const multiLine = 'Line one header\\n\\nLink: https://example.com\\nLine three closing';
      const draftOutcome = await adapter.draftMessage({ text: multiLine });
      const composeText = composeEl.textContent || '';
      const lineOneOccurrences = composeText.split('Line one header').length - 1;

      return {
        draftOutcome,
        composeText,
        pasteCount,
        lineOneOccurrences,
      };
      `,
    );

    expect(res.draftOutcome.status).toBe('drafted');
    expect(res.composeText).not.toContain('Old leftover draft');
    expect(res.composeText).toContain('Line one header');
    expect(res.composeText).toContain('https://example.com');
    expect(res.composeText).toContain('Line three closing');
    expect(res.lineOneOccurrences).toBe(1);
    expect(res.pasteCount).toBe(0);
  }, 30_000);
});

describe('Headless Chrome E2E — GmailAdapter', () => {
  test('primary fixture: state, diagnose, list/search/open/read (expand + quotes + attachments), compose/send/reply & draft_only safety', async () => {
    interface GmailPrimaryResult {
      listState: { authenticated: boolean; pageState: string };
      listHealth: SelectorHealthReport;
      allThreads: GmailThreadSummary[];
      unreadThreads: GmailThreadSummary[];
      searchResults: GmailThreadSummary[];
      openBySubject: { opened: boolean; threadId: string; subject: string };
      openById: { opened: boolean; threadId: string; subject: string };
      threadState: { authenticated: boolean; pageState: string };
      threadHealth: SelectorHealthReport;
      readNoQuotes: GmailThreadDetail;
      readWithQuotes: GmailThreadDetail;
      replyDraftOutcome: WriteOutcome;
      replyDraftOnlyModeOutcome: WriteOutcome;
      replyAllSentOutcome: WriteOutcome;
      composeDraftOutcome: WriteOutcome;
      composeDialogOpenAfterDraft: boolean;
      sendDraftOnlyModeOutcome: WriteOutcome;
      sendEmailOutcome: WriteOutcome;
      composeDialogOpenAfterSend: boolean;
      sentEmails: Array<Record<string, unknown>>;
    }

    const res = await runChromeScenario<GmailPrimaryResult>(
      GMAIL_PRIMARY,
      `
      const adapter = new adapters.GmailAdapter(document);
      const listState = adapter.detectState();
      const listHealth = adapter.diagnose();
      const allThreads = await adapter.listThreads();
      const unreadThreads = await adapter.listThreads({ unreadOnly: true });

      // Search filters rows
      const searchResults = await adapter.search('Invoice');
      const openBySubject = await adapter.openThread({ subjectContains: 'Invoice' });

      // Reset search back to all threads & open thread-1001 by ID
      await adapter.search('');
      const openById = await adapter.openThread({ threadId: 'thread-1001' });
      const threadState = adapter.detectState();
      const threadHealth = adapter.diagnose();

      // Read thread: expand collapsed message, strip .gmail_quote first, then include it
      const readNoQuotes = await adapter.readThread({
        expandCollapsed: true,
        includeQuoted: false,
      });
      const readWithQuotes = await adapter.readThread({
        expandCollapsed: true,
        includeQuoted: true,
      });

      // Reply draft (explicit draftOnly)
      const replyDraftOutcome = await adapter.replyThread({
        body: 'Draft reply body',
        replyAll: false,
        draftOnly: true,
      });

      // Reply forced to draft via executeTool safetyMode: 'draft_only'
      const replyDraftOnlyModeOutcome = await adapter.executeTool(
        'gmail_reply_thread',
        { body: 'Blocked send reply', replyAll: false, draftOnly: false },
        'draft_only',
      );

      // Discard open inline draft so replyAll opens a fresh Reply All composer
      const inlineHost = document.getElementById('inline-reply-host');
      if (inlineHost) inlineHost.innerHTML = '';

      // Reply All actual send
      const replyAllSentOutcome = await adapter.replyThread({
        body: 'Looks great everyone!',
        replyAll: true,
        draftOnly: false,
      });

      // Compose draft
      const composeDraftOutcome = await adapter.composeDraft({
        to: 'alice@example.com',
        cc: 'bob@example.com',
        subject: 'Draft Follow-up',
        body: 'Draft body text',
      });
      const composeDialogOpenAfterDraft = Boolean(document.querySelector('[role="dialog"]'));

      // executeTool gmail_send_email with draft_only must stay drafted
      const sendDraftOnlyModeOutcome = await adapter.executeTool(
        'gmail_send_email',
        {
          to: 'alice@example.com',
          subject: 'Forced Draft Subject',
          body: 'Forced Draft Body',
        },
        'draft_only',
      );

      // Actual sendEmail
      const sendEmailOutcome = await adapter.sendEmail({
        to: 'alice@example.com',
        cc: 'bob@example.com',
        bcc: 'carol@example.com',
        subject: 'Live Launch Update',
        body: 'We are ready to launch!',
      });
      const composeDialogOpenAfterSend = Boolean(document.querySelector('[role="dialog"]'));

      return {
        listState,
        listHealth,
        allThreads,
        unreadThreads,
        searchResults,
        openBySubject,
        openById,
        threadState,
        threadHealth,
        readNoQuotes,
        readWithQuotes,
        replyDraftOutcome,
        replyDraftOnlyModeOutcome,
        replyAllSentOutcome,
        composeDraftOutcome,
        composeDialogOpenAfterDraft,
        sendDraftOnlyModeOutcome,
        sendEmailOutcome,
        composeDialogOpenAfterSend,
        sentEmails: window.__sentEmails.slice(),
      };
      `,
    );

    // State & Diagnose
    expect(res.listState).toEqual({
      authenticated: true,
      pageState: 'thread_list',
    });
    expect(res.listHealth.degraded).toBe(false);
    expect(res.listHealth.missingRequired).toEqual([]);

    // List threads
    expect(res.allThreads).toHaveLength(4);
    expect(res.allThreads[0]?.threadId).toBe('thread-1001');
    expect(res.allThreads[0]?.unread).toBe(true);
    expect(res.allThreads[0]?.starred).toBe(true);
    expect(res.allThreads[0]?.hasAttachment).toBe(true);
    expect(res.allThreads[0]?.labels).toEqual(['Work', 'Priority']);

    expect(res.allThreads[1]?.threadId).toBe('thread-1002');
    expect(res.allThreads[1]?.unread).toBe(false);
    expect(res.allThreads[1]?.starred).toBe(false);
    expect(res.allThreads[1]?.senders).toEqual(['Bob Smith', 'Carol Lee']);

    expect(res.unreadThreads.map((t) => t.threadId)).toEqual([
      'thread-1001',
      'thread-1003',
    ]);

    // Search & Open
    expect(res.searchResults.map((t) => t.threadId)).toEqual(['thread-1002']);
    expect(res.openBySubject).toEqual({
      opened: true,
      threadId: 'thread-1002',
      subject: 'Invoice #4092 Approved',
    });

    expect(res.openById).toEqual({
      opened: true,
      threadId: 'thread-1001',
      subject: 'Q4 Roadmap & Launch Plan',
    });
    expect(res.threadState).toEqual({
      authenticated: true,
      pageState: 'thread_view',
    });
    expect(res.threadHealth.degraded).toBe(false);

    // Read thread: collapsed expanded, quotes stripped vs included, attachments extracted
    expect(res.readNoQuotes.threadId).toBe('thread-1001');
    expect(res.readNoQuotes.messages).toHaveLength(2);
    expect(res.readNoQuotes.messages[0]?.isCollapsed).toBe(false);
    expect(res.readNoQuotes.messages[0]?.bodyText).toContain(
      'kicking off the Q4 roadmap discussion',
    );
    expect(res.readNoQuotes.messages[1]?.bodyText).toContain(
      'Attached is the final slide deck for Friday.',
    );
    expect(res.readNoQuotes.messages[1]?.bodyText).not.toContain(
      'Earlier quoted history here.',
    );
    expect(res.readNoQuotes.messages[1]?.attachments).toEqual([
      'Q4-Roadmap-2026.pdf',
    ]);

    expect(res.readWithQuotes.messages[1]?.bodyText).toContain(
      'Earlier quoted history here.',
    );

    // Reply draft, draft_only safety, and Reply All send
    expect(res.replyDraftOutcome.status).toBe('drafted');
    expect(res.replyDraftOnlyModeOutcome.status).toBe('drafted');
    expect(res.replyDraftOnlyModeOutcome.details).toContain('draft_only');
    expect(res.replyAllSentOutcome.status).toBe('sent');

    // Compose draft, draft_only safety, and sendEmail
    expect(res.composeDraftOutcome.status).toBe('drafted');
    expect(res.composeDialogOpenAfterDraft).toBe(true);
    expect(res.sendDraftOnlyModeOutcome.status).toBe('drafted');
    expect(res.sendDraftOnlyModeOutcome.details).toContain('draft_only');
    expect(res.sendEmailOutcome.status).toBe('sent');
    expect(res.composeDialogOpenAfterSend).toBe(false);

    // Only the 2 real sends (replyAll + sendEmail) were recorded
    expect(res.sentEmails).toHaveLength(2);
    expect(res.sentEmails[0]).toEqual({
      type: 'reply',
      replyAll: true,
      threadId: 'thread-1001',
      subject: 'Q4 Roadmap & Launch Plan',
      body: 'Looks great everyone!',
    });
    expect(res.sentEmails[1]).toEqual({
      type: 'compose',
      to: 'alice@example.com',
      cc: 'bob@example.com',
      bcc: 'carol@example.com',
      subject: 'Live Launch Update',
      body: 'We are ready to launch!',
    });
  }, 30_000);

  test('degraded fixture: diagnose reports degraded=true while list/open/read still succeed via structural fallbacks', async () => {
    interface GmailDegradedResult {
      listHealth: SelectorHealthReport;
      threads: GmailThreadSummary[];
      opened: { opened: boolean; threadId: string; subject: string };
      threadHealth: SelectorHealthReport;
      detail: GmailThreadDetail;
    }

    const res = await runChromeScenario<GmailDegradedResult>(
      GMAIL_DEGRADED,
      `
      const adapter = new adapters.GmailAdapter(document);
      const listHealth = adapter.diagnose();
      const threads = await adapter.listThreads();
      const opened = await adapter.openThread({ subjectContains: 'Budget' });
      const threadHealth = adapter.diagnose();
      const detail = await adapter.readThread({ includeQuoted: false });
      return { listHealth, threads, opened, threadHealth, detail };
      `,
    );

    expect(res.listHealth.authenticated).toBe(true);
    expect(res.listHealth.pageState).toBe('thread_list');
    expect(res.listHealth.degraded).toBe(true);
    expect(res.listHealth.missingRequired).toEqual([]);

    const listTiers = Object.fromEntries(
      res.listHealth.diagnostics.map((d) => [d.key, d.tier]),
    );
    expect(listTiers['searchInput']).toBe('structural');
    expect(listTiers['composeButton']).toBe('structural');
    expect(listTiers['threadRows']).toBe('structural');

    expect(res.threads).toHaveLength(2);
    expect(res.threads[0]?.subject).toBe('Degraded Mode Budget Review');
    expect(res.threads[0]?.unread).toBe(true);
    expect(res.threads[1]?.unread).toBe(false);

    expect(res.opened.opened).toBe(true);
    expect(res.threadHealth.pageState).toBe('thread_view');
    expect(res.threadHealth.degraded).toBe(true);

    const threadTiers = Object.fromEntries(
      res.threadHealth.diagnostics.map((d) => [d.key, d.tier]),
    );
    expect(threadTiers['threadSubject']).toBe('structural');
    expect(threadTiers['threadMessages']).toBe('structural');

    expect(res.detail.subject).toBe('Degraded Mode Budget Review');
    expect(res.detail.messages).toHaveLength(1);
    expect(res.detail.messages[0]?.bodyText).toContain(
      'uses data-message-body instead of .a3s',
    );
    expect(res.detail.messages[0]?.bodyText).not.toContain(
      'Quoted text stripped',
    );
  }, 30_000);

  test('regression hardening: 0-based index, last visible Reply button, readThread skips Show details, and composeDraft opens fresh dialog', async () => {
    interface GmailHardeningResult {
      indices: number[];
      openNegIndex: { opened: boolean; threadId: string; subject: string };
      openZero: { opened: boolean; threadId: string; subject: string };
      openOne: { opened: boolean; threadId: string; subject: string };
      readDetail: GmailThreadDetail;
      showDetailsClicks: number;
      clickedReplyPositions: string[];
      replyOutcome: WriteOutcome;
      draft1Outcome: WriteOutcome;
      draft2Outcome: WriteOutcome;
      dialogSnapshots: Array<{ to: string; subject: string; body: string }>;
    }

    const res = await runChromeScenario<GmailHardeningResult>(
      GMAIL_PRIMARY,
      `
      const adapter = new adapters.GmailAdapter(document);

      // 1. Verify 0-based index on listThreads & openThread({ index })
      const threads = await adapter.listThreads();
      const indices = threads.map((t) => t.index);

      const openNegIndex = await adapter.openThread({ index: -1 });
      const openZero = await adapter.openThread({ index: 0 });

      await adapter.search('');
      const openOne = await adapter.openThread({ index: 1 });

      // 2. Open thread-1001 and verify readThread expands collapsed msg without clicking Show details
      await adapter.search('');
      await adapter.openThread({ threadId: 'thread-1001' });

      let showDetailsClicks = 0;
      const expandedMsg = document.querySelector('[data-message-id="msg-1001-2"]');
      if (expandedMsg) {
        const showDetailsBtn = document.createElement('button');
        showDetailsBtn.type = 'button';
        showDetailsBtn.setAttribute('aria-label', 'Show details');
        showDetailsBtn.setAttribute('aria-expanded', 'false');
        showDetailsBtn.textContent = 'Show details';
        showDetailsBtn.addEventListener('click', () => {
          showDetailsClicks += 1;
        });
        expandedMsg.insertBefore(showDetailsBtn, expandedMsg.firstChild);
      }

      const readDetail = await adapter.readThread({
        expandCollapsed: true,
        includeQuoted: false,
      });

      // 3. Inject an earlier visible Reply button and a trailing hidden Reply button;
      //    replyThread must click the LAST visible Reply button.
      const clickedReplyPositions = [];
      const firstMsg = document.querySelector('[data-message-id="msg-1001-1"]');
      const existingReplyBtn = document.querySelector(
        '[role="main"] [role="button"][aria-label="Reply"]',
      );

      if (firstMsg) {
        const earlierReply = document.createElement('div');
        earlierReply.setAttribute('role', 'button');
        earlierReply.setAttribute('aria-label', 'Reply');
        earlierReply.setAttribute('data-tooltip', 'Reply');
        earlierReply.textContent = 'Reply';
        earlierReply.addEventListener('click', () => {
          clickedReplyPositions.push('first');
        });
        firstMsg.appendChild(earlierReply);
      }

      if (existingReplyBtn) {
        existingReplyBtn.addEventListener('click', () => {
          clickedReplyPositions.push('last');
        });

        const hiddenReply = document.createElement('div');
        hiddenReply.setAttribute('role', 'button');
        hiddenReply.setAttribute('aria-label', 'Reply');
        hiddenReply.setAttribute('data-tooltip', 'Reply');
        hiddenReply.style.display = 'none';
        hiddenReply.textContent = 'Reply';
        hiddenReply.addEventListener('click', () => {
          clickedReplyPositions.push('hidden');
        });
        existingReplyBtn.parentNode.appendChild(hiddenReply);
      }

      const replyOutcome = await adapter.replyThread({
        body: 'Reply to latest message',
        replyAll: false,
        draftOnly: true,
      });

      // 4. Multi-dialog compose: composeDraft must open a fresh dialog instead of
      //    appending recipients into an already-open draft.
      const portal = document.getElementById('compose-portal');
      const origComposeBtn = document.getElementById('gmail-compose-btn');
      if (origComposeBtn && origComposeBtn.parentNode && portal) {
        const multiComposeBtn = origComposeBtn.cloneNode(true);
        origComposeBtn.parentNode.replaceChild(multiComposeBtn, origComposeBtn);
        multiComposeBtn.addEventListener('click', () => {
          const dialog = document.createElement('div');
          dialog.setAttribute('role', 'dialog');
          dialog.setAttribute('aria-label', 'New Message');
          dialog.innerHTML =
            '<input type="text" aria-label="To" name="to" />' +
            '<input type="text" aria-label="Subject" name="subjectbox" />' +
            '<div role="textbox" aria-label="Message Body" contenteditable="true"></div>' +
            '<div role="button" aria-label="Send" data-tooltip="Send">Send</div>';
          portal.appendChild(dialog);
        });
      }

      const draft1Outcome = await adapter.composeDraft({
        to: 'first@example.com',
        subject: 'First Draft',
        body: 'First body text',
      });
      const draft2Outcome = await adapter.composeDraft({
        to: 'second@example.com',
        subject: 'Second Draft',
        body: 'Second body text',
      });

      const dialogSnapshots = Array.from(
        document.querySelectorAll('#compose-portal [role="dialog"]'),
      ).map((d) => ({
        to: (d.querySelector('input[name="to"]') || {}).value || '',
        subject: (d.querySelector('input[name="subjectbox"]') || {}).value || '',
        body: ((d.querySelector('[contenteditable="true"]') || {}).textContent || '').trim(),
      }));

      return {
        indices,
        openNegIndex,
        openZero,
        openOne,
        readDetail,
        showDetailsClicks,
        clickedReplyPositions,
        replyOutcome,
        draft1Outcome,
        draft2Outcome,
        dialogSnapshots,
      };
      `,
      { virtualTimeBudgetMs: 8000 },
    );

    // 0-based index
    expect(res.indices).toEqual([0, 1, 2, 3]);
    expect(res.openNegIndex.opened).toBe(false);
    expect(res.openZero).toEqual({
      opened: true,
      threadId: 'thread-1001',
      subject: 'Q4 Roadmap & Launch Plan',
    });
    expect(res.openOne).toEqual({
      opened: true,
      threadId: 'thread-1002',
      subject: 'Invoice #4092 Approved',
    });

    // readThread expands collapsed message 1 but NEVER clicks Show details in expanded message 2
    expect(res.readDetail.messages[0]?.isCollapsed).toBe(false);
    expect(res.readDetail.messages[0]?.bodyText).toContain(
      'kicking off the Q4 roadmap discussion',
    );
    expect(res.showDetailsClicks).toBe(0);

    // replyThread clicks ONLY the last visible Reply button
    expect(res.clickedReplyPositions).toEqual(['last']);
    expect(res.replyOutcome.status).toBe('drafted');

    // composeDraft opens fresh dialogs without appending into existing draft
    expect(res.draft1Outcome.status).toBe('drafted');
    expect(res.draft2Outcome.status).toBe('drafted');
    expect(res.dialogSnapshots).toEqual([
      {
        to: 'first@example.com',
        subject: 'First Draft',
        body: 'First body text',
      },
      {
        to: 'second@example.com',
        subject: 'Second Draft',
        body: 'Second body text',
      },
    ]);
  }, 30_000);

  test('live-DOM regressions: thread_list diagnose() is healthy despite non-compose dialog, search combobox, list h2, and .T-I-KE compose button', async () => {
    interface GmailLiveRegressionResult {
      listState: { authenticated: boolean; pageState: string };
      listHealth: SelectorHealthReport;
      openComposeHealth: SelectorHealthReport;
    }

    const res = await runChromeScenario<GmailLiveRegressionResult>(
      GMAIL_PRIMARY,
      `
      const adapter = new adapters.GmailAdapter(document);

      // 1. Live Gmail compose button has role="button" + .T-I-KE, without gh="cm" or aria-label
      const composeBtn = document.getElementById('gmail-compose-btn');
      composeBtn.removeAttribute('gh');
      composeBtn.removeAttribute('aria-label');
      composeBtn.className = 'T-I T-I-KE L3';

      // 2. Live Gmail search bar input carries role="combobox"
      const searchInput = document.querySelector('form[role="search"] input[name="q"]');
      searchInput.setAttribute('role', 'combobox');

      // 3. List view contains an <h2> inside [role="main"] (e.g. tab/section heading)
      const mainEl = document.getElementById('gmail-main');
      const listH2 = document.createElement('h2');
      listH2.textContent = 'Primary';
      mainEl.insertBefore(listH2, mainEl.firstChild);

      // 4. Non-compose visible [role="dialog"] + hidden compose dialog exist in DOM
      const nonComposeDialog = document.createElement('div');
      nonComposeDialog.setAttribute('role', 'dialog');
      nonComposeDialog.setAttribute('aria-label', 'Keyboard shortcuts');
      nonComposeDialog.innerHTML = '<input role="combobox" aria-label="Search shortcuts" />';
      document.body.appendChild(nonComposeDialog);

      const hiddenCompose = document.createElement('div');
      hiddenCompose.setAttribute('role', 'dialog');
      hiddenCompose.setAttribute('aria-label', 'New Message');
      hiddenCompose.style.display = 'none';
      hiddenCompose.innerHTML = '<input name="subjectbox" /><input name="to" />';
      document.body.appendChild(hiddenCompose);

      const listState = adapter.detectState();
      const listHealth = adapter.diagnose();

      // 5. Open a real visible compose dialog and verify compose selectors diagnose scoped inside it
      composeBtn.click();
      const openComposeHealth = adapter.diagnose();

      return { listState, listHealth, openComposeHealth };
      `,
    );

    expect(res.listState).toEqual({
      authenticated: true,
      pageState: 'thread_list',
    });
    expect(res.listHealth.degraded).toBe(false);
    expect(res.listHealth.missingRequired).toEqual([]);

    const listByKey = Object.fromEntries(
      res.listHealth.diagnostics.map((d) => [d.key, d]),
    );
    expect(listByKey['composeButton']?.matched).toBe(true);
    expect(listByKey['composeButton']?.tier).toBe('aria');
    expect(listByKey['threadSubject']?.matched).toBe(false);
    expect(listByKey['threadSubject']?.tier).toBeNull();
    expect(listByKey['composeDialog']?.matched).toBe(false);
    expect(listByKey['composeTo']?.matched).toBe(false);

    // Once real compose dialog is open, compose selectors match cleanly inside it
    expect(res.openComposeHealth.degraded).toBe(false);
    const composeByKey = Object.fromEntries(
      res.openComposeHealth.diagnostics.map((d) => [d.key, d]),
    );
    expect(composeByKey['composeDialog']?.matched).toBe(true);
    expect(composeByKey['composeDialog']?.count).toBe(1);
    expect(composeByKey['composeTo']?.matched).toBe(true);
    expect(composeByKey['composeSubject']?.matched).toBe(true);
    expect(composeByKey['composeBody']?.matched).toBe(true);
    expect(composeByKey['composeSend']?.matched).toBe(true);
  }, 30_000);
});
