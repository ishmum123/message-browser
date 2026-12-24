import type { AdapterId } from './types.js';

export type ToolName =
  | 'list_tabs'
  | 'diagnose_dom'
  | 'whatsapp_list_chats'
  | 'whatsapp_search_chats'
  | 'whatsapp_open_chat'
  | 'whatsapp_read_messages'
  | 'whatsapp_draft_message'
  | 'whatsapp_send_message'
  | 'gmail_list_threads'
  | 'gmail_search'
  | 'gmail_open_thread'
  | 'gmail_read_thread'
  | 'gmail_compose_draft'
  | 'gmail_send_email'
  | 'gmail_reply_thread';

export interface JsonSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  description?: string;
  enum?: readonly string[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  items?: JsonSchemaProperty;
}

export interface ToolInputSchema {
  type: 'object';
  properties: Record<string, JsonSchemaProperty>;
  required?: readonly string[];
  additionalProperties?: boolean;
}

export interface ToolDefinition {
  name: ToolName;
  description: string;
  inputSchema: ToolInputSchema;
  mutating: boolean;
  requiresApproval: boolean;
}

const TAB_ID_PROP: JsonSchemaProperty = {
  type: 'integer',
  description: 'Optional Chrome tab ID targeting a specific WhatsApp or Gmail tab.',
};

const FORMAT_PROP: JsonSchemaProperty = {
  type: 'string',
  enum: ['compact', 'json'],
  default: 'compact',
  description: 'Output format: "compact" for token-efficient text, or "json" for raw structured data.',
};

