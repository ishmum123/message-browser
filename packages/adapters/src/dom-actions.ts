import type { SelectorEngine, SelectorMatch, SelectorSpec } from './selector-engine.js';

const CONTROL_CHARS_RE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

export function normalizeText(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }
  return raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMultilineText(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }
  return raw
    .replace(CONTROL_CHARS_RE, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, ms));
  });
}

function getWindowForNode(node: Node | null | undefined): (Window & typeof globalThis) | null {
  if (!node) {
    return typeof globalThis !== 'undefined'
      ? (globalThis as unknown as Window & typeof globalThis)
      : null;
  }
  const doc = node.nodeType === 9 ? (node as Document) : node.ownerDocument;
  const view = doc?.defaultView;
  if (view) {
    return view as unknown as Window & typeof globalThis;
  }
  return typeof globalThis !== 'undefined'
    ? (globalThis as unknown as Window & typeof globalThis)
    : null;
}

function createEventCompat(
  view: (Window & typeof globalThis) | null,
  type: string,
  init: EventInit = { bubbles: true, cancelable: true },
): Event {
  const EventCtor = view?.Event ?? globalThis.Event;
  return new EventCtor(type, init);
}

function createMouseEventCompat(
  view: (Window & typeof globalThis) | null,
  type: string,
  init: MouseEventInit,
): Event {
  const MouseEventCtor = view?.MouseEvent ?? globalThis.MouseEvent;
  if (typeof MouseEventCtor === 'function') {
    try {
      return new MouseEventCtor(type, init);
    } catch {
      // Fall through to generic Event
    }
  }
  return createEventCompat(view, type, {
    bubbles: init.bubbles ?? true,
    cancelable: init.cancelable ?? true,
    composed: init.composed ?? true,
  });
}

function createPointerEventCompat(
  view: (Window & typeof globalThis) | null,
  type: string,
  init: PointerEventInit,
): Event {
  const PointerEventCtor = view?.PointerEvent ?? globalThis.PointerEvent;
  if (typeof PointerEventCtor === 'function') {
    try {
      return new PointerEventCtor(type, init);
    } catch {
      // Fall through to MouseEvent
    }
  }
  return createMouseEventCompat(view, type, init);
}

function createInputEventCompat(
  view: (Window & typeof globalThis) | null,
  type: string,
  init: InputEventInit,
): Event {
  const InputEventCtor = view?.InputEvent ?? globalThis.InputEvent;
  if (typeof InputEventCtor === 'function') {
    try {
      return new InputEventCtor(type, init);
    } catch {
      // Fall through to generic Event
    }
  }
  return createEventCompat(view, type, {
    bubbles: init.bubbles ?? true,
    cancelable: init.cancelable ?? true,
    composed: init.composed ?? true,
  });
}

function createKeyboardEventCompat(
  view: (Window & typeof globalThis) | null,
  type: string,
  init: KeyboardEventInit & { keyCode?: number; which?: number },
): Event {
  const KeyboardEventCtor = view?.KeyboardEvent ?? globalThis.KeyboardEvent;
  if (typeof KeyboardEventCtor === 'function') {
    try {
      return new KeyboardEventCtor(type, init);
    } catch {
      // Fall through to generic Event
    }
  }
  return createEventCompat(view, type, {
    bubbles: init.bubbles ?? true,
    cancelable: init.cancelable ?? true,
    composed: init.composed ?? true,
  });
}

export function safeQuerySelector<T extends Element = Element>(
  root: ParentNode | null | undefined,
  selector: string,
): T | null {
  if (!root || typeof root.querySelector !== 'function') {
    return null;
  }
  try {
    return root.querySelector<T>(selector);
  } catch {
    return null;
  }
}

export function safeQuerySelectorAll<T extends Element = Element>(
  root: ParentNode | null | undefined,
  selector: string,
): T[] {
  if (!root || typeof root.querySelectorAll !== 'function') {
    return [];
  }
  try {
    return Array.from(root.querySelectorAll<T>(selector));
  } catch {
    return [];
  }
}

