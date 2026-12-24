# Selector Engine & Maintainer Runbook

This runbook documents the 3-tier DOM selector engine, exact WhatsApp Web and Gmail selector inventories, rich-text input and parsing mechanics, and the workflow for patching DOM drift.

> **Verification status:** Automated unit/protocol tests (`bun test`) and headless Chrome 159 fixture tests (`bun tests/chrome-smoke.ts`) pass against primary and degraded HTML fixtures in `tests/fixtures/`. Live signed-in `web.whatsapp.com` and `mail.google.com` sessions require a manual `diagnose_dom` run after loading the unpacked extension to confirm current live DOM parity.

---

## 1. 3-Tier Selector Engine

Implemented in `packages/adapters/src/selector-engine.ts` (`SelectorEngine`).

Each DOM target is defined as a `SelectorSpec` with an ordered `candidates` array tagged by tier:

1. **`data`** — App-owned data attributes (`data-testid`, `data-id`, `data-icon`, `data-lexical-editor`, `data-legacy-thread-id`, `data-message-id`, `gh`, `peoplekit-id`, `data-tooltip`).
2. **`aria`** — Accessibility landmarks, roles, and labels (`[role="main"]`, `[role="row"]`, `[aria-label*="..."]`, `[role="textbox"]`).
3. **`structural`** — Stable IDs, HTML tags, or legacy class fallbacks (`#pane-side`, `#main`, `table tbody tr`, `input[name="q"]`, `.Am.Al.editable`).

### Resolution & Health Rules

- `queryOne(spec, root)` and `queryAll(spec, root)` test candidates in declared order and return on the first match. Invalid or unsupported CSS selectors (such as `:has()` in minimal DOMs) are caught and skipped.
- `diagnose(specs, root)` runs `queryAll` across all specs and sets `degraded: true` if either:
  - any spec with `required: true` has 0 matches (`missingRequired.length > 0`), **or**
  - any spec that defines at least one `data` or `aria` candidate only matched on a `structural` candidate.

---

## 2. WhatsApp Web Selector Inventory

Defined in `WHATSAPP_SELECTORS` (`packages/adapters/src/whatsapp-adapter.ts`).

| Key | Base `required` | Candidates (in priority order) |
| --- | --- | --- |
| `appLoaded` | `true` | `data`: `[data-testid="chat-list"]`<br>`aria`: `[aria-label="Chat list"]`<br>`structural`: `#pane-side` |
| `qrCode` | `false` | `data`: `[data-testid="qrcode"]`<br>`aria`: `canvas[aria-label*="Scan" i]`<br>`data`: `[data-ref]` |
| `chatRows` | `true` | `data`: `[data-testid="cell-frame-container"]`<br>`aria`: `#pane-side [role="listitem"]`<br>`aria`: `#pane-side [role="row"]` |
| `searchBox` | `true` | `data`: `[data-testid="chat-list-search"]`<br>`data`: `#side [data-lexical-editor="true"]`<br>`aria`: `#side [contenteditable="true"][role="textbox"]`<br>`structural`: `#side [contenteditable="true"]` |
| `searchClear` | `false` | `data`: `[data-testid="search-clear"]`<br>`aria`: `#side button[aria-label*="Cancel search" i]`<br>`aria`: `#side button[aria-label*="Clear" i]` |
| `conversationPanel` | `false` | `data`: `[data-testid="conversation-panel-wrapper"]`<br>`structural`: `#main`<br>`structural`: `[role="application"] #main` |
| `conversationHeader` | `false` | `data`: `[data-testid="conversation-header"]`<br>`structural`: `#main header` |
| `messageRows` | `false` | `data`: `#main [data-id]`<br>`data`: `#main [data-testid="msg-container"]`<br>`aria`: `#main [role="row"]` |
| `composeBox` | `false` | `data`: `[data-testid="conversation-compose-box-input"]`<br>`data`: `#main footer [data-lexical-editor="true"]`<br>`aria`: `#main footer [role="textbox"][contenteditable="true"]`<br>`structural`: `#main footer [contenteditable="true"]` |
| `sendButton` | `false` | `data`: `#main footer span[data-icon="wds-ic-send-filled"]`<br>`data`: `#main footer button[data-testid="send"]`<br>`data`: `#main footer [data-testid="send"]`<br>`data`: `#main footer span[data-icon="send"]`<br>`aria`: `#main footer button[aria-label*="Send" i]` |

