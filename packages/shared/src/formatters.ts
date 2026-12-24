import type { ToolName } from './tools.js';
import type {
  GmailThreadDetail,
  GmailThreadSummary,
  OutputFormat,
  SelectorHealthReport,
  TabInfo,
  WhatsAppChatSummary,
  WhatsAppConversation,
  WriteOutcome,
} from './types.js';

export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return Math.ceil(text.length / 4);
}

function normalizeInline(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function truncate(value: string, maxLength: number): string {
  const cleaned = normalizeInline(value);
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTabInfo(value: unknown): value is TabInfo {
  return (
    isRecord(value) &&
    typeof value['tabId'] === 'number' &&
    typeof value['app'] === 'string' &&
    typeof value['url'] === 'string'
  );
}

function isSelectorHealthReport(value: unknown): value is SelectorHealthReport {
  return (
    isRecord(value) &&
    typeof value['app'] === 'string' &&
    typeof value['pageState'] === 'string' &&
    Array.isArray(value['diagnostics']) &&
    Array.isArray(value['missingRequired'])
  );
}

function isWhatsAppChatSummary(value: unknown): value is WhatsAppChatSummary {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    typeof value['unreadCount'] === 'number'
  );
}

function isWhatsAppConversation(value: unknown): value is WhatsAppConversation {
  return (
    isRecord(value) &&
    typeof value['chatName'] === 'string' &&
    Array.isArray(value['messages'])
  );
}

function isGmailThreadSummary(value: unknown): value is GmailThreadSummary {
  return (
    isRecord(value) &&
    typeof value['threadId'] === 'string' &&
    typeof value['subject'] === 'string' &&
    Array.isArray(value['senders'])
  );
}

function isGmailThreadDetail(value: unknown): value is GmailThreadDetail {
  return (
    isRecord(value) &&
    typeof value['threadId'] === 'string' &&
    typeof value['subject'] === 'string' &&
    Array.isArray(value['messages'])
  );
}

function isWriteOutcome(value: unknown): value is WriteOutcome {
  return (
    isRecord(value) &&
    typeof value['status'] === 'string' &&
    typeof value['app'] === 'string' &&
    typeof value['action'] === 'string' &&
    typeof value['target'] === 'string'
  );
}

interface WhatsAppOpenChatResult {
  opened: boolean;
  chatName: string;
}

interface GmailOpenThreadResult {
  opened: boolean;
  threadId: string;
  subject: string;
}

function isWhatsAppOpenChatResult(
  value: unknown,
): value is WhatsAppOpenChatResult {
  return (
    isRecord(value) &&
    typeof value['opened'] === 'boolean' &&
    typeof value['chatName'] === 'string'
  );
}

function isGmailOpenThreadResult(
  value: unknown,
): value is GmailOpenThreadResult {
  return (
    isRecord(value) &&
    typeof value['opened'] === 'boolean' &&
    typeof value['threadId'] === 'string' &&
    typeof value['subject'] === 'string'
  );
}

export function formatTabs(tabs: readonly TabInfo[]): string {
  if (tabs.length === 0) {
    return 'Tabs (0): No WhatsApp Web or Gmail tabs connected.';
  }

  const lines = [`Tabs (${tabs.length}):`];
  for (const tab of tabs) {
    const flags: string[] = [tab.active ? 'active' : 'bg'];
    if (tab.paused) {
      flags.push('PAUSED');
    }
    if (tab.authenticated === true) {
      flags.push('auth');
    } else if (tab.authenticated === false) {
      flags.push('unauth');
    }
    if (tab.pageState) {
      flags.push(tab.pageState);
    }
    lines.push(
      `- tab:${tab.tabId} [${tab.app}] "${truncate(tab.title, 60)}" (${flags.join(', ')}) | ${tab.url}`,
    );
  }
  return lines.join('\n');
}

export function formatSelectorHealth(report: SelectorHealthReport): string {
  const status = report.degraded ? 'DEGRADED' : 'HEALTHY';
  const matchedCount = report.diagnostics.filter((d) => d.matched).length;
  const totalCount = report.diagnostics.length;

  const lines: string[] = [
    `DOM Health [${report.app}] — ${status}`,
    `State: ${report.pageState} | Auth: ${report.authenticated ? 'yes' : 'no'} | Selectors: ${matchedCount}/${totalCount}`,
    `URL: ${report.url}`,
  ];

  if (report.missingRequired.length > 0) {
    lines.push(`Missing required: ${report.missingRequired.join(', ')}`);
  }

  for (const diag of report.diagnostics) {
    if (diag.matched) {
      lines.push(
        `- ${diag.key}: OK (${diag.tier ?? 'unknown'}, count=${diag.count})`,
      );
    } else {
      lines.push(`- ${diag.key}: MISS`);
    }
  }

  return lines.join('\n');
}

export function formatWhatsAppChats(
  chats: readonly WhatsAppChatSummary[],
  heading = 'WhatsApp Chats',
): string {
  if (chats.length === 0) {
    return `${heading} (0): No matching chats.`;
  }

  const lines = [`${heading} (${chats.length}):`];
  chats.forEach((chat, idx) => {
    const badges: string[] = [];
    if (chat.unreadCount > 0) {
      badges.push(`[${chat.unreadCount} unread]`);
    }
    if (chat.selected) {
      badges.push('[OPEN]');
    }
    if (chat.isPinned) {
      badges.push('[PIN]');
    }
    if (chat.isGroup) {
      badges.push('[GROUP]');
    }
    if (chat.isMuted) {
      badges.push('[MUTED]');
    }
    const badgeStr = badges.length > 0 ? `${badges.join(' ')} ` : '';
    const timeStr = chat.timestamp ? ` (${chat.timestamp})` : '';
    const preview = chat.lastMessage ? ` — ${truncate(chat.lastMessage, 110)}` : '';
    lines.push(`${idx + 1}. ${badgeStr}${chat.name}${timeStr}${preview}`);
  });
  return lines.join('\n');
}

export function formatWhatsAppConversation(
  conversation: WhatsAppConversation,
): string {
  const metaParts: string[] = [];
  if (conversation.subtitle) {
    metaParts.push(truncate(conversation.subtitle, 80));
  }
  if (conversation.isGroup) {
    metaParts.push('group');
  }
  metaParts.push(`${conversation.messages.length}/${conversation.totalVisible} msgs`);
  if (conversation.hasMoreAbove) {
    metaParts.push('more above');
  }

  const lines: string[] = [
    `WhatsApp: ${conversation.chatName} (${metaParts.join(' | ')})`,
  ];

  if (conversation.messages.length === 0) {
    lines.push('(No visible messages)');
    return lines.join('\n');
  }

  for (const msg of conversation.messages) {
    const dir = msg.direction === 'system' ? 'sys' : msg.direction;
    const stamp = msg.timestamp ? ` ${msg.timestamp}` : '';
    const prefix = `[${dir}${stamp}]`;
    const sender = msg.direction === 'system' ? '' : `${msg.sender}: `;
    const extras: string[] = [];

    if (msg.quotedText) {
      extras.push(`[re: "${truncate(msg.quotedText, 60)}"]`);
    }
    if (msg.mediaType) {
      extras.push(`[${msg.mediaType}]`);
    }

    const bodyParts: string[] = [];
    if (extras.length > 0) {
      bodyParts.push(extras.join(' '));
    }
    if (msg.text) {
      bodyParts.push(msg.text.trim());
    }
    if (msg.reactions && msg.reactions.length > 0) {
      bodyParts.push(`{${msg.reactions.join(' ')}}`);
    }

    lines.push(`${prefix} ${sender}${bodyParts.join(' ')}`.trimEnd());
  }

  return lines.join('\n');
}

export function formatGmailThreads(
  threads: readonly GmailThreadSummary[],
  heading = 'Gmail Threads',
): string {
  if (threads.length === 0) {
    return `${heading} (0): No matching threads.`;
  }

  const lines = [`${heading} (${threads.length}):`];
  threads.forEach((thread, idx) => {
    const markers: string[] = [];
    if (thread.unread) {
      markers.push('[UNREAD]');
    }
    if (thread.starred) {
      markers.push('*');
    }
    if (thread.hasAttachment) {
      markers.push('[ATT]');
    }
    const markerStr = markers.length > 0 ? `${markers.join(' ')} ` : '';
    const senders =
      thread.senders.length > 0 ? thread.senders.join(', ') : '(unknown)';
    const labelStr =
      thread.labels.length > 0 ? ` {${thread.labels.join(', ')}}` : '';
    const dateStr = thread.date ? ` (${thread.date})` : '';
    const snippetStr = thread.snippet ? ` — ${truncate(thread.snippet, 100)}` : '';
    lines.push(
      `${idx + 1}. ${markerStr}[${thread.threadId}] ${senders} — ${truncate(thread.subject || '(no subject)', 90)}${dateStr}${labelStr}${snippetStr}`,
    );
  });
  return lines.join('\n');
}

export function formatGmailThreadDetail(thread: GmailThreadDetail): string {
  const lines: string[] = [
    `Gmail Thread [${thread.threadId}] — ${thread.subject || '(no subject)'}`,
  ];
  if (thread.labels.length > 0) {
    lines.push(`Labels: ${thread.labels.join(', ')}`);
  }
  lines.push(`Messages: ${thread.messages.length}`);

  thread.messages.forEach((msg, idx) => {
    lines.push('');
    lines.push(`--- Message ${idx + 1}/${thread.messages.length} ---`);
    const sender = msg.senderEmail
      ? msg.senderName && msg.senderName !== msg.senderEmail
        ? `${msg.senderName} <${msg.senderEmail}>`
        : msg.senderEmail
      : msg.senderName || '(unknown)';
    const datePart = msg.date ? ` | Date: ${msg.date}` : '';
    lines.push(`From: ${sender}${datePart}`);
    if (msg.recipients.length > 0) {
      lines.push(`To: ${msg.recipients.join(', ')}`);
    }
    if (msg.attachments.length > 0) {
      lines.push(`Attachments: ${msg.attachments.join(', ')}`);
    }
    if (msg.isCollapsed && !msg.bodyText.trim()) {
      lines.push('[collapsed]');
    } else {
      lines.push(msg.bodyText.trim() || '(empty body)');
    }
  });

  return lines.join('\n');
}

export function formatWriteOutcome(outcome: WriteOutcome): string {
  const lines: string[] = [
    `[${outcome.status.toUpperCase()}] ${outcome.app} ${outcome.action} -> ${outcome.target}`,
  ];
  if (outcome.preview) {
    lines.push(`Preview: ${truncate(outcome.preview, 200)}`);
  }
  if (outcome.details) {
    lines.push(`Details: ${outcome.details}`);
  }
  if (outcome.approvalId) {
    lines.push(`Approval ID: ${outcome.approvalId}`);
  }
  if (outcome.error) {
    lines.push(`Error: ${outcome.error}`);
  }
  return lines.join('\n');
}

export function formatWhatsAppOpenChat(result: WhatsAppOpenChatResult): string {
  const chatName = normalizeInline(result.chatName) || '(unknown chat)';
  return result.opened
    ? `Opened WhatsApp chat: ${chatName}`
    : `Failed to open WhatsApp chat: ${chatName}`;
}

export function formatGmailOpenThread(result: GmailOpenThreadResult): string {
  const idPart = result.threadId ? ` [${result.threadId}]` : '';
  const subject = normalizeInline(result.subject) || '(no subject)';
  return result.opened
    ? `Opened Gmail thread${idPart}: ${subject}`
    : `Failed to open Gmail thread${idPart}: ${subject}`;
}

export function formatToolResult(
  tool: ToolName,
  data: unknown,
  format: OutputFormat = 'compact',
): string {
  if (format === 'json') {
    return JSON.stringify(data ?? null, null, 2);
  }

  if (typeof data === 'string') {
    return data;
  }

  switch (tool) {
    case 'list_tabs':
      if (Array.isArray(data) && data.every(isTabInfo)) {
        return formatTabs(data);
      }
      break;
    case 'diagnose_dom':
      if (isSelectorHealthReport(data)) {
        return formatSelectorHealth(data);
      }
      break;
    case 'whatsapp_list_chats':
      if (Array.isArray(data) && data.every(isWhatsAppChatSummary)) {
        return formatWhatsAppChats(data, 'WhatsApp Chats');
      }
      break;
    case 'whatsapp_search_chats':
      if (Array.isArray(data) && data.every(isWhatsAppChatSummary)) {
        return formatWhatsAppChats(data, 'WhatsApp Search Results');
      }
      break;
    case 'whatsapp_read_messages':
      if (isWhatsAppConversation(data)) {
        return formatWhatsAppConversation(data);
      }
      break;
    case 'gmail_list_threads':
      if (Array.isArray(data) && data.every(isGmailThreadSummary)) {
        return formatGmailThreads(data, 'Gmail Threads');
      }
      break;
    case 'gmail_search':
      if (Array.isArray(data) && data.every(isGmailThreadSummary)) {
        return formatGmailThreads(data, 'Gmail Search Results');
      }
      break;
    case 'gmail_read_thread':
      if (isGmailThreadDetail(data)) {
        return formatGmailThreadDetail(data);
      }
      break;
    case 'whatsapp_open_chat':
      if (isWhatsAppOpenChatResult(data)) {
        return formatWhatsAppOpenChat(data);
      }
      if (isWriteOutcome(data)) {
        return formatWriteOutcome(data);
      }
      break;
    case 'gmail_open_thread':
      if (isGmailOpenThreadResult(data)) {
        return formatGmailOpenThread(data);
      }
      if (isWriteOutcome(data)) {
        return formatWriteOutcome(data);
      }
      break;
    case 'whatsapp_draft_message':
    case 'whatsapp_send_message':
    case 'gmail_compose_draft':
    case 'gmail_send_email':
    case 'gmail_reply_thread':
      if (isWriteOutcome(data)) {
        return formatWriteOutcome(data);
      }
      break;
  }

  if (isWriteOutcome(data)) {
    return formatWriteOutcome(data);
  }
  if (isSelectorHealthReport(data)) {
    return formatSelectorHealth(data);
  }
  if (Array.isArray(data) && data.length > 0 && data.every(isTabInfo)) {
    return formatTabs(data);
  }

  return JSON.stringify(data ?? null, null, 2);
}

export function buildFreeAiRelayPrompt(
  contextLabel: string,
  compactData: string,
): string {
  return [
    `You are helping me manage my messages via Message Browser.`,
    `Context: ${contextLabel}`,
    '',
    '--- BEGIN EXTRACTED DATA ---',
    compactData.trim(),
    '--- END EXTRACTED DATA ---',
    '',
    'Instructions:',
    '1. Answer my question or draft the response clearly.',
    '2. If you want Message Browser to run an action in my browser, include a single fenced ```json block matching this schema:',
    '```json',
    '{',
    '  "tool": "<tool_name>",',
    '  "params": { },',
    '  "note": "Brief human-readable reason for this action"',
    '}',
    '```',
    'Allowed tools and params:',
    '- whatsapp_open_chat: { "chatName": "..." }',
    '- whatsapp_read_messages: { "chatName": "...", "limit": 30 }',
    '- whatsapp_search_chats: { "query": "...", "limit": 15 }',
    '- whatsapp_draft_message: { "chatName": "...", "text": "..." }',
    '- whatsapp_send_message: { "chatName": "...", "text": "..." }  (requires my approval before sending)',
    '- gmail_search: { "query": "...", "limit": 20 }',
    '- gmail_open_thread: { "threadId": "..." } or { "subjectContains": "..." }',
    '- gmail_read_thread: { "expandCollapsed": true }',
    '- gmail_compose_draft: { "to": "...", "subject": "...", "body": "...", "cc": "..." }',
    '- gmail_send_email: { "to": "...", "subject": "...", "body": "...", "cc": "..." }  (requires my approval before sending)',
    '- gmail_reply_thread: { "body": "...", "replyAll": false, "draftOnly": true }  (set draftOnly: false to send with approval)',
    '',
    'Prefer draft tools (whatsapp_draft_message, gmail_compose_draft, or gmail_reply_thread with draftOnly: true) unless I explicitly ask to send.',
  ].join('\n');
}
