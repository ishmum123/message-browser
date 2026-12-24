import {
  toolRequiresApproval,
  type SafetyMode,
  type ToolName,
} from '@message-browser/shared';

export type ApprovalDecision = 'approve' | 'draft_only' | 'reject';

export type SafetyGateResult =
  | {
      action: 'allow';
    }
  | {
      action: 'convert_to_draft';
      rewrittenTool: ToolName;
      rewrittenParams: Record<string, unknown>;
    }
  | {
      action: 'require_approval';
      target: string;
      subject?: string;
      preview: string;
    };

export interface ApprovalPreview {
  target: string;
  subject?: string;
  preview: string;
}

export interface RewrittenDraftTool {
  tool: ToolName;
  params: Record<string, unknown>;
}

const MAX_PREVIEW_LENGTH = 280;

function readNonEmptyString(
  params: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = params[key];
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function truncatePreview(raw: string, maxLength = MAX_PREVIEW_LENGTH): string {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function rewriteToolToDraft(
  tool: ToolName,
  params: Record<string, unknown>,
): RewrittenDraftTool {
  const cloned = { ...params };

  switch (tool) {
    case 'whatsapp_send_message':
      return {
        tool: 'whatsapp_draft_message',
        params: cloned,
      };
    case 'gmail_send_email':
      return {
        tool: 'gmail_compose_draft',
        params: cloned,
      };
    case 'gmail_reply_thread':
      return {
        tool: 'gmail_reply_thread',
        params: {
          ...cloned,
          draftOnly: true,
        },
      };
    default:
      return {
        tool,
        params: cloned,
      };
  }
}

export function extractApprovalPreview(
  tool: ToolName,
  params: Record<string, unknown>,
): ApprovalPreview {
  switch (tool) {
    case 'whatsapp_send_message':
    case 'whatsapp_draft_message': {
      const chatName = readNonEmptyString(params, 'chatName');
      const text = readNonEmptyString(params, 'text') ?? '';
      return {
        target: chatName ?? 'Active WhatsApp chat',
        preview: truncatePreview(text),
      };
    }

    case 'gmail_send_email':
    case 'gmail_compose_draft': {
      const to = readNonEmptyString(params, 'to') ?? '(unspecified recipient)';
      const cc = readNonEmptyString(params, 'cc');
      const subject = readNonEmptyString(params, 'subject');
      const body = readNonEmptyString(params, 'body') ?? '';
      const target = cc ? `${to} (cc: ${cc})` : to;

      return subject !== undefined
        ? { target, subject, preview: truncatePreview(body) }
        : { target, preview: truncatePreview(body) };
    }

    case 'gmail_reply_thread': {
      const isReplyAll = params['replyAll'] === true;
      const body = readNonEmptyString(params, 'body') ?? '';
      return {
        target: isReplyAll
          ? 'Active Gmail thread (Reply All)'
          : 'Active Gmail thread (Reply)',
        preview: truncatePreview(body),
      };
    }

    default: {
      const target =
        readNonEmptyString(params, 'chatName') ??
        readNonEmptyString(params, 'to') ??
        readNonEmptyString(params, 'threadId') ??
        tool;
      const bodyText =
        readNonEmptyString(params, 'text') ??
        readNonEmptyString(params, 'body') ??
        JSON.stringify(params);
      return {
        target,
        preview: truncatePreview(bodyText),
      };
    }
  }
}

export function evaluateSafetyGate(
  tool: ToolName,
  params: Record<string, unknown>,
  safetyMode: SafetyMode,
  skipApproval?: boolean,
): SafetyGateResult {
  if (!toolRequiresApproval(tool, params)) {
    return { action: 'allow' };
  }

  if (safetyMode === 'draft_only') {
    const rewritten = rewriteToolToDraft(tool, params);
    return {
      action: 'convert_to_draft',
      rewrittenTool: rewritten.tool,
      rewrittenParams: rewritten.params,
    };
  }

  if (safetyMode === 'auto_send' || skipApproval === true) {
    return { action: 'allow' };
  }

  const { target, subject, preview } = extractApprovalPreview(tool, params);
  return subject !== undefined
    ? { action: 'require_approval', target, subject, preview }
    : { action: 'require_approval', target, preview };
}
