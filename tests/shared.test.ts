import { describe, expect, test } from 'bun:test';
import {
  PROTOCOL_VERSION,
  TOOL_DEFINITIONS,
  TOOL_NAMES,
  buildFreeAiRelayPrompt,
  estimateTokens,
  formatToolResult,
  getToolApp,
  getToolDefinition,
  isToolName,
  parseWireMessage,
  toolRequiresApproval,
  validateToolParams,
  type GmailThreadDetail,
  type GmailThreadSummary,
  type SelectorHealthReport,
  type TabInfo,
  type ToolName,
  type WhatsAppChatSummary,
  type WhatsAppConversation,
  type WriteOutcome,
} from '@message-browser/shared';

describe('@message-browser/shared — tools registry', () => {
  test('defines exactly 15 tools with valid JSON schemas', () => {
    expect(TOOL_DEFINITIONS).toHaveLength(15);
    expect(TOOL_NAMES).toHaveLength(15);

    const seen = new Set<string>();
    const validPropTypes = new Set([
      'string',
      'number',
      'integer',
      'boolean',
      'array',
      'object',
    ]);

    for (const def of TOOL_DEFINITIONS) {
      expect(seen.has(def.name)).toBe(false);
      seen.add(def.name);

      expect(def.description.trim().length).toBeGreaterThan(10);
      expect(def.inputSchema.type).toBe('object');
      expect(typeof def.inputSchema.properties).toBe('object');
      expect(def.inputSchema.additionalProperties).toBe(false);

      for (const [propName, propSchema] of Object.entries(
        def.inputSchema.properties,
      )) {
        expect(propName.length).toBeGreaterThan(0);
        expect(validPropTypes.has(propSchema.type)).toBe(true);
      }

      if (def.inputSchema.required) {
        for (const reqKey of def.inputSchema.required) {
          expect(def.inputSchema.properties[reqKey]).toBeDefined();
        }
      }

      expect(getToolDefinition(def.name)).toBe(def);
    }
  });

  test('isToolName validates known vs unknown tool names', () => {
    for (const name of TOOL_NAMES) {
      expect(isToolName(name)).toBe(true);
    }
    expect(isToolName('')).toBe(false);
    expect(isToolName('slack_send_message')).toBe(false);
    expect(isToolName('whatsapp_delete_all')).toBe(false);
    expect(isToolName('LIST_TABS')).toBe(false);
  });

  test('getToolApp maps tools to whatsapp, gmail, or null', () => {
    expect(getToolApp('list_tabs')).toBeNull();
    expect(getToolApp('diagnose_dom')).toBeNull();
    expect(getToolApp('whatsapp_list_chats')).toBe('whatsapp');
    expect(getToolApp('whatsapp_send_message')).toBe('whatsapp');
    expect(getToolApp('gmail_list_threads')).toBe('gmail');
    expect(getToolApp('gmail_reply_thread')).toBe('gmail');
  });

  test('toolRequiresApproval enforces send-only approval and gmail_reply_thread draftOnly override', () => {
    expect(toolRequiresApproval('list_tabs')).toBe(false);
    expect(toolRequiresApproval('diagnose_dom')).toBe(false);
    expect(toolRequiresApproval('whatsapp_list_chats')).toBe(false);
    expect(toolRequiresApproval('whatsapp_draft_message')).toBe(false);
    expect(toolRequiresApproval('gmail_compose_draft')).toBe(false);

    expect(toolRequiresApproval('whatsapp_send_message')).toBe(true);
    expect(toolRequiresApproval('gmail_send_email')).toBe(true);

    expect(toolRequiresApproval('gmail_reply_thread')).toBe(true);
    expect(
      toolRequiresApproval('gmail_reply_thread', {
        body: 'Hi',
        draftOnly: false,
      }),
    ).toBe(true);
    expect(
      toolRequiresApproval('gmail_reply_thread', {
        body: 'Hi',
        draftOnly: true,
      }),
    ).toBe(false);
  });

  test('validateToolParams accepts valid payloads across tools', () => {
    const validCases: Array<{ tool: ToolName; params: Record<string, unknown> }> =
      [
        { tool: 'list_tabs', params: {} },
        { tool: 'diagnose_dom', params: {} },
        { tool: 'diagnose_dom', params: { app: 'whatsapp', tabId: 12 } },
        { tool: 'diagnose_dom', params: { app: 'gmail' } },
        {
          tool: 'whatsapp_list_chats',
          params: { limit: 1, unreadOnly: true, format: 'compact' },
        },
        {
          tool: 'whatsapp_list_chats',
          params: { limit: 100, unreadOnly: false, format: 'json' },
        },
        {
          tool: 'whatsapp_search_chats',
          params: { query: 'Alice', limit: 15, format: 'compact' },
        },
        {
          tool: 'whatsapp_open_chat',
          params: { chatName: 'Alice Johnson', tabId: 5 },
        },
        {
          tool: 'whatsapp_read_messages',
          params: { chatName: 'Alice Johnson', limit: 200, format: 'json' },
        },
        {
          tool: 'whatsapp_draft_message',
          params: { text: 'On my way!', chatName: 'Alice Johnson' },
        },
        {
          tool: 'whatsapp_send_message',
          params: { text: 'Hello!', tabId: 1 },
        },
        {
          tool: 'gmail_list_threads',
          params: { limit: 20, unreadOnly: true, view: 'inbox', format: 'compact' },
        },
        {
          tool: 'gmail_search',
          params: { query: 'from:alice is:unread', limit: 50 },
        },
        {
          tool: 'gmail_open_thread',
          params: { index: 0 },
        },
        {
          tool: 'gmail_read_thread',
          params: { expandCollapsed: true, includeQuoted: false, format: 'json' },
        },
        {
          tool: 'gmail_compose_draft',
          params: {
            to: 'alice@example.com',
            subject: 'Hello',
            body: 'Body text',
            cc: 'bob@example.com',
          },
        },
        {
          tool: 'gmail_send_email',
          params: {
            to: 'alice@example.com',
            subject: 'Update',
            body: 'Ready to ship.',
          },
        },
        {
          tool: 'gmail_reply_thread',
          params: { body: 'Sounds good!', replyAll: true, draftOnly: false },
        },
      ];

    for (const c of validCases) {
      expect(validateToolParams(c.tool, c.params)).toEqual({ ok: true });
    }
  });

  test('validateToolParams rejects missing required params and empty/whitespace-only required strings', () => {
    const missingCases: Array<{
      tool: ToolName;
      params: Record<string, unknown>;
      expectedKey: string;
    }> = [
      { tool: 'whatsapp_search_chats', params: {}, expectedKey: 'query' },
      { tool: 'whatsapp_draft_message', params: {}, expectedKey: 'text' },
      {
        tool: 'whatsapp_send_message',
        params: { text: null },
        expectedKey: 'text',
      },
      { tool: 'gmail_search', params: {}, expectedKey: 'query' },
      {
        tool: 'gmail_compose_draft',
        params: { subject: 'Hi', body: 'Hello' },
        expectedKey: 'to',
      },
      {
        tool: 'gmail_compose_draft',
        params: { to: 'a@b.com', body: 'Hello' },
        expectedKey: 'subject',
      },
      {
        tool: 'gmail_compose_draft',
        params: { to: 'a@b.com', subject: 'Hi' },
        expectedKey: 'body',
      },
      {
        tool: 'gmail_send_email',
        params: { to: 'a@b.com', subject: 'Hi' },
        expectedKey: 'body',
      },
      { tool: 'gmail_reply_thread', params: {}, expectedKey: 'body' },
    ];

    for (const c of missingCases) {
      const res = validateToolParams(c.tool, c.params);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain(c.expectedKey);
      }
    }

    const blankCases: Array<{
      tool: ToolName;
      params: Record<string, unknown>;
      expectedKey: string;
    }> = [
      {
        tool: 'whatsapp_draft_message',
        params: { text: '' },
        expectedKey: 'text',
      },
      {
        tool: 'whatsapp_send_message',
        params: { text: '   \t\n  ' },
        expectedKey: 'text',
      },
      {
        tool: 'whatsapp_search_chats',
        params: { query: '   ' },
        expectedKey: 'query',
      },
      { tool: 'gmail_search', params: { query: '\n\t' }, expectedKey: 'query' },
      {
        tool: 'gmail_compose_draft',
        params: { to: '  ', subject: 'Hi', body: 'Hello' },
        expectedKey: 'to',
      },
      {
        tool: 'gmail_compose_draft',
        params: { to: 'a@b.com', subject: '  ', body: 'Hello' },
        expectedKey: 'subject',
      },
      {
        tool: 'gmail_send_email',
        params: { to: 'a@b.com', subject: 'Hi', body: '' },
        expectedKey: 'body',
      },
      {
        tool: 'gmail_reply_thread',
        params: { body: '   ' },
        expectedKey: 'body',
      },
    ];

    for (const c of blankCases) {
      const res = validateToolParams(c.tool, c.params);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain(c.expectedKey);
        expect(res.error).toContain('non-empty string');
      }
    }
  });

  test('validateToolParams rejects wrong primitive types, enum mismatches, and out-of-bounds numbers', () => {
    // Non-object top-level params
    expect(
      validateToolParams('list_tabs', null as unknown as Record<string, unknown>)
        .ok,
    ).toBe(false);
    expect(
      validateToolParams('list_tabs', [] as unknown as Record<string, unknown>)
        .ok,
    ).toBe(false);

    // Wrong primitive types
    const wrongTypes: Array<{
      tool: ToolName;
      params: Record<string, unknown>;
      expectedMsg: string;
    }> = [
      {
        tool: 'whatsapp_draft_message',
        params: { text: 12345 },
        expectedMsg: 'expected string',
      },
      {
        tool: 'whatsapp_open_chat',
        params: { chatName: true },
        expectedMsg: 'expected string',
      },
      {
        tool: 'whatsapp_list_chats',
        params: { limit: '10' },
        expectedMsg: 'expected integer',
      },
      {
        tool: 'whatsapp_list_chats',
        params: { limit: 10.5 },
        expectedMsg: 'expected integer',
      },
      {
        tool: 'whatsapp_list_chats',
        params: { tabId: '77' },
        expectedMsg: 'expected integer',
      },
      {
        tool: 'whatsapp_list_chats',
        params: { unreadOnly: 'true' },
        expectedMsg: 'expected boolean',
      },
      {
        tool: 'gmail_reply_thread',
        params: { body: 'Hi', replyAll: 'yes' },
        expectedMsg: 'expected boolean',
      },
    ];

    for (const c of wrongTypes) {
      const res = validateToolParams(c.tool, c.params);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain(c.expectedMsg);
      }
    }

    // Enum mismatches
    const badView = validateToolParams('gmail_list_threads', {
      view: 'invalid',
    });
    expect(badView.ok).toBe(false);
    if (!badView.ok) {
      expect(badView.error).toContain('expected one of');
    }

    const badFormat = validateToolParams('whatsapp_list_chats', {
      format: 'xml',
    });
    expect(badFormat.ok).toBe(false);
    if (!badFormat.ok) {
      expect(badFormat.error).toContain('expected one of');
    }

    const badApp = validateToolParams('diagnose_dom', { app: 'slack' });
    expect(badApp.ok).toBe(false);
    if (!badApp.ok) {
      expect(badApp.error).toContain('expected one of');
    }

    // Numeric bounds
    const zeroLimit = validateToolParams('whatsapp_list_chats', { limit: 0 });
    expect(zeroLimit.ok).toBe(false);
    if (!zeroLimit.ok) {
      expect(zeroLimit.error).toContain('>= 1');
    }

    const highLimit = validateToolParams('gmail_list_threads', { limit: 101 });
    expect(highLimit.ok).toBe(false);
    if (!highLimit.ok) {
      expect(highLimit.error).toContain('<= 100');
    }

    const highReadLimit = validateToolParams('whatsapp_read_messages', {
      limit: 201,
    });
    expect(highReadLimit.ok).toBe(false);
    if (!highReadLimit.ok) {
      expect(highReadLimit.error).toContain('<= 200');
    }

    const negIndex = validateToolParams('gmail_open_thread', { index: -1 });
    expect(negIndex.ok).toBe(false);
    if (!negIndex.ok) {
      expect(negIndex.error).toContain('>= 0');
    }
  });
});