**State-dependent `required` overrides in `WhatsAppAdapter.diagnose()`:**
- `qr_login`: only `qrCode` is required.
- `loading`: only `appLoaded` is required.
- `chat_open`: `appLoaded`, `chatRows`, `searchBox`, `conversationPanel`, `conversationHeader`, and `composeBox` are required.
- `chat_list`: uses base `required` flags (`appLoaded`, `chatRows`, `searchBox`).

### Lexical Editor Input Pipeline

WhatsApp Web uses Lexical (`[data-lexical-editor="true"]`) for search and message composition. `setRichTextInput(el, text, { mode: 'lexical', clearFirst: true })` in `packages/adapters/src/dom-actions.ts` runs three stages in sequence, stopping as soon as `verifyInsertedText()` confirms the DOM matches:

1. **`execCommand`:** Focuses the element, selects all contents when `clearFirst` is true, and executes `document.execCommand('insertText', false, text)` (or `execCommand('delete', false)` when clearing to empty).
2. **Synthetic `ClipboardEvent('paste')`:** When `execCommand` fails in an unfocused tab and `text` is non-empty, constructs a `DataTransfer` with `text/plain` and dispatches a bubbling, cancelable `ClipboardEvent('paste')` on the editor.
3. **`InputEvent` + DOM fallback:** Dispatches `beforeinput` (`inputType: 'insertText'`), clears child nodes, appends `<p><span data-lexical-text="true">line</span></p>` per line (`<p><br></p>` for empty lines), and dispatches `input` and `change`.

### Message Parsing (`data-id` and `data-pre-plain-text`)

- **Direction (`data-id`):** `WhatsAppAdapter.readMessages()` checks the `data-id` prefix first: `true_` maps to `out`, `false_` maps to `in`. Fallbacks inspect `.message-out` / `[data-testid="tail-out"]` and `.message-in` / `[data-testid="tail-in"]`, defaulting to `system`.
- **Timestamp & Sender (`data-pre-plain-text`):** `parsePrePlainText()` parses `[timestamp] Sender:` (or `[timestamp] Sender`) from `[data-pre-plain-text]`.
  - Timestamp fallback: `[data-testid="msg-time"]`, then `[data-testid="msg-meta"]`.
  - Sender fallback: `'You'` for outgoing, `'System'` for system messages, or `[data-testid="author"]` / `[data-testid="msg-author"]` / `span[aria-label$=":"]` / active chat name for incoming messages.
- **Quoted replies:** `[data-testid="quoted-message"]` is extracted into `quotedText` and excluded when collecting `.selectable-text` body nodes.
- **Send verification:** `sendMessage()` clicks the resolved `sendButton` (or falls back to `Enter` on `composeBox`), then waits up to 1500ms for either the composer to clear or the `messageRows` count to increase.

---

## 3. Gmail Web Selector Inventory

Defined in `GMAIL_SELECTORS` (`packages/adapters/src/gmail-adapter.ts`).