export function waitForCondition<T>(
  fn: () => T | null | undefined | false,
  opts?: { timeoutMs?: number; intervalMs?: number; root?: Node },
): Promise<T | null> {
  const evaluate = (): T | null => {
    try {
      const value = fn();
      if (value !== null && value !== undefined && value !== false) {
        return value;
      }
    } catch {
      // Ignore transient evaluation errors while DOM settles
    }
    return null;
  };

  const immediate = evaluate();
  if (immediate !== null) {
    return Promise.resolve(immediate);
  }

  const timeoutMs = opts?.timeoutMs ?? 5000;
  const intervalMs = Math.max(10, opts?.intervalMs ?? 50);

  if (timeoutMs <= 0) {
    return Promise.resolve(null);
  }

  return new Promise<T | null>((resolve) => {
    let settled = false;
    let observer: MutationObserver | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = (): void => {
      if (observer) {
        try {
          observer.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        observer = null;
      }
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (deadlineTimer !== null) {
        clearTimeout(deadlineTimer);
        deadlineTimer = null;
      }
    };

    const finish = (value: T | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(value);
    };

    const check = (): void => {
      const value = evaluate();
      if (value !== null) {
        finish(value);
      }
    };

    const observeTarget =
      opts?.root ??
      (typeof globalThis.document !== 'undefined'
        ? globalThis.document.documentElement ?? globalThis.document
        : undefined);
    const view = getWindowForNode(observeTarget);
    const MutationObserverCtor =
      view?.MutationObserver ?? globalThis.MutationObserver;

    if (observeTarget && typeof MutationObserverCtor === 'function') {
      try {
        observer = new MutationObserverCtor(() => {
          check();
        });
        observer.observe(observeTarget, {
          childList: true,
          subtree: true,
          attributes: true,
          characterData: true,
        });
      } catch {
        observer = null;
      }
    }

    pollTimer = setInterval(check, intervalMs);
    deadlineTimer = setTimeout(() => {
      check();
      finish(null);
    }, timeoutMs);
  });
}

export function waitForSelector<T extends Element = Element>(
  engine: SelectorEngine,
  spec: SelectorSpec,
  opts?: { timeoutMs?: number; root?: ParentNode },
): Promise<SelectorMatch<T> | null> {
  return waitForCondition(
    () => engine.queryOne<T>(spec, opts?.root),
    {
      timeoutMs: opts?.timeoutMs,
      root: opts?.root as Node | undefined,
    },
  );
}

export function safeClick(el: Element): void {
  const view = getWindowForNode(el);
  const commonInit: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    button: 0,
    buttons: 1,
  };

  el.dispatchEvent(createPointerEventCompat(view, 'pointerdown', commonInit));
  el.dispatchEvent(createMouseEventCompat(view, 'mousedown', commonInit));
  el.dispatchEvent(
    createPointerEventCompat(view, 'pointerup', { ...commonInit, buttons: 0 }),
  );
  el.dispatchEvent(
    createMouseEventCompat(view, 'mouseup', { ...commonInit, buttons: 0 }),
  );

  const htmlEl = el as HTMLElement;
  if (typeof htmlEl.click === 'function') {
    htmlEl.click();
  } else {
    el.dispatchEvent(
      createMouseEventCompat(view, 'click', { ...commonInit, buttons: 0 }),
    );
  }
}

export function setStandardInput(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const view = getWindowForNode(el);
  if (typeof el.focus === 'function') {
    try {
      el.focus();
    } catch {
      // Ignore focus errors in detached/headless DOMs
    }
  }

  let applied = false;
  const protoCandidates: unknown[] = [Object.getPrototypeOf(el)];
  if (view?.HTMLInputElement?.prototype) {
    protoCandidates.push(view.HTMLInputElement.prototype);
  }
  if (view?.HTMLTextAreaElement?.prototype) {
    protoCandidates.push(view.HTMLTextAreaElement.prototype);
  }

  for (const proto of protoCandidates) {
    if (!proto || typeof proto !== 'object') {
      continue;
    }
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && typeof descriptor.set === 'function') {
      try {
        descriptor.set.call(el, value);
        applied = true;
        break;
      } catch {
        // Try next prototype
      }
    }
  }

  if (!applied) {
    el.value = value;
  }

  el.dispatchEvent(
    createInputEventCompat(view, 'input', {
      bubbles: true,
      cancelable: true,
      composed: true,
      inputType: 'insertText',
      data: value,
    }),
  );
  el.dispatchEvent(
    createEventCompat(view, 'change', { bubbles: true, cancelable: false }),
  );
}

