import { describe, expect, test } from 'bun:test';
import {
  evaluateSafetyGate,
  extractApprovalPreview,
  rewriteToolToDraft,
} from '../packages/extension/src/safety.js';
import {
  escapeHtml,
  extractActionJson,
} from '../packages/extension/src/relay-parser.js';

describe('extension safety gate', () => {
  test('allows read-only and draft tools across all safety modes', () => {
    const safeTools = [
      { tool: 'list_tabs' as const, params: {} },
      { tool: 'diagnose_dom' as const, params: { app: 'whatsapp' } },
      { tool: 'whatsapp_list_chats' as const, params: { limit: 10 } },
      { tool: 'whatsapp_draft_message' as const, params: { text: 'Hi' } },
      {
        tool: 'gmail_compose_draft' as const,
        params: { to: 'a@b.com', subject: 'Hi', body: 'Hello' },
      },
      {
        tool: 'gmail_reply_thread' as const,
        params: { body: 'Draft reply', draftOnly: true },
      },
    ];

    for (const mode of ['require_approval', 'draft_only', 'auto_send'] as const) {
      for (const entry of safeTools) {
        expect(evaluateSafetyGate(entry.tool, entry.params, mode)).toEqual({
          action: 'allow',
        });
      }
    }
  });

  test('enforces require_approval, draft_only, auto_send, and skipApproval for send tools', () => {
    const waParams = { chatName: 'Alice Johnson', text: 'On my way!' };
    const gmailParams = {
      to: 'alice@example.com',
      cc: 'bob@example.com',
      subject: 'Status Update',
      body: 'All tests are green.',
    };
    const replyParams = {
      body: 'Sounds good!',
      replyAll: true,
      draftOnly: false,
    };

    // require_approval
    expect(
      evaluateSafetyGate('whatsapp_send_message', waParams, 'require_approval'),
    ).toEqual({
      action: 'require_approval',
      target: 'Alice Johnson',
      preview: 'On my way!',
    });

    expect(
      evaluateSafetyGate('gmail_send_email', gmailParams, 'require_approval'),
    ).toEqual({
      action: 'require_approval',
      target: 'alice@example.com (cc: bob@example.com)',
      subject: 'Status Update',
      preview: 'All tests are green.',
    });

    expect(
      evaluateSafetyGate('gmail_reply_thread', replyParams, 'require_approval'),
    ).toEqual({
      action: 'require_approval',
      target: 'Active Gmail thread (Reply All)',
      preview: 'Sounds good!',
    });

    // draft_only rewrites to draft tools
    expect(
      evaluateSafetyGate('whatsapp_send_message', waParams, 'draft_only'),
    ).toEqual({
      action: 'convert_to_draft',
      rewrittenTool: 'whatsapp_draft_message',
      rewrittenParams: waParams,
    });

    expect(
      evaluateSafetyGate('gmail_send_email', gmailParams, 'draft_only'),
    ).toEqual({
      action: 'convert_to_draft',
      rewrittenTool: 'gmail_compose_draft',
      rewrittenParams: gmailParams,
    });

    expect(
      evaluateSafetyGate('gmail_reply_thread', replyParams, 'draft_only'),
    ).toEqual({
      action: 'convert_to_draft',
      rewrittenTool: 'gmail_reply_thread',
      rewrittenParams: { ...replyParams, draftOnly: true },
    });

    // auto_send allows immediately
    expect(
      evaluateSafetyGate('whatsapp_send_message', waParams, 'auto_send'),
    ).toEqual({ action: 'allow' });
    expect(
      evaluateSafetyGate('gmail_send_email', gmailParams, 'auto_send'),
    ).toEqual({ action: 'allow' });
    expect(
      evaluateSafetyGate('gmail_reply_thread', replyParams, 'auto_send'),
    ).toEqual({ action: 'allow' });

    // skipApproval bypasses require_approval, but draft_only ALWAYS takes precedence
    expect(
      evaluateSafetyGate(
        'whatsapp_send_message',
        waParams,
        'require_approval',
        true,
      ),
    ).toEqual({ action: 'allow' });
    expect(
      evaluateSafetyGate('gmail_send_email', gmailParams, 'draft_only', true),
    ).toEqual({
      action: 'convert_to_draft',
      rewrittenTool: 'gmail_compose_draft',
      rewrittenParams: gmailParams,
    });
    expect(
      evaluateSafetyGate(
        'whatsapp_send_message',
        waParams,
        'draft_only',
        true,
      ),
    ).toEqual({
      action: 'convert_to_draft',
      rewrittenTool: 'whatsapp_draft_message',
      rewrittenParams: waParams,
    });
    expect(
      evaluateSafetyGate(
        'gmail_reply_thread',
        replyParams,
        'draft_only',
        true,
      ),
    ).toEqual({
      action: 'convert_to_draft',
      rewrittenTool: 'gmail_reply_thread',
      rewrittenParams: { ...replyParams, draftOnly: true },
    });
  });

  test('rewriteToolToDraft rewrites every send tool without mutating input params', () => {
    const waIn = { chatName: 'Bob', text: 'Ping' };
    const waOut = rewriteToolToDraft('whatsapp_send_message', waIn);
    expect(waOut).toEqual({
      tool: 'whatsapp_draft_message',
      params: { chatName: 'Bob', text: 'Ping' },
    });
    expect(waOut.params).not.toBe(waIn);

    const gmIn = { to: 'a@b.com', subject: 'Hi', body: 'Body' };
    const gmOut = rewriteToolToDraft('gmail_send_email', gmIn);
    expect(gmOut).toEqual({
      tool: 'gmail_compose_draft',
      params: gmIn,
    });

    const repIn = { body: 'Reply text', replyAll: false, draftOnly: false };
    const repOut = rewriteToolToDraft('gmail_reply_thread', repIn);
    expect(repOut).toEqual({
      tool: 'gmail_reply_thread',
      params: { body: 'Reply text', replyAll: false, draftOnly: true },
    });
    expect(repIn.draftOnly).toBe(false);

    // Non-send tool passes through unchanged
    const readOut = rewriteToolToDraft('whatsapp_list_chats', { limit: 5 });
    expect(readOut).toEqual({
      tool: 'whatsapp_list_chats',
      params: { limit: 5 },
    });
  });

  test('extractApprovalPreview truncates long body previews cleanly', () => {
    const longText = 'A'.repeat(400);
    const preview = extractApprovalPreview('whatsapp_send_message', {
      text: longText,
    });
    expect(preview.target).toBe('Active WhatsApp chat');
    expect(preview.preview.length).toBeLessThanOrEqual(280);
    expect(preview.preview.endsWith('…')).toBe(true);
  });
});