| Key | Base `required` | Candidates (in priority order) |
| --- | --- | --- |
| `mainRegion` | `true` | `aria`: `[role="main"]`<br>`data`: `div[gh="tl"]` |
| `threadRows` | `false` | `data`: `[role="main"] [role="row"][data-legacy-thread-id]`<br>`aria`: `[role="main"] tr[role="row"]`<br>`aria`: `[role="main"] [role="row"]`<br>`structural`: `[role="main"] table tbody tr` |
| `searchInput` | `true` | `aria`: `form[role="search"] input[name="q"]`<br>`aria`: `input[aria-label*="Search mail" i]`<br>`structural`: `input[name="q"]` |
| `composeButton` | `true` | `data`: `[gh="cm"]`<br>`aria`: `[role="button"][aria-label*="Compose" i]`<br>`structural`: `div[role="button"].T-I-KE` |
| `composeDialog` | `false` | `aria`: `[role="dialog"][aria-label*="New Message" i]`<br>`aria`: `[role="dialog"]:has(input[name="subjectbox"])`<br>`aria`: `[role="dialog"]` |
| `composeTo` | `false` | `aria`: `input[aria-label*="To" i]`<br>`data`: `input[peoplekit-id]`<br>`aria`: `[role="combobox"]`<br>`structural`: `[name="to"]` |
| `composeCc` | `false` | `aria`: `input[aria-label*="Cc" i]`<br>`structural`: `[name="cc"]` |
| `composeBcc` | `false` | `aria`: `input[aria-label*="Bcc" i]`<br>`structural`: `[name="bcc"]` |
| `composeSubject` | `false` | `aria`: `input[aria-label*="Subject" i]`<br>`structural`: `input[name="subjectbox"]` |
| `composeBody` | `false` | `aria`: `div[aria-label*="Message Body" i][contenteditable="true"]`<br>`aria`: `[role="textbox"][contenteditable="true"]`<br>`structural`: `.Am.Al.editable[contenteditable="true"]` |
| `composeSend` | `false` | `aria`: `[role="button"][aria-label^="Send" i]`<br>`data`: `[data-tooltip^="Send" i]`<br>`aria`: `[role="button"][aria-label^="Send"]`<br>`aria`: `[role="button"][aria-label*="Send" i]`<br>`data`: `[data-tooltip*="Send" i]` |
| `threadSubject` | `false` | `data`: `[role="main"] h2[data-legacy-thread-id]`<br>`data`: `[role="main"] h2[data-thread-perm-id]`<br>`structural`: `[role="main"] h2` |
| `threadMessages` | `false` | `data`: `[role="main"] [data-message-id]`<br>`aria`: `[role="main"] [role="listitem"]`<br>`structural`: `[role="main"] .adn.ads` |
| `replyButton` | `false` | `aria`: `[role="main"] [role="button"][aria-label^="Reply" i]:not([aria-label*="all" i])`<br>`aria`: `[role="main"] span[role="link"][aria-label*="Reply" i]:not([aria-label*="all" i])`<br>`aria`: `[role="main"] span[role="link"][aria-label*="Reply" i]`<br>`data`: `[role="main"] [data-tooltip="Reply"]` |
| `replyAllButton` | `false` | `aria`: `[role="main"] [role="button"][aria-label*="Reply all" i]`<br>`data`: `[role="main"] [data-tooltip*="Reply all" i]`<br>`aria`: `[role="main"] [role="button"][aria-label*="Reply all"]` |
| `replyBody` | `false` | `aria`: `[role="main"] div[aria-label*="Message Body" i][contenteditable="true"]`<br>`aria`: `[role="main"] [role="textbox"][contenteditable="true"]` |
| `replySend` | `false` | `aria`: `[role="main"] [role="button"][aria-label^="Send" i]`<br>`data`: `[role="main"] [data-tooltip^="Send" i]`<br>`aria`: `[role="main"] [role="button"][aria-label^="Send"]`<br>`aria`: `[role="main"] [role="button"][aria-label*="Send" i]`<br>`data`: `[role="main"] [data-tooltip*="Send" i]` |

**State-dependent `required` overrides in `GmailAdapter.diagnose()`:**
- `login`: none required.
- `loading`: only `mainRegion` is required.
- `thread_view`: `mainRegion`, `searchInput`, `composeButton`, `threadSubject`, and `threadMessages` are required.
- `thread_list`: uses base `required` flags (`mainRegion`, `searchInput`, `composeButton`).

### Gmail DOM Handling Details