function selectAllContents(el: HTMLElement, doc: Document): void {
  const view = doc.defaultView;
  const selection =
    (typeof doc.getSelection === 'function' ? doc.getSelection() : null) ??
    (view && typeof view.getSelection === 'function' ? view.getSelection() : null);
  if (!selection || typeof doc.createRange !== 'function') {
    return;
  }
  try {
    const range = doc.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch {
    // Selection APIs may be partially implemented in lightweight DOMs
  }
}

function verifyInsertedText(
  el: HTMLElement,
  text: string,
  clearFirst: boolean,
  strictMatch = false,
): boolean {
  const expected = normalizeText(text);
  const actual = normalizeText(el.textContent);

  if (expected === '') {
    return clearFirst ? actual === '' : true;
  }

  if (strictMatch && clearFirst) {
    if (actual === expected) {
      return true;
    }
    const lines = text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => normalizeText(line))
      .filter((line) => line.length > 0);
    if (lines.length > 1) {
      return actual === lines.join('') || actual === lines.join(' ');
    }
    return false;
  }

  if (actual.includes(expected)) {
    return true;
  }

  // Multi-line block DOM (<p>line1</p><p>line2</p>) concatenates without spaces in textContent.
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => normalizeText(line))
    .filter((line) => line.length > 0);

  if (lines.length > 1) {
    return lines.every((line) => actual.includes(line));
  }

  return false;
}

export function setRichTextInput(
  el: HTMLElement,
  text: string,
  opts?: { mode?: 'lexical' | 'gmail'; clearFirst?: boolean },
): boolean {
  const doc = el.ownerDocument ?? globalThis.document;
  const view = getWindowForNode(el);
  const mode =
    opts?.mode ??
    (el.getAttribute('data-lexical-editor') === 'true' ? 'lexical' : 'gmail');
  const clearFirst = opts?.clearFirst !== false;

  if (typeof el.focus === 'function') {
    try {
      el.focus();
    } catch {
      // Ignore focus errors in headless DOMs
    }
  }

  const docWithExec = doc as Document & {
    execCommand?: (
      commandId: string,
      showUI?: boolean,
      value?: string,
    ) => boolean;
  };

  if (clearFirst && normalizeText(el.textContent).length > 0) {
    selectAllContents(el, doc);
    if (typeof docWithExec.execCommand === 'function') {
      try {
        docWithExec.execCommand('selectAll', false);
        docWithExec.execCommand('delete', false);
      } catch {
        // Ignore execCommand delete errors
      }
    }
    if (normalizeText(el.textContent).length > 0) {
      el.dispatchEvent(
        createInputEventCompat(view, 'beforeinput', {
          bubbles: true,
          cancelable: true,
          composed: true,
          inputType: 'deleteContentBackward',
          data: null,
        }),
      );
      while (el.firstChild) {
        el.removeChild(el.firstChild);
      }
    }
  }

  if (clearFirst && text === '') {
    return verifyInsertedText(el, '', true);
  }

  let execWorked = false;
  let execMutatedDom = false;

  if (typeof docWithExec.execCommand === 'function') {
    try {
      const beforeText = normalizeText(el.textContent);
      const result = docWithExec.execCommand('insertText', false, text);
      const afterText = normalizeText(el.textContent);
      execMutatedDom = afterText !== beforeText && afterText.length > beforeText.length;
      if (
        (result || execMutatedDom) &&
        verifyInsertedText(el, text, clearFirst, false)
      ) {
        execWorked = true;
      }
    } catch {
      execWorked = false;
    }
  }

  if (execWorked) {
    return true;
  }

  // Never layer a second insertion mechanism on top of text that execCommand already wrote
  // (prevents duplicate/concatenated messages in Lexical multi-line composers).
  if (execMutatedDom && verifyInsertedText(el, text, false, false)) {
    return true;
  }

  // For Lexical editors (e.g. WhatsApp Web), execCommand('insertText') can fail
  // in unfocused tabs; try a synthetic ClipboardEvent('paste') before falling
  // back to manual DOM insertion.
  if (mode === 'lexical' && text !== '') {
    if (clearFirst && normalizeText(el.textContent).length > 0) {
      selectAllContents(el, doc);
    }
    const beforePasteText = normalizeText(el.textContent);
    try {
      const DataTransferCtor =
        view?.DataTransfer ??
        (globalThis as unknown as { DataTransfer?: typeof DataTransfer })
          .DataTransfer;
      const ClipboardEventCtor =
        view?.ClipboardEvent ??
        (globalThis as unknown as { ClipboardEvent?: typeof ClipboardEvent })
          .ClipboardEvent;

      if (
        typeof DataTransferCtor === 'function' &&
        typeof ClipboardEventCtor === 'function'
      ) {
        const clipboardData = new DataTransferCtor();
        clipboardData.setData('text/plain', text);
        const pasteEvent = new ClipboardEventCtor('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData,
        });
        el.dispatchEvent(pasteEvent);

        const afterPasteText = normalizeText(el.textContent);
        if (
          pasteEvent.defaultPrevented ||
          (afterPasteText !== beforePasteText &&
            verifyInsertedText(el, text, clearFirst, false))
        ) {
          return true;
        }
      }
    } catch {
      // ClipboardEvent / DataTransfer may be unavailable or restricted; fall through
    }
  }

  // Fallback path: dispatch beforeinput, write clean DOM nodes, dispatch input & change.
  el.dispatchEvent(
    createInputEventCompat(view, 'beforeinput', {
      bubbles: true,
      cancelable: true,
      composed: true,
      inputType: 'insertText',
      data: text,
    }),
  );

  if (clearFirst) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  const lines = text.replace(/\r\n?/g, '\n').split('\n');

  if (mode === 'lexical') {
    for (const line of lines) {
      const p = doc.createElement('p');
      if (line.length > 0) {
        const span = doc.createElement('span');
        span.setAttribute('data-lexical-text', 'true');
        span.textContent = line;
        p.appendChild(span);
      } else {
        p.appendChild(doc.createElement('br'));
      }
      el.appendChild(p);
    }
  } else {
    for (const line of lines) {
      const p = doc.createElement('p');
      if (line.length > 0) {
        p.textContent = line;
      } else {
        p.appendChild(doc.createElement('br'));
      }
      el.appendChild(p);
    }
  }

  el.dispatchEvent(
    createInputEventCompat(view, 'input', {
      bubbles: true,
      cancelable: true,
      composed: true,
      inputType: 'insertText',
      data: text,
    }),
  );
  el.dispatchEvent(
    createEventCompat(view, 'change', { bubbles: true, cancelable: false }),
  );

  return verifyInsertedText(el, text, clearFirst);
}