describe('@message-browser/shared — parseWireMessage', () => {
  const sampleTab: TabInfo = {
    tabId: 101,
    app: 'whatsapp',
    url: 'https://web.whatsapp.com/',
    title: 'WhatsApp',
    active: true,
    paused: false,
    authenticated: true,
    pageState: 'chat_open',
  };

  test('parses every valid BridgeToExtension and ExtensionToBridge message type', () => {
    const validMessages: unknown[] = [
      { type: 'welcome', version: PROTOCOL_VERSION, serverTime: 1700000000 },
      { type: 'ping', id: 'p-1', timestamp: 1700000001 },
      {
        type: 'tool_request',
        requestId: 'req-1',
        tool: 'whatsapp_list_chats',
        params: { limit: 10 },
      },
      { type: 'list_tabs_request', requestId: 'req-2' },
      { type: 'cancel_request', requestId: 'req-3', reason: 'timeout' },
      {
        type: 'hello',
        version: PROTOCOL_VERSION,
        extensionVersion: '0.1.0',
        tabs: [sampleTab],
        safetyMode: 'require_approval',
        paused: false,
      },
      { type: 'pong', id: 'p-1', timestamp: 1700000002 },
      { type: 'tabs_updated', tabs: [sampleTab] },
      {
        type: 'status_updated',
        safetyMode: 'draft_only',
        paused: true,
        pendingApprovals: 2,
      },
      {
        type: 'tool_response',
        requestId: 'req-1',
        ok: true,
        data: [],
        text: 'WhatsApp Chats (0)',
      },
      {
        type: 'tool_response',
        requestId: 'req-4',
        ok: false,
        error: 'Tab paused',
        code: 'TAB_PAUSED',
      },
      {
        type: 'list_tabs_response',
        requestId: 'req-2',
        tabs: [sampleTab],
      },
      {
        type: 'approval_pending',
        requestId: 'req-5',
        approval: {
          id: 'appr-1',
          tool: 'whatsapp_send_message',
          app: 'whatsapp',
          tabId: 101,
          target: 'Alice',
          preview: 'Hello!',
          params: { chatName: 'Alice', text: 'Hello!' },
          createdAt: 1700000003,
        },
      },
    ];

    for (const msg of validMessages) {
      const parsed = parseWireMessage(JSON.stringify(msg));
      expect(parsed).not.toBeNull();
      expect(parsed?.type).toBe((msg as { type: string }).type);
    }
  });

  test('rejects malformed, unknown, or schema-violating messages', () => {
    const invalidInputs = [
      '',
      '{not-json',
      'null',
      '[]',
      '42',
      JSON.stringify({}),
      JSON.stringify({ type: 'unknown_type' }),
      JSON.stringify({ type: 'welcome', version: '1.0' }), // missing serverTime
      JSON.stringify({ type: 'ping' }), // missing timestamp
      JSON.stringify({
        type: 'tool_request',
        requestId: 'r1',
        tool: 'nonexistent_tool',
        params: {},
      }),
      JSON.stringify({
        type: 'tool_request',
        requestId: 'r1',
        tool: 'list_tabs',
        params: ['array-not-object'],
      }),
      JSON.stringify({
        type: 'hello',
        version: '1.0',
        tabs: [],
        safetyMode: 'yolo_mode',
        paused: false,
      }),
      JSON.stringify({
        type: 'status_updated',
        safetyMode: 'auto_send',
        paused: false,
      }), // missing pendingApprovals
      JSON.stringify({
        type: 'tool_response',
        requestId: 'r1',
        ok: false,
      }), // missing error string
      JSON.stringify({
        type: 'approval_pending',
        requestId: 'r1',
        approval: { noId: true },
      }),
    ];

    for (const raw of invalidInputs) {
      expect(parseWireMessage(raw)).toBeNull();
    }
  });
});