- **Compose dialog isolation:** `fillComposeDialog()` snapshots existing `[role="dialog"]` elements before clicking `composeButton`, then waits up to 3000ms for a newly appearing visible dialog. All subsequent field lookups (`composeTo`, `composeCc`, `composeBcc`, `composeSubject`, `composeBody`, `composeSend`) are scoped to that dialog. When `composeButton` is absent (e.g., compose-only fixtures), it falls back to an existing visible dialog only if `isCleanComposeDialog()` confirms empty `To` fields and no visible recipient chips (`[data-hovercard-id]`, `.vR`, `[role="listbox"] [role="option"]`).
- **Hidden Cc/Bcc detection:** `revealOptionalRecipientField()` checks whether `composeCc` / `composeBcc` is already visible inside the dialog. If hidden, it locates a visible reveal trigger matching `[aria-label*="Add Cc" i]`, `[data-tooltip*="Add Cc" i]`, `[aria-label*="Cc recipients" i]` (or the Bcc equivalents, or a visible `span[role="link"], button, [role="button"]` with exact text `Cc` / `Bcc`), clicks it, and waits up to 1000ms for the field to become visible.
- **Safe collapsed message expansion:** During `readThread({ expandCollapsed: true })`, the adapter checks `findVisibleMessageBody(item)` (`.a3s, [data-message-body], [data-testid="message-body"]` filtered by `isElementVisible`) and skips any message that already has a visible body so it never clicks interactive buttons inside expanded messages. Collapsed items are expanded by clicking `item` (if `aria-expanded="false"`, `.kv`, or `.kQ`), `.kv, .kQ`, a non-button direct child with `aria-expanded="false"`, or `.gE, .ads > div:first-child`.
- **Quoted reply stripping:** When `includeQuoted` is `false` (default), `readThread()` clones the body element and removes `.gmail_quote, .gmail_extra, .gmail_quote_container, blockquote` before running `extractCleanBodyText()` (which also strips `STYLE`, `SCRIPT`, and `NOSCRIPT` elements).
- **Send verification:** `sendEmail()` waits up to 1500ms for the compose dialog to detach/hide, a visible `[role="alert"], [role="status"]` matching `message sent`, or an error alert (`[role="alertdialog"]` or non-status `[role="alert"]`).

---

## 4. Diagnosing & Patching DOM Drift (2-Minute Runbook)

1. **Run `diagnose_dom`:**
   - In Chrome: click **Open Assistant Panel** → expand **Advanced & Troubleshooting** → click **Check Page Health**.
   - Via MCP: call `diagnose_dom` (optionally passing `{ "app": "whatsapp" }` or `{ "app": "gmail" }`).
2. **Read the failing keys:**
   - Look for `DEGRADED`, `Missing required: ...`, any `MISS` line, or a key that dropped to `structural`.
   - Confirm `pageState` matches what is actually on screen (e.g., `chat_open` vs `chat_list`, `thread_view` vs `thread_list`).
3. **Inspect the live DOM in DevTools:**
   - Right-click the element in WhatsApp Web or Gmail → **Inspect**.
   - Prefer stable `data-*` attributes first, then semantic `aria-*` / `role` attributes, and only add a `structural` selector as a last-resort fallback.
4. **Patch the adapter selector list:**
   - WhatsApp Web: update `WHATSAPP_SELECTORS` in `packages/adapters/src/whatsapp-adapter.ts`.
   - Gmail Web: update `GMAIL_SELECTORS` in `packages/adapters/src/gmail-adapter.ts`.
   - Keep older selectors below new candidates when gradual rollouts serve both DOM variants.
5. **Update fixtures to match:**
   - Primary fixtures: `tests/fixtures/whatsapp.html`, `tests/fixtures/gmail.html`.
   - Degraded fallback fixtures: `tests/fixtures/whatsapp-degraded.html`, `tests/fixtures/gmail-degraded.html`.
6. **Build and verify:**

```bash
bun scripts/build.ts
./node_modules/.bin/tsc --noEmit
bun test
bun tests/chrome-smoke.ts
```

7. **Re-probe live tabs:**
   - Click **Reload** on Message Browser in `chrome://extensions`, reload your WhatsApp Web / Gmail tab, and re-run `diagnose_dom` to confirm `HEALTHY` (`degraded: false`, `missingRequired: []`).