function getKeyMeta(key: string): { code: string; keyCode: number } {
  switch (key) {
    case 'Enter':
      return { code: 'Enter', keyCode: 13 };
    case 'Escape':
      return { code: 'Escape', keyCode: 27 };
    case 'Tab':
      return { code: 'Tab', keyCode: 9 };
    case 'Backspace':
      return { code: 'Backspace', keyCode: 8 };
    case 'ArrowUp':
      return { code: 'ArrowUp', keyCode: 38 };
    case 'ArrowDown':
      return { code: 'ArrowDown', keyCode: 40 };
    case 'ArrowLeft':
      return { code: 'ArrowLeft', keyCode: 37 };
    case 'ArrowRight':
      return { code: 'ArrowRight', keyCode: 39 };
    case ' ':
      return { code: 'Space', keyCode: 32 };
    default: {
      if (key.length === 1) {
        const upper = key.toUpperCase();
        const codePoint = upper.charCodeAt(0);
        if (codePoint >= 65 && codePoint <= 90) {
          return { code: `Key${upper}`, keyCode: codePoint };
        }
        if (codePoint >= 48 && codePoint <= 57) {
          return { code: `Digit${upper}`, keyCode: codePoint };
        }
        return { code: key, keyCode: key.charCodeAt(0) };
      }
      return { code: key, keyCode: 0 };
    }
  }
}

export function pressKey(
  el: Element,
  key: string,
  opts?: {
    ctrlKey?: boolean;
    metaKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
  },
): void {
  const view = getWindowForNode(el);
  const { code, keyCode } = getKeyMeta(key);
  const init: KeyboardEventInit & { keyCode?: number; which?: number } = {
    key,
    code,
    keyCode,
    which: keyCode,
    bubbles: true,
    cancelable: true,
    composed: true,
    ctrlKey: Boolean(opts?.ctrlKey),
    metaKey: Boolean(opts?.metaKey),
    shiftKey: Boolean(opts?.shiftKey),
    altKey: Boolean(opts?.altKey),
  };

  el.dispatchEvent(createKeyboardEventCompat(view, 'keydown', init));
  el.dispatchEvent(createKeyboardEventCompat(view, 'keyup', init));
}