describe('extension Free AI relay parser & HTML escaping', () => {
  test('extractActionJson parses raw JSON with optional note', () => {
    const raw = JSON.stringify({
      tool: 'whatsapp_draft_message',
      params: { chatName: 'Alice Johnson', text: 'See you at 1pm!' },
      note: 'Draft lunch confirmation',
    });
    expect(extractActionJson(raw)).toEqual({
      ok: true,
      payload: {
        tool: 'whatsapp_draft_message',
        params: { chatName: 'Alice Johnson', text: 'See you at 1pm!' },
        note: 'Draft lunch confirmation',
      },
    });
  });

  test('extractActionJson parses fenced ```json``` and generic ``` blocks', () => {
    const fenced = [
      'Sure! Here is the reply I recommend:',
      '',
      '```json',
      '{',
      '  "tool": "gmail_reply_thread",',
      '  "params": { "body": "Thanks Alice!", "draftOnly": true },',
      '  "note": "Save as draft first"',
      '}',
      '```',
      '',
      'Let me know if you want changes.',
    ].join('\n');

    expect(extractActionJson(fenced)).toEqual({
      ok: true,
      payload: {
        tool: 'gmail_reply_thread',
        params: { body: 'Thanks Alice!', draftOnly: true },
        note: 'Save as draft first',
      },
    });
  });

  test('extractActionJson extracts balanced prose-wrapped JSON with nested braces and escaped strings', () => {
    const prose =
      'Note: ignore {this non-json brace} and execute this payload: ' +
      '{"tool": "whatsapp_draft_message", "params": {"chatName": "Project Alpha", "text": "Config: {\\"port\\": 18792} } works!"}, "note": "Escaped braces test"} ' +
      '— hope that helps!';

    const res = extractActionJson(prose);
    expect(res).toEqual({
      ok: true,
      payload: {
        tool: 'whatsapp_draft_message',
        params: {
          chatName: 'Project Alpha',
          text: 'Config: {"port": 18792} } works!',
        },
        note: 'Escaped braces test',
      },
    });
  });

  test('extractActionJson ignores unmatched double quotes in surrounding prose', () => {
    const singleUnmatched =
      'Here is the 12" monitor quote: {"tool":"whatsapp_draft_message","params":{"text":"Hi"}}';
    expect(extractActionJson(singleUnmatched)).toEqual({
      ok: true,
      payload: {
        tool: 'whatsapp_draft_message',
        params: { text: 'Hi' },
      },
    });

    const multipleUnmatched =
      'She said "order the 27" monitor: {"tool":"gmail_compose_draft","params":{"to":"alice@example.com","subject":"27\\" monitor","body":"Specs {v2}"}} for the 14" desk"';
    expect(extractActionJson(multipleUnmatched)).toEqual({
      ok: true,
      payload: {
        tool: 'gmail_compose_draft',
        params: {
          to: 'alice@example.com',
          subject: '27" monitor',
          body: 'Specs {v2}',
        },
      },
    });
  });

  test('extractActionJson rejects unknown tools, invalid JSON, empty text, and non-object params', () => {
    const empty = extractActionJson('   ');
    expect(empty.ok).toBe(false);

    const invalidJson = extractActionJson('Here is my answer without any JSON.');
    expect(invalidJson.ok).toBe(false);

    const unknownTool = extractActionJson(
      JSON.stringify({ tool: 'delete_everything', params: {} }),
    );
    expect(unknownTool.ok).toBe(false);
    if (!unknownTool.ok) {
      expect(unknownTool.error).toContain('Unknown tool');
    }

    const arrayParams = extractActionJson(
      JSON.stringify({ tool: 'whatsapp_list_chats', params: ['bad'] }),
    );
    expect(arrayParams.ok).toBe(false);
    if (!arrayParams.ok) {
      expect(arrayParams.error).toContain('params');
    }

    const missingParams = extractActionJson(
      JSON.stringify({ tool: 'list_tabs' }),
    );
    expect(missingParams.ok).toBe(false);

    const topLevelArray = extractActionJson('[{"tool": "list_tabs", "params": {}}]');
    expect(topLevelArray.ok).toBe(false);
  });

  test('escapeHtml neutralizes scripts, quotes, and ampersands', () => {
    const dangerous = `<script>alert("xss" & 'pwnd')</script>`;
    expect(escapeHtml(dangerous)).toBe(
      '&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;pwnd&#39;)&lt;/script&gt;',
    );
  });
});
