import type { ToolName } from './tools.js';

export type AdapterId = 'whatsapp' | 'gmail';

export type SafetyMode = 'require_approval' | 'draft_only' | 'auto_send';

export type OutputFormat = 'compact' | 'json';

export type SelectorTier = 'data' | 'aria' | 'structural';

export interface SelectorDiagnostic {
  key: string;
  matched: boolean;
  tier: SelectorTier | null;
  selector: string | null;
  count: number;
}

export interface SelectorHealthReport {
  app: AdapterId;
  url: string;
  pageState: string;
  authenticated: boolean;
  degraded: boolean;
  diagnostics: SelectorDiagnostic[];
  missingRequired: string[];
  timestamp: string;
}

export interface TabInfo {
  tabId: number;
  app: AdapterId;
  url: string;
  title: string;
  active: boolean;
  paused: boolean;
  authenticated?: boolean;
  pageState?: string;
}

export type WhatsAppMediaType =
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'sticker'
  | 'other';

export interface WhatsAppChatSummary {
  id: string;
  name: string;
  lastMessage: string;
  timestamp: string;
  unreadCount: number;
  isMuted: boolean;
  isGroup: boolean;
  isPinned: boolean;
  selected: boolean;
}

export interface WhatsAppMessage {
  id: string;
  sender: string;
  timestamp: string;
  direction: 'in' | 'out' | 'system';
  text: string;
  quotedText?: string;
  mediaType?: WhatsAppMediaType;
  reactions?: string[];
}

export interface WhatsAppConversation {
  chatName: string;
  subtitle: string;
  isGroup: boolean;
  messages: WhatsAppMessage[];
  totalVisible: number;
  hasMoreAbove: boolean;
}

export type GmailView = 'inbox' | 'sent' | 'drafts' | 'starred' | 'all';

export interface GmailThreadSummary {
  threadId: string;
  index: number;
  subject: string;
  senders: string[];
  snippet: string;
  date: string;
  unread: boolean;
  starred: boolean;
  hasAttachment: boolean;
  labels: string[];
}

export interface GmailMessage {
  messageId: string;
  senderName: string;
  senderEmail: string;
  recipients: string[];
  date: string;
  bodyText: string;
  isCollapsed: boolean;
  attachments: string[];
}

export interface GmailThreadDetail {
  threadId: string;
  subject: string;
  labels: string[];
  messages: GmailMessage[];
}

export type WriteStatus =
  | 'sent'
  | 'drafted'
  | 'pending_approval'
  | 'rejected'
  | 'error';

export interface WriteOutcome {
  status: WriteStatus;
  app: AdapterId;
  action: string;
  target: string;
  preview: string;
  details?: string;
  error?: string;
  approvalId?: string;
}

export interface PendingApproval {
  id: string;
  tool: ToolName;
  app: AdapterId;
  tabId: number;
  target: string;
  subject?: string;
  preview: string;
  params: Record<string, unknown>;
  createdAt: number;
}

export interface AuditEntry {
  id: string;
  timestamp: number;
  tool: ToolName;
  app?: AdapterId;
  tabId?: number;
  ok: boolean;
  durationMs: number;
  approxTokens?: number;
  summary: string;
}