export const TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  {
    name: 'list_tabs',
    description:
      'List all open supported messaging tabs (WhatsApp Web and Gmail) connected through the browser extension.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'diagnose_dom',
    description:
      'Inspect DOM selector health, page state, and authentication status for a WhatsApp or Gmail tab.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: TAB_ID_PROP,
        app: {
          type: 'string',
          enum: ['whatsapp', 'gmail'],
          description: 'Optional target application when tabId is omitted.',
        },
      },
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'whatsapp_list_chats',
    description: 'List visible WhatsApp Web chats with unread counts, timestamps, and message previews.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: TAB_ID_PROP,
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          default: 20,
          description: 'Maximum number of chats to return.',
        },
        unreadOnly: {
          type: 'boolean',
          default: false,
          description: 'When true, return only chats with unread messages.',
        },
        format: FORMAT_PROP,
      },
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'whatsapp_search_chats',
    description: 'Search WhatsApp Web chats or contacts by name or keyword.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query string to match chats or messages.',
        },
        tabId: TAB_ID_PROP,
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          default: 15,
          description: 'Maximum number of matching chats to return.',
        },
        format: FORMAT_PROP,
      },
      required: ['query'],
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'whatsapp_open_chat',
    description: 'Open a WhatsApp Web chat by display name or chat ID.',
    inputSchema: {
      type: 'object',
      properties: {
        chatName: {
          type: 'string',
          description: 'Exact or partial chat display name to open.',
        },
        chatId: {
          type: 'string',
          description: 'Chat identifier returned by whatsapp_list_chats or whatsapp_search_chats.',
        },
        tabId: TAB_ID_PROP,
      },
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'whatsapp_read_messages',
    description: 'Read recent messages from the active or specified WhatsApp Web conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: TAB_ID_PROP,
        chatName: {
          type: 'string',
          description: 'Optional chat name to open before reading messages.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          default: 30,
          description: 'Maximum number of recent messages to return.',
        },
        format: FORMAT_PROP,
      },
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'whatsapp_draft_message',
    description: 'Insert draft text into the WhatsApp Web message composer without sending it.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Message text to place into the composer.',
        },
        chatName: {
          type: 'string',
          description: 'Optional chat name to open before drafting.',
        },
        tabId: TAB_ID_PROP,
      },
      required: ['text'],
      additionalProperties: false,
    },
    mutating: true,
    requiresApproval: false,
  },
  {
    name: 'whatsapp_send_message',
    description: 'Send a message in WhatsApp Web. Subject to extension safety mode and user approval.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Message text to send.',
        },
        chatName: {
          type: 'string',
          description: 'Optional chat name to open before sending.',
        },
        tabId: TAB_ID_PROP,
      },
      required: ['text'],
      additionalProperties: false,
    },
    mutating: true,
    requiresApproval: true,
  },
  {
    name: 'gmail_list_threads',
    description: 'List Gmail threads in the current or specified mailbox view.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: TAB_ID_PROP,
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          default: 20,
          description: 'Maximum number of threads to return.',
        },
        unreadOnly: {
          type: 'boolean',
          default: false,
          description: 'When true, return only unread threads.',
        },
        view: {
          type: 'string',
          enum: ['inbox', 'sent', 'drafts', 'starred', 'all'],
          description: 'Optional Gmail mailbox view to navigate to before listing.',
        },
        format: FORMAT_PROP,
      },
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'gmail_search',
    description: 'Search Gmail threads using Gmail search syntax (e.g., "from:alice is:unread").',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Gmail search query string.',
        },
        tabId: TAB_ID_PROP,
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          default: 20,
          description: 'Maximum number of matching threads to return.',
        },
        format: FORMAT_PROP,
      },
      required: ['query'],
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'gmail_open_thread',
    description: 'Open a Gmail thread by thread ID, subject substring, or visible row index.',
    inputSchema: {
      type: 'object',
      properties: {
        threadId: {
          type: 'string',
          description: 'Gmail thread ID returned by gmail_list_threads or gmail_search.',
        },
        subjectContains: {
          type: 'string',
          description: 'Case-insensitive substring matching the thread subject.',
        },
        index: {
          type: 'integer',
          minimum: 0,
          description: 'Zero-based visible row index in the current thread list.',
        },
        tabId: TAB_ID_PROP,
      },
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'gmail_read_thread',
    description: 'Read all messages in the currently open Gmail thread.',
    inputSchema: {
      type: 'object',
      properties: {
        tabId: TAB_ID_PROP,
        expandCollapsed: {
          type: 'boolean',
          default: true,
          description: 'Whether to expand collapsed messages in the thread before reading.',
        },
        includeQuoted: {
          type: 'boolean',
          default: false,
          description: 'Whether to include quoted reply history inside message bodies.',
        },
        format: FORMAT_PROP,
      },
      additionalProperties: false,
    },
    mutating: false,
    requiresApproval: false,
  },
  {
    name: 'gmail_compose_draft',
    description: 'Open a Gmail compose window and populate recipient, subject, and body without sending.',
    inputSchema: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description: 'Primary recipient email address(es), comma-separated.',
        },
        subject: {
          type: 'string',
          description: 'Email subject line.',
        },
        body: {
          type: 'string',
          description: 'Plain-text email body.',
        },
        cc: {
          type: 'string',
          description: 'Optional CC recipient email address(es), comma-separated.',
        },
        bcc: {
          type: 'string',
          description: 'Optional BCC recipient email address(es), comma-separated.',
        },
        tabId: TAB_ID_PROP,
      },
      required: ['to', 'subject', 'body'],
      additionalProperties: false,
    },
    mutating: true,
    requiresApproval: false,
  },
  {
    name: 'gmail_send_email',
    description: 'Compose and send an email in Gmail. Subject to extension safety mode and user approval.',
    inputSchema: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description: 'Primary recipient email address(es), comma-separated.',
        },
        subject: {
          type: 'string',
          description: 'Email subject line.',
        },
        body: {
          type: 'string',
          description: 'Plain-text email body.',
        },
        cc: {
          type: 'string',
          description: 'Optional CC recipient email address(es), comma-separated.',
        },
        bcc: {
          type: 'string',
          description: 'Optional BCC recipient email address(es), comma-separated.',
        },
        tabId: TAB_ID_PROP,
      },
      required: ['to', 'subject', 'body'],
      additionalProperties: false,
    },
    mutating: true,
    requiresApproval: true,
  },
  {
    name: 'gmail_reply_thread',
    description:
      'Reply to the currently open Gmail thread. Set draftOnly=true to save a draft reply without sending.',
    inputSchema: {
      type: 'object',
      properties: {
        body: {
          type: 'string',
          description: 'Plain-text reply body.',
        },
        replyAll: {
          type: 'boolean',
          default: false,
          description: 'When true, use Reply All instead of Reply.',
        },
        draftOnly: {
          type: 'boolean',
          default: false,
          description: 'When true, compose the reply as a draft without sending or requiring send approval.',
        },
        tabId: TAB_ID_PROP,
      },
      required: ['body'],
      additionalProperties: false,
    },
    mutating: true,
    requiresApproval: true,
  },
] as const;

