import {
  isToolName,
  type FreeAiActionPayload,
} from '@message-browser/shared';

export type ExtractActionResult =
  | { ok: true; payload: FreeAiActionPayload }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateParsedAction(value: unknown): ExtractActionResult {
  if (!isPlainObject(value)) {
    return {
      ok: false,
      error: 'Action JSON must be an object with "tool" and "params" fields.',
    };
  }

  const rawTool = value['tool'];
  if (typeof rawTool !== 'string' || rawTool.trim().length === 0) {
    return {
      ok: false,
      error: 'Missing required string field "tool".',
    };
  }

  const tool = rawTool.trim();
  if (!isToolName(tool)) {
    return {
      ok: false,
      error: `Unknown tool "${tool}".`,
    };
  }

  const rawParams = value['params'];
  if (!isPlainObject(rawParams)) {
    return {
      ok: false,
      error: 'Field "params" must be a JSON object.',
    };
  }

  const payload: FreeAiActionPayload = {
    tool,
    params: rawParams,
  };

  if (typeof value['note'] === 'string' && value['note'].trim().length > 0) {
    payload.note = value['note'].trim();
  }

  return { ok: true, payload };
}

function tryParseJson(candidate: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch {
    return { ok: false };
  }
}

function extractBalancedJsonObjects(text: string): string[] {
  const results: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (depth > 0 && inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (depth > 0 && ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) {
        start = i;
        inString = false;
        escaped = false;
      }
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          results.push(text.slice(start, i + 1));
          start = -1;
          inString = false;
          escaped = false;
        }
      }
    }
  }

  return results;
}

export function extractActionJson(raw: string): ExtractActionResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Paste a JSON action block from your AI assistant.',
    };
  }

  let firstValidationError: string | null = null;

  // 1. Check fenced markdown blocks (```json ... ``` or ``` ... ```)
  const fenceRegex = /```(?:json|JSON)?\s*\r?\n?([\s\S]*?)```/g;
  let match: RegExpExecArray | null = fenceRegex.exec(trimmed);
  while (match !== null) {
    const block = (match[1] ?? '').trim();
    if (block.length > 0) {
      const parsed = tryParseJson(block);
      if (parsed.ok) {
        const validated = validateParsedAction(parsed.value);
        if (validated.ok) {
          return validated;
        }
        if (!firstValidationError) {
          firstValidationError = validated.error;
        }
      }
    }
    match = fenceRegex.exec(trimmed);
  }

  // 2. Try parsing the full trimmed string as raw JSON
  const direct = tryParseJson(trimmed);
  if (direct.ok) {
    return validateParsedAction(direct.value);
  }

  // 3. Scan for balanced JSON objects embedded in prose
  const candidates = extractBalancedJsonObjects(trimmed);
  for (const candidate of candidates) {
    const parsed = tryParseJson(candidate);
    if (parsed.ok) {
      const validated = validateParsedAction(parsed.value);
      if (validated.ok) {
        return validated;
      }
      if (!firstValidationError) {
        firstValidationError = validated.error;
      }
    }
  }

  if (firstValidationError) {
    return { ok: false, error: firstValidationError };
  }

  return {
    ok: false,
    error: 'No valid JSON action object found. Expected { "tool": "...", "params": { ... } }.',
  };
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