describe('@message-browser/shared — formatToolResult & token efficiency', () => {
  const chats: WhatsAppChatSummary[] = [
    {
      id: 'chat-alice',
      name: 'Alice Johnson',
      lastMessage: 'Are we still on for lunch?',
      timestamp: '10:42 AM',
      unreadCount: 2,
      isMuted: false,
      isGroup: false,
      isPinned: false,
      selected: true,
    },
    {
      id: 'chat-alpha',
      name: 'Project Alpha',
      lastMessage: 'David: Shipped the v2 build!',
      timestamp: '9:15 AM',
      unreadCount: 0,
      isMuted: true,
      isGroup: true,
      isPinned: true,
      selected: false,
    },
    {
      id: 'chat-bob',
      name: 'Bob Smith',
      lastMessage: 'Sent over the Q4 numbers.',
      timestamp: 'Yesterday',
      unreadCount: 1,
      isMuted: false,
      isGroup: false,
      isPinned: false,
      selected: false,
    },
  ];

  const conversation: WhatsAppConversation = {
    chatName: 'Alice Johnson',
    subtitle: 'online',
    isGroup: false,
    totalVisible: 4,
    hasMoreAbove: true,
    messages: [
      {
        id: 'sys-1',
        sender: 'System',
        timestamp: '',
        direction: 'system',
        text: 'Messages and calls are end-to-end encrypted.',
      },
      {
        id: 'm1',
        sender: 'Alice Johnson',
        timestamp: '10:35 AM',
        direction: 'in',
        text: 'Hey! Did you review the architecture doc?',
        reactions: ['👍'],
      },
      {
        id: 'm2',
        sender: 'You',
        timestamp: '10:40 AM',
        direction: 'out',
        text: 'Yes, looks super clean!',
        quotedText: 'Hey! Did you review the architecture doc?',
      },
      {
        id: 'm3',
        sender: 'Alice Johnson',
        timestamp: '10:42 AM',
        direction: 'in',
        text: 'Are we still on for lunch?',
        mediaType: 'image',
      },
    ],
  };

  const gmailThreads: GmailThreadSummary[] = [
    {
      threadId: 'thread-1001',
      index: 0,
      subject: 'Q4 Roadmap & Launch Plan',
      senders: ['Alice Johnson'],
      snippet: 'Attached is the final slide deck for Friday',
      date: '10:15 AM',
      unread: true,
      starred: true,
      hasAttachment: true,
      labels: ['Work', 'Priority'],
    },
    {
      threadId: 'thread-1002',
      index: 1,
      subject: 'Invoice #4092 Approved',
      senders: ['Bob Smith', 'Carol Lee'],
      snippet: 'Finance signed off on the Q4 vendor invoice',
      date: 'Dec 20',
      unread: false,
      starred: false,
      hasAttachment: false,
      labels: ['Finance'],
    },
  ];

  const gmailDetail: GmailThreadDetail = {
    threadId: 'thread-1001',
    subject: 'Q4 Roadmap & Launch Plan',
    labels: ['Work', 'Priority'],
    messages: [
      {
        messageId: 'msg-1',
        senderName: 'Bob Smith',
        senderEmail: 'bob@example.com',
        recipients: ['alice@example.com', 'me@example.com'],
        date: 'Dec 20, 2026',
        bodyText: 'Kicking off the Q4 roadmap discussion.',
        isCollapsed: false,
        attachments: [],
      },
      {
        messageId: 'msg-2',
        senderName: 'Alice Johnson',
        senderEmail: 'alice@example.com',
        recipients: ['me@example.com'],
        date: 'Dec 21, 2026',
        bodyText: 'Attached is the final slide deck for Friday.',
        isCollapsed: false,
        attachments: ['Q4-Roadmap-2026.pdf'],
      },
    ],
  };

  const healthReport: SelectorHealthReport = {
    app: 'whatsapp',
    url: 'https://web.whatsapp.com/',
    pageState: 'chat_open',
    authenticated: true,
    degraded: false,
    missingRequired: [],
    timestamp: '2026-12-21T10:00:00.000Z',
    diagnostics: [
      {
        key: 'appLoaded',
        matched: true,
        tier: 'data',
        selector: '[data-testid="chat-list"]',
        count: 1,
      },
      {
        key: 'qrCode',
        matched: false,
        tier: null,
        selector: null,
        count: 0,
      },
    ],
  };

  const tabs: TabInfo[] = [
    {
      tabId: 12,
      app: 'whatsapp',
      url: 'https://web.whatsapp.com/',
      title: 'WhatsApp',
      active: true,
      paused: false,
      authenticated: true,
      pageState: 'chat_open',
    },
    {
      tabId: 15,
      app: 'gmail',
      url: 'https://mail.google.com/mail/u/0/#inbox',
      title: 'Inbox - Gmail',
      active: false,
      paused: true,
      authenticated: true,
      pageState: 'thread_list',
    },
  ];

  const writeOutcome: WriteOutcome = {
    status: 'drafted',
    app: 'gmail',
    action: 'compose_draft',
    target: 'alice@example.com',
    preview: 'Subject: Hello world',
    details: 'Draft composed in Gmail (not sent).',
  };

  test('formats all structured payloads in compact and json modes with significant token savings', () => {
    const cases: Array<{
      tool: ToolName;
      data: unknown;
      expectedSubstrings: string[];
      assertTokenSavings: boolean;
    }> = [
      {
        tool: 'whatsapp_list_chats',
        data: chats,
        expectedSubstrings: [
          'WhatsApp Chats (3):',
          '[2 unread]',
          '[OPEN]',
          '[PIN]',
          '[GROUP]',
          '[MUTED]',
          'Alice Johnson',
        ],
        assertTokenSavings: true,
      },
      {
        tool: 'whatsapp_read_messages',
        data: conversation,
        expectedSubstrings: [
          'WhatsApp: Alice Johnson',
          'more above',
          '[sys]',
          '[in 10:35 AM]',
          '[re: "Hey! Did you review',
          '[image]',
          '{👍}',
        ],
        assertTokenSavings: true,
      },
      {
        tool: 'gmail_list_threads',
        data: gmailThreads,
        expectedSubstrings: [
          'Gmail Threads (2):',
          '[UNREAD]',
          '[ATT]',
          '[thread-1001]',
          '{Work, Priority}',
        ],
        assertTokenSavings: true,
      },
      {
        tool: 'gmail_read_thread',
        data: gmailDetail,
        expectedSubstrings: [
          'Gmail Thread [thread-1001]',
          'Labels: Work, Priority',
          'From: Alice Johnson <alice@example.com>',
          'Attachments: Q4-Roadmap-2026.pdf',
        ],
        assertTokenSavings: true,
      },
      {
        tool: 'diagnose_dom',
        data: healthReport,
        expectedSubstrings: [
          'DOM Health [whatsapp] — HEALTHY',
          'Selectors: 1/2',
          'appLoaded: OK (data, count=1)',
          'qrCode: MISS',
        ],
        assertTokenSavings: true,
      },
      {
        tool: 'list_tabs',
        data: tabs,
        expectedSubstrings: [
          'Tabs (2):',
          'tab:12 [whatsapp]',
          'PAUSED',
          'tab:15 [gmail]',
        ],
        assertTokenSavings: true,
      },
      {
        tool: 'gmail_compose_draft',
        data: writeOutcome,
        expectedSubstrings: [
          '[DRAFTED] gmail compose_draft -> alice@example.com',
          'Preview: Subject: Hello world',
        ],
        assertTokenSavings: false,
      },
    ];

    for (const c of cases) {
      const compact = formatToolResult(c.tool, c.data, 'compact');
      const json = formatToolResult(c.tool, c.data, 'json');

      expect(JSON.parse(json)).toEqual(c.data);
      for (const snippet of c.expectedSubstrings) {
        expect(compact).toContain(snippet);
      }

      if (c.assertTokenSavings) {
        const compactTokens = estimateTokens(compact);
        const jsonTokens = estimateTokens(json);
        expect(compactTokens).toBeLessThan(Math.floor(jsonTokens * 0.65));
      }
    }
  });

  test('buildFreeAiRelayPrompt includes context, extracted data, and fenced JSON tool contract', () => {
    const prompt = buildFreeAiRelayPrompt(
      'WhatsApp chat with Alice',
      'WhatsApp: Alice Johnson (1/1 msgs)\n[in 10:42 AM] Alice Johnson: Lunch at 1?',
    );

    expect(prompt).toContain('Context: WhatsApp chat with Alice');
    expect(prompt).toContain('--- BEGIN EXTRACTED DATA ---');
    expect(prompt).toContain('Lunch at 1?');
    expect(prompt).toContain('```json');
    expect(prompt).toContain('"tool": "<tool_name>"');
    expect(prompt).toContain('whatsapp_draft_message');
    expect(prompt).toContain('gmail_reply_thread');
    expect(prompt).toContain('Prefer draft tools');
  });

  test('formats whatsapp_open_chat and gmail_open_thread compactly for opened=true and opened=false', () => {
    const waOpened = { opened: true, chatName: 'Alice Johnson' };
    expect(formatToolResult('whatsapp_open_chat', waOpened, 'compact')).toBe(
      'Opened WhatsApp chat: Alice Johnson',
    );
    expect(
      JSON.parse(formatToolResult('whatsapp_open_chat', waOpened, 'json')),
    ).toEqual(waOpened);

    const waFailed = { opened: false, chatName: 'Nonexistent Chat' };
    expect(formatToolResult('whatsapp_open_chat', waFailed, 'compact')).toBe(
      'Failed to open WhatsApp chat: Nonexistent Chat',
    );
    expect(
      formatToolResult(
        'whatsapp_open_chat',
        { opened: false, chatName: '   ' },
        'compact',
      ),
    ).toBe('Failed to open WhatsApp chat: (unknown chat)');

    const gmailOpened = {
      opened: true,
      threadId: 'thread-1001',
      subject: 'Q4 Roadmap & Launch Plan',
    };
    expect(formatToolResult('gmail_open_thread', gmailOpened, 'compact')).toBe(
      'Opened Gmail thread [thread-1001]: Q4 Roadmap & Launch Plan',
    );
    expect(
      JSON.parse(formatToolResult('gmail_open_thread', gmailOpened, 'json')),
    ).toEqual(gmailOpened);

    const gmailFailed = {
      opened: false,
      threadId: 'thread-9999',
      subject: 'Missing Thread',
    };
    expect(formatToolResult('gmail_open_thread', gmailFailed, 'compact')).toBe(
      'Failed to open Gmail thread [thread-9999]: Missing Thread',
    );
    expect(
      formatToolResult(
        'gmail_open_thread',
        { opened: false, threadId: '', subject: '' },
        'compact',
      ),
    ).toBe('Failed to open Gmail thread: (no subject)');
  });
});