const TOOL_MAP: ReadonlyMap<ToolName, ToolDefinition> = new Map(
  TOOL_DEFINITIONS.map((def) => [def.name, def]),
);

export const TOOL_NAMES: readonly ToolName[] = TOOL_DEFINITIONS.map((def) => def.name);

export function isToolName(name: string): name is ToolName {
  return TOOL_MAP.has(name as ToolName);
}

export function getToolDefinition(name: ToolName): ToolDefinition {
  const def = TOOL_MAP.get(name);
  if (!def) {
    throw new Error(`Unknown tool: ${name}`);
  }
  return def;
}

export function toolRequiresApproval(
  name: ToolName,
  params?: Record<string, unknown>,
): boolean {
  if (name === 'gmail_reply_thread' && params?.['draftOnly'] === true) {
    return false;
  }
  return getToolDefinition(name).requiresApproval;
}

export function getToolApp(name: ToolName): AdapterId | null {
  if (name.startsWith('whatsapp_')) {
    return 'whatsapp';
  }
  if (name.startsWith('gmail_')) {
    return 'gmail';
  }
  return null;
}

export type ToolParamValidationResult =
  | { ok: true }
  | { ok: false; error: string };

export function validateToolParams(
  tool: ToolName,
  params: Record<string, unknown>,
): ToolParamValidationResult {
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return {
      ok: false,
      error: `Invalid parameters for tool "${tool}": expected an object.`,
    };
  }

  const def = TOOL_MAP.get(tool);
  if (!def) {
    return {
      ok: false,
      error: `Unknown tool: ${tool}`,
    };
  }

  const { properties, required } = def.inputSchema;

  for (const reqKey of required ?? []) {
    const val = params[reqKey];
    if (val === undefined || val === null) {
      return {
        ok: false,
        error: `Missing required parameter "${reqKey}" for tool "${tool}".`,
      };
    }

    const propSchema = properties[reqKey];
    if (propSchema?.type === 'string') {
      if (typeof val !== 'string') {
        return {
          ok: false,
          error: `Invalid parameter "${reqKey}" for tool "${tool}": expected string.`,
        };
      }
      if (val.trim().length === 0) {
        return {
          ok: false,
          error: `Invalid parameter "${reqKey}" for tool "${tool}": must be a non-empty string.`,
        };
      }
    }
  }

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) {
      continue;
    }

    const propSchema = properties[key];
    if (!propSchema) {
      continue;
    }

    switch (propSchema.type) {
      case 'string': {
        if (typeof value !== 'string') {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": expected string.`,
          };
        }
        if (propSchema.enum && !propSchema.enum.includes(value)) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": expected one of ${propSchema.enum.join(', ')}.`,
          };
        }
        break;
      }
      case 'number': {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": expected number.`,
          };
        }
        if (propSchema.minimum !== undefined && value < propSchema.minimum) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": must be >= ${propSchema.minimum}.`,
          };
        }
        if (propSchema.maximum !== undefined && value > propSchema.maximum) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": must be <= ${propSchema.maximum}.`,
          };
        }
        break;
      }
      case 'integer': {
        if (typeof value !== 'number' || !Number.isInteger(value)) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": expected integer.`,
          };
        }
        if (propSchema.minimum !== undefined && value < propSchema.minimum) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": must be >= ${propSchema.minimum}.`,
          };
        }
        if (propSchema.maximum !== undefined && value > propSchema.maximum) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": must be <= ${propSchema.maximum}.`,
          };
        }
        break;
      }
      case 'boolean': {
        if (typeof value !== 'boolean') {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": expected boolean.`,
          };
        }
        break;
      }
      case 'array': {
        if (!Array.isArray(value)) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": expected array.`,
          };
        }
        break;
      }
      case 'object': {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          return {
            ok: false,
            error: `Invalid parameter "${key}" for tool "${tool}": expected object.`,
          };
        }
        break;
      }
    }
  }

  return { ok: true };
}
