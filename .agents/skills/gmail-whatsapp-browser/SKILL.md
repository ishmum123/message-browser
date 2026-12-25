---
name: gmail-whatsapp-browser
description: Fast, low-token recipes for reading, summarizing, drafting, and sending in Gmail (mail.google.com) and WhatsApp Web (web.whatsapp.com) using Antigravity /browser without wasting tokens on screenshots or DOM trial-and-error.
---

# Gmail & WhatsApp Web via `/browser` (Zero-Install, Low-Token Recipes)

Use these live-verified Chrome DOM recipes whenever reading, summarizing, drafting, or sending in **Gmail** (`mail.google.com`) or **WhatsApp Web** (`web.whatsapp.com`) with Antigravity `/browser`. Each recipe runs in a single JS evaluation and returns compact plain text.

## Golden Rules

1. **Never take screenshots just to read lists, threads, or messages.** Run the 1-shot JS extractors below and return compact text (~200–540 tokens per call vs. ~3,000+ tokens per screenshot).
2. **Always confirm before sending.** Draft first (`sendNow = false`), show the user the **recipient**, **subject** (for email), and **exact message text** in chat, and only click Send (`sendNow = true`) after the user confirms — unless they explicitly said *"send it now"*.
3. **Never fabricate messages, senders, or timestamps.** Report only what the extractors actually return. If a page is signed out (`[data-testid="qrcode"]` on WhatsApp Web or `accounts.google.com` / Google login form on Gmail), stop and ask the user to sign in once in Chrome.
4. **Summarize clearly in plain English.** Group inbox/chat summaries under **Urgent**, **Needs Reply**, and **FYI** (omit empty sections) with concrete deadlines, questions, and next steps.

---

## Gmail (`mail.google.com`) Live-Verified Recipes

### 1. List Inbox / Unread Threads (1-Line Compact Output)

Set `unreadOnly = true` for unread triage, or navigate first via `location.hash = '#inbox'` (`#sent`, `#drafts`, `#starred`, `#all`).

```javascript
(() => {
  const unreadOnly = false, limit = 20;
  const clean = (s) => (s || '').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  if (/accounts\.google\.com/i.test(location.href) || document.querySelector('input[type="password"], input[name="identifier"]')) {
    return 'NOT_SIGNED_IN: Please sign in to mail.google.com in Chrome and try again.';
  }
  const main = document.querySelector('[role="main"], div[gh="tl"]');
  if (!main) return 'LOADING: Gmail main region not ready yet.';
  const raw = [...main.querySelectorAll('[role="row"][data-legacy-thread-id]')];
  const rows = (raw.length ? raw : [...main.querySelectorAll('tr[role="row"], [role="row"]')]).filter(
    (el, _, arr) => !arr.some((p) => p !== el && p.contains(el))
  );
  const items = rows.map((row, idx) => {
    const id = clean(row.getAttribute('data-legacy-thread-id') || row.getAttribute('data-thread-id') || row.querySelector('[data-legacy-thread-id]')?.getAttribute('data-legacy-thread-id')) || `row-${idx + 1}`;
    const unread = row.getAttribute('data-unread') === 'true' || row.classList.contains('zE') || (!row.classList.contains('yO') && /\bunread\b/i.test(row.getAttribute('aria-label') || ''));
    const senders = [...new Set([...row.querySelectorAll('[email], .yX .zF, .yX .yP')].map((e) => clean(e.getAttribute('name') || e.textContent || e.getAttribute('email'))).filter(Boolean))];
    const subj = clean(row.querySelector('.bog, .bqe')?.textContent);
    const snip = clean(row.querySelector('.y2')?.textContent).replace(/^[\s\-–—]+/, '');
    const timeEl = row.querySelector('td.xW span[title]') || row.querySelector('td.xW') || [...row.querySelectorAll('span[title]')].find((e) => !e.hasAttribute('email') && !/\bstar/i.test(e.title));
    const time = clean(timeEl?.getAttribute('title') || timeEl?.textContent);
    return { idx, id, unread, sender: senders.join(', ') || '(unknown)', subj, snip, time };
  }).filter((t) => (!unreadOnly || t.unread) && (t.subj || t.sender));
  if (!items.length) return unreadOnly ? 'No unread threads in current view.' : 'No threads found.';
  return items.slice(0, limit).map((t, i) =>
    `${i + 1}. [${t.unread ? 'UNREAD' : 'read'}] (${t.id}) ${t.sender} | ${t.subj}${t.snip ? ' — ' + t.snip : ''} | ${t.time}`
  ).join('\n');
})();
```

### 2. Search Gmail

Uses `form[role="search"] input[name="q"]` plus `#search/<encoded>` hash navigation, then waits for results so you can immediately run Recipe 1.

```javascript
(async () => {
  const query = 'is:unread';
  const before = [...document.querySelectorAll('[role="main"] tr[role="row"]')].map((r) => r.textContent).join('|');
  const input = document.querySelector('form[role="search"] input[name="q"], input[aria-label*="Search mail" i], input[name="q"]');
  if (input) {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, query);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: query, inputType: 'insertText' }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
  }
  const hash = '#search/' + encodeURIComponent(query);
  if (location.hash !== hash) location.hash = hash;
  const end = Date.now() + 2000;
  while (Date.now() < end) {
    const rows = document.querySelectorAll('[role="main"] tr[role="row"]');
    const sig = [...rows].map((r) => r.textContent).join('|');
    if (rows.length && sig !== before) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return `SEARCH_READY: "${query}" (${document.querySelectorAll('[role="main"] tr[role="row"]').length} rows visible). Run Recipe 1 to list.`;
})();
```

### 3. Open & Read Thread Cleanly (Strip Quoted History Noise)

- **Gotcha**: Never blindly click `[aria-expanded="false"]` inside messages — that opens unrelated *"Show details"* menus! Only expand collapsed items that lack a visible `.a3s` body.
- Clone `.a3s` and strip `.gmail_quote, .gmail_extra, .gmail_quote_container, blockquote` to cut ~80% repeated reply noise.

```javascript
(async () => {
  const target = { threadId: '', subjectContains: '', index: null }; // leave all empty to read already-open thread
  const clean = (s) => (s || '').replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const isVis = (el) => el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const dedupe = (els) => els.filter((el, _, arr) => !arr.some((p) => p !== el && p.contains(el)));

  if (target.threadId || target.subjectContains || Number.isInteger(target.index)) {
    const rows = dedupe([...document.querySelectorAll('[role="main"] tr[role="row"], [role="main"] [role="row"][data-legacy-thread-id]')]);
    const row = target.threadId
      ? rows.find((r) => r.getAttribute('data-legacy-thread-id') === target.threadId || r.querySelector(`[data-legacy-thread-id="${CSS.escape(target.threadId)}"]`))
      : target.subjectContains
        ? rows.find((r) => clean(r.textContent).toLowerCase().includes(target.subjectContains.toLowerCase()))
        : rows[target.index];
    if (!row) return 'NOT_FOUND: Matching thread row not visible.';
    (row.querySelector('.bog, .bqe, [data-thread-id]') || row).click();
    const end = Date.now() + 2500;
    while (Date.now() < end && !document.querySelector('[role="main"] [data-message-id], [role="main"] [role="listitem"]')) {
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  const getMsgs = () => {
    const m = [...document.querySelectorAll('[role="main"] [data-message-id]')];
    return dedupe(m.length ? m : [...document.querySelectorAll('[role="main"] [role="listitem"]')]);
  };
  let clicked = false;
  for (const item of getMsgs()) {
    if ([...item.querySelectorAll('.a3s, [data-message-body]')].some(isVis)) continue;
    const trig = (item.getAttribute('aria-expanded') === 'false' || item.matches('.kv, .kQ'))
      ? item
      : item.querySelector('.kv, .kQ') || [...item.children].find((c) => c.getAttribute('aria-expanded') === 'false' && c.tagName !== 'BUTTON' && c.getAttribute('role') !== 'button') || item.querySelector('.gE');
    if (trig) { trig.click(); clicked = true; }
  }
  if (clicked) await new Promise((r) => setTimeout(r, 200));

  const subject = clean(document.querySelector('[role="main"] h2[data-legacy-thread-id], [role="main"] h2')?.textContent);
  const out = getMsgs().map((item, i) => {
    const bodyEl = [...item.querySelectorAll('.a3s, [data-message-body]')].find(isVis) || item.querySelector('.a3s, [data-message-body]');
    const senderEl = item.querySelector('.gD[email], .gD, [email]');
    const sender = clean(senderEl?.getAttribute('name') || senderEl?.textContent) + (senderEl?.getAttribute('email') ? ` <${senderEl.getAttribute('email')}>` : '');
    const dateEl = item.querySelector('.g3') || [...item.querySelectorAll('span[title]')].find((e) => e !== senderEl && !e.hasAttribute('email') && (!bodyEl || !bodyEl.contains(e)));
    const date = clean(dateEl?.getAttribute('title') || dateEl?.textContent);
    let body = '';
    if (bodyEl) {
      const clone = bodyEl.cloneNode(true);
      clone.querySelectorAll('.gmail_quote, .gmail_extra, .gmail_quote_container, blockquote, style, script, noscript').forEach((n) => n.remove());
      body = (clone.innerText || clone.textContent || '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }
    const atts = [...new Set([...item.querySelectorAll('.aV3, [download_url]')].map((a) => {
      const dl = a.getAttribute('download_url');
      let name = a.textContent;
      if (dl) { try { name = decodeURIComponent(dl.split(':')[1] || ''); } catch { name = dl.split(':')[1] || name; } }
      return clean(name);
    }).filter(Boolean))];
    return `--- Message ${i + 1} | ${sender} | ${date}${atts.length ? ' | Attachments: ' + atts.join(', ') : ''} ---\n${body}`;
  });
  return `Subject: ${subject}\n\n${out.join('\n\n')}`;
})();
```

### 4. Compose Draft / Send New Email

- **Critical gotchas**:
  1. Gmail pre-mounts a **hidden** `[role="dialog"]` in the DOM, and docked compose windows may omit `role="dialog"` altogether — always snapshot existing visible compose containers first, then wait for a **newly visible** container wrapping a visible `input[name="subjectbox"]`.
  2. Match the Send button with prefix `aria-label^="Send" i` (never `*=` first), so you don't accidentally click *"More send options"*.

```javascript
(async () => {
  const to = 'alex@example.com', subject = 'Quick update', body = 'Hi Alex,\n\nSharing a quick update.', sendNow = false;
  const isVis = (el) => el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const findDialogs = () => {
    const out = new Set();
    document.querySelectorAll('[role="dialog"]').forEach((d) => {
      if (isVis(d) && (/new\s+message/i.test(d.getAttribute('aria-label') || '') || d.querySelector('input[name="subjectbox"]'))) out.add(d);
    });
    if (!out.size) {
      document.querySelectorAll('input[name="subjectbox"]').forEach((s) => {
        if (!isVis(s)) return;
        const box = s.closest('[role="dialog"], [role="region"], .M9, .nH.Hd') || s.closest('form')?.parentElement;
        if (isVis(box)) out.add(box);
      });
    }
    return [...out];
  };
  const setVal = (el, v) => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, v);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: v, inputType: 'insertText' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const before = new Set(findDialogs());
  const composeBtn = document.querySelector('div[role="button"].T-I-KE, [gh="cm"], [role="button"][aria-label*="Compose" i]');
  if (!composeBtn) return 'ERROR: Gmail Compose button not found.';
  composeBtn.click();

  let dialog = null;
  const end = Date.now() + 4000;
  while (Date.now() < end && !dialog) {
    dialog = findDialogs().find((d) => !before.has(d)) || null;
    if (!dialog) await new Promise((r) => setTimeout(r, 80));
  }
  if (!dialog) return 'ERROR: New compose dialog did not appear.';

  const toEl = [...dialog.querySelectorAll('input[aria-label*="To" i], input[peoplekit-id], [role="combobox"], [name="to"]')].find(isVis);
  const subjEl = [...dialog.querySelectorAll('input[name="subjectbox"], input[aria-label*="Subject" i]')].find(isVis);
  const bodyEl = [...dialog.querySelectorAll('div[aria-label*="Message Body" i][contenteditable="true"], [role="textbox"][contenteditable="true"]')].find(isVis);
  if (!toEl || !subjEl || !bodyEl) return 'ERROR: Missing To, Subject, or Message Body field.';

  for (const addr of to.split(',').map((s) => s.trim()).filter(Boolean)) {
    setVal(toEl, addr);
    toEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    toEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
    await new Promise((r) => setTimeout(r, 50));
  }
  setVal(subjEl, subject);
  bodyEl.focus();
  document.execCommand('selectAll', false);
  if (!document.execCommand('insertText', false, body)) {
    bodyEl.textContent = body;
    bodyEl.dispatchEvent(new InputEvent('input', { bubbles: true, data: body, inputType: 'insertText' }));
  }

  if (!sendNow) return `DRAFTED: To=${to} | Subject="${subject}" (open in Gmail, not sent).`;
  const sendBtn = [...dialog.querySelectorAll('[role="button"][aria-label^="Send" i], [data-tooltip^="Send" i]')].find(isVis);
  if (!sendBtn) return 'ERROR: Send button not found in compose dialog.';
  sendBtn.click();
  const verifyEnd = Date.now() + 2000;
  while (Date.now() < verifyEnd) {
    const err = [...document.querySelectorAll('[role="alertdialog"]')].find(isVis)?.textContent?.trim();
    if (err) return `ERROR: Gmail rejected send — ${err}`;
    const sentToast = [...document.querySelectorAll('[role="alert"], [role="status"]')].some((e) => isVis(e) && /\bmessage\s+sent\b/i.test(e.textContent || ''));
    if (!isVis(dialog) || sentToast) return `SENT: To=${to} | Subject="${subject}"`;
    await new Promise((r) => setTimeout(r, 100));
  }
  return 'ERROR: Send clicked but compose dialog stayed open — check Gmail for recipient/validation errors.';
})();
```

### 5. Reply in Open Thread

- **Gotcha**: Multi-message threads render older messages' Reply buttons first in the DOM — always click the **last** visible Reply button (and exclude `Reply all` unless `replyAll = true`).

```javascript
(async () => {
  const body = 'Thanks, that works for me!', replyAll = false, sendNow = false;
  const isVis = (el) => el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const lastVis = (sel) => [...document.querySelectorAll(sel)].filter(isVis).at(-1) || null;

  let bodyEl = lastVis('[role="main"] div[aria-label*="Message Body" i][contenteditable="true"], [role="main"] [role="textbox"][contenteditable="true"]');
  if (!bodyEl) {
    const btnSel = replyAll
      ? '[role="main"] [role="button"][aria-label*="Reply all" i], [role="main"] [data-tooltip*="Reply all" i]'
      : '[role="main"] [role="button"][aria-label^="Reply" i]:not([aria-label*="all" i]), [role="main"] span[role="link"][aria-label*="Reply" i]:not([aria-label*="all" i])';
    const replyBtn = lastVis(btnSel);
    if (!replyBtn) return 'ERROR: Reply button not found (make sure a thread is open).';
    replyBtn.click();
    const end = Date.now() + 2500;
    while (Date.now() < end && !bodyEl) {
      bodyEl = lastVis('[role="main"] div[aria-label*="Message Body" i][contenteditable="true"], [role="main"] [role="textbox"][contenteditable="true"]');
      if (!bodyEl) await new Promise((r) => setTimeout(r, 80));
    }
  }
  if (!bodyEl) return 'ERROR: Inline reply composer did not open.';

  bodyEl.focus();
  document.execCommand('selectAll', false);
  if (!document.execCommand('insertText', false, body)) {
    bodyEl.textContent = body;
    bodyEl.dispatchEvent(new InputEvent('input', { bubbles: true, data: body, inputType: 'insertText' }));
  }
  if (!sendNow) return 'DRAFTED: Inline reply populated in Gmail (not sent).';

  const sendBtn = lastVis('[role="main"] [role="button"][aria-label^="Send" i], [role="main"] [data-tooltip^="Send" i]');
  if (!sendBtn) return 'ERROR: Inline Send button not found.';
  sendBtn.click();
  return replyAll ? 'SENT: Reply All clicked.' : 'SENT: Reply clicked.';
})();
```

---

## WhatsApp Web (`web.whatsapp.com`) Live-Verified Recipes

### 1. List Chats (Skips "Archived" & "Locked chats" Folder Rows)

- **Gotcha**: WhatsApp's sidebar includes `"Archived"` and `"Locked chats"` utility rows that look like chat rows — skip rows with archived/lock icons or empty timestamp + preview.

```javascript
(() => {
  const unreadOnly = false, limit = 20;
  const clean = (s) => (s || '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  if (document.querySelector('[data-testid="qrcode"], canvas[aria-label*="Scan" i]')) {
    return 'NOT_SIGNED_IN: Please scan the WhatsApp Web QR code in Chrome and try again.';
  }
  const raw = [...document.querySelectorAll('[data-testid="cell-frame-container"]')];
  const rows = (raw.length ? raw : [...document.querySelectorAll('#pane-side [role="listitem"], #pane-side [role="row"]')]).filter(
    (el, _, arr) => !arr.some((p) => p !== el && p.contains(el))
  );
  const timeRe = /^(?:yesterday|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}:\d{2}(?:\s?[ap]\.?m\.?)?|\d{1,2}[\/.-]\d{1,2}(?:[\/.-]\d{2,4})?)$/i;
  const chats = [];
  for (const row of rows) {
    const titleEl = row.querySelector('[data-testid="cell-frame-title"] span[title], [data-testid="cell-frame-title"], span[title]');
    const name = clean(titleEl?.getAttribute('title') || titleEl?.textContent);
    if (!name) continue;
    const time = clean(row.querySelector('[data-testid="cell-frame-secondary"]')?.textContent) ||
      [...row.querySelectorAll('span, div')].filter((e) => !e.children.length).map((e) => clean(e.textContent)).find((t) => t !== name && timeRe.test(t)) || '';
    const lastEl = row.querySelector('[data-testid="last-msg-status"]');
    let last = clean(lastEl?.textContent);
    if (!last || last === name || last === time) last = clean(lastEl?.parentElement?.textContent);
    if (!last || last === name || last === time) {
      last = [...row.querySelectorAll('span[title], [dir="auto"]')].map((e) => clean(e.getAttribute('title') || e.textContent)).find((t) => t && t !== name && t !== time && !/^\d+$/.test(t)) || '';
    }
    const isFolder = Boolean(
      row.querySelector('[data-icon*="archived" i], [data-icon*="lock" i], [data-testid*="archived" i], [data-testid*="locked" i]') ||
      row.closest('button[aria-label*="Archived" i], [role="button"][aria-label*="Archived" i], button[aria-label*="Locked chats" i], [role="button"][aria-label*="Locked chats" i]') ||
      (!time && !last && /^(archived|locked chats)$/i.test(name))
    );
    if (isFolder) continue;
    const unreadEl = row.querySelector('[data-testid="icon-unread-count"], [aria-label*="unread" i]');
    const unread = unreadEl ? Number((unreadEl.textContent + ' ' + (unreadEl.getAttribute('aria-label') || '')).match(/(\d+)/)?.[1] || 1) : 0;
    if (unreadOnly && !unread) continue;
    chats.push({ name, unread, last, time });
  }
  if (!chats.length) return unreadOnly ? 'No unread WhatsApp chats.' : 'No chats found.';
  return chats.slice(0, limit).map((c, i) =>
    `${i + 1}. [${c.unread ? c.unread + ' unread' : 'read'}] ${c.name} | ${c.last || '(no preview)'} | ${c.time}`
  ).join('\n');
})();
```

### 2. Search & Open Chat (Handles Both `<input>` & `contenteditable` + Clears Search)

- **Gotchas**:
  1. Recent WhatsApp Web builds switched the search bar between native `<input>` and `contenteditable` Lexical (`data-tab="3"`) — handle **both**.
  2. Always clear the search filter after opening the chat so the sidebar isn't left stuck filtered.

```javascript
(async () => {
  const chatName = 'Sam';
  const clean = (s) => (s || '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const findRow = () => {
    const needle = clean(chatName).toLowerCase();
    const rows = [...document.querySelectorAll('[data-testid="cell-frame-container"], #pane-side [role="listitem"]')].filter((r) => !r.querySelector('[data-icon*="archived" i], [data-icon*="lock" i]'));
    const named = rows.map((row) => ({ row, name: clean(row.querySelector('[data-testid="cell-frame-title"] span[title], span[title]')?.getAttribute('title') || row.querySelector('[data-testid="cell-frame-title"]')?.textContent) })).filter((x) => x.name);
    return named.find((x) => x.name.toLowerCase() === needle) || named.find((x) => x.name.toLowerCase().startsWith(needle)) || named.find((x) => x.name.toLowerCase().includes(needle)) || null;
  };
  const setSearch = (el, val) => {
    el.focus();
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, val);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: val, inputType: 'insertText' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const sel = window.getSelection(), range = document.createRange();
      range.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(range);
      if (!val) { document.execCommand('delete', false); return; }
      if (!document.execCommand('insertText', false, val)) {
        const dt = new DataTransfer(); dt.setData('text/plain', val);
        el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      }
    }
  };

  const searchEl = document.querySelector('[aria-label*="Search or start" i], [data-testid="chat-list-search"], [contenteditable="true"][data-tab="3"], #side [data-lexical-editor="true"], input[aria-label*="Search" i]');
  let match = findRow(), usedSearch = false;
  if (!match && searchEl) {
    setSearch(searchEl, chatName);
    usedSearch = true;
    await new Promise((r) => setTimeout(r, 350));
    match = findRow();
  }
  if (!match) {
    if (usedSearch && searchEl) setSearch(searchEl, '');
    return `NOT_FOUND: No WhatsApp chat matching "${chatName}".`;
  }
  match.row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  match.row.click();

  const headerTitle = () => clean(document.querySelector('#main header [data-testid="conversation-info-header-chat-title"], #main header span[title]')?.getAttribute('title') || document.querySelector('#main header [data-testid="conversation-info-header-chat-title"], #main header span[title]')?.textContent);
  const end = Date.now() + 2000;
  while (Date.now() < end && headerTitle().toLowerCase() !== match.name.toLowerCase()) {
    await new Promise((r) => setTimeout(r, 80));
  }
  if (usedSearch) {
    const clearBtn = document.querySelector('[data-testid="search-clear"], button[aria-label*="Cancel search" i], button[aria-label*="Clear" i]');
    if (clearBtn) clearBtn.click();
    else if (searchEl) { searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })); setSearch(searchEl, ''); }
  }
  return `OPENED: ${headerTitle() || match.name}`;
})();
```

### 3. Read Open Chat Messages (Strips RTL Marks & Deduplicates `.selectable-text`)

- `#main [data-id]` uses `true_` for outgoing messages and `false_` for incoming messages.
- `div.copyable-text[data-pre-plain-text]` holds `[time, date] Sender: ` (strip `\u200e`/`\u200f` RTL marks).

```javascript
(() => {
  const limit = 25;
  const clean = (s) => (s || '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const dedupe = (els) => els.filter((el, _, arr) => !arr.some((p) => p !== el && p.contains(el)));
  const richText = (n) => n.nodeType === 3 ? (n.nodeValue || '') : n.nodeType !== 1 ? '' : n.tagName === 'BR' ? '\n' : n.tagName === 'IMG' ? (n.getAttribute('alt') || '') : [...n.childNodes].map(richText).join('');
  if (!document.querySelector('#main')) return 'ERROR: No WhatsApp chat is currently open.';

  const chatName = clean(document.querySelector('#main header [data-testid="conversation-info-header-chat-title"], #main header span[title]')?.getAttribute('title') || document.querySelector('#main header span[title]')?.textContent) || 'Chat';
  const raw = [...document.querySelectorAll('#main [data-id]')];
  const rows = dedupe(raw.length ? raw : [...document.querySelectorAll('#main [data-testid="msg-container"], #main [role="row"]')]);

  const msgs = [];
  for (const row of rows) {
    const id = row.getAttribute('data-id') || '';
    const dir = id.startsWith('true_') ? 'out' : id.startsWith('false_') ? 'in' : row.querySelector('.message-out, [data-testid="tail-out"]') ? 'out' : row.querySelector('.message-in, [data-testid="tail-in"]') ? 'in' : 'sys';
    const preRaw = clean((row.hasAttribute('data-pre-plain-text') ? row : row.querySelector('div.copyable-text[data-pre-plain-text], [data-pre-plain-text]'))?.getAttribute('data-pre-plain-text'));
    const m = preRaw.match(/^\[([^\]]+)\]\s*(.*?):?\s*$/);
    const time = m?.[1] || clean(row.querySelector('[data-testid="msg-time"], [data-testid="msg-meta"]')?.textContent);
    const sender = m?.[2] || (dir === 'out' ? 'You' : dir === 'sys' ? 'System' : chatName);
    const quotedEl = row.querySelector('[data-testid="quoted-message"]');
    const quoted = quotedEl ? clean(quotedEl.textContent) : '';
    const selEls = dedupe([...row.querySelectorAll('.selectable-text')].filter((el) => !quotedEl || !quotedEl.contains(el)));
    const text = selEls.map((el) => richText(el).replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim()).filter(Boolean).join('\n');
    const media = row.querySelector('[data-testid="sticker"]') ? 'sticker' : row.querySelector('video, [data-icon="media-play"]') ? 'video' : row.querySelector('audio, [aria-label*="Voice message" i]') ? 'audio' : row.querySelector('[data-testid="document-thumb"]') ? 'document' : row.querySelector('[data-testid="image-thumb"], img[src^="blob:"]') ? 'image' : '';
    if (!text && !media && !quoted) continue;
    msgs.push(`[${time}] ${sender} (${dir}): ${text}${quoted ? ` [replying to: "${quoted}"]` : ''}${media ? ` [${media}]` : ''}`);
  }
  return `Chat: ${chatName} (${msgs.length} visible)\n` + msgs.slice(-limit).join('\n');
})();
```

### 4. Draft / Send Message (Lexical Editor Gotcha!)

- **CRITICAL Lexical gotcha**: **NEVER** just set `.textContent` or `.innerText` on WhatsApp Web's compose box — Lexical keeps an internal editor state and silently ignores raw DOM edits (so Send stays disabled or sends empty text).
- Always: **Focus** → select all → `document.execCommand('insertText', false, text)` → fallback synthetic `ClipboardEvent('paste')` with `DataTransfer` `text/plain`.
- When confirmed (`sendNow = true`), click `#main footer span[data-icon="wds-ic-send-filled"]` (closest `button`/`[role="button"]`) and **verify the compose box cleared** (or `#main [data-id]` message count increased).

```javascript
(async () => {
  const text = 'On my way!', sendNow = false;
  const clean = (s) => (s || '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const rawBox = document.querySelector('[data-testid="conversation-compose-box-input"][contenteditable="true"], [data-testid="conversation-compose-box-input"] [contenteditable="true"], #main footer [data-lexical-editor="true"][contenteditable="true"], #main footer [role="textbox"][contenteditable="true"], #main footer [contenteditable="true"]');
  const box = rawBox && rawBox.getAttribute('contenteditable') === 'true' ? rawBox : rawBox?.querySelector('[contenteditable="true"]');
  if (!box) return 'ERROR: WhatsApp compose box not found (open a chat first).';

  box.click();
  box.focus();
  await new Promise((r) => setTimeout(r, 40));
  if (clean(box.textContent).length > 0) {
    document.execCommand('selectAll', false);
    document.execCommand('delete', false);
    await new Promise((r) => setTimeout(r, 40));
  }
  const firstLine = clean(text.replace(/\r\n?/g, '\n').split('\n').find((l) => l.trim()) || '');
  const before = clean(box.textContent);
  document.execCommand('insertText', false, text);
  const afterExec = clean(box.textContent);
  let ok = afterExec !== before && (!firstLine || afterExec.includes(firstLine));
  if (!ok && afterExec === before) {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    box.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    await new Promise((r) => setTimeout(r, 120));
    ok = !firstLine || clean(box.textContent).includes(firstLine);
  }
  if (!ok) return 'ERROR: Lexical composer rejected text insertion — click the WhatsApp tab to focus it and retry.';
  if (!sendNow) return `DRAFTED: "${text}" in WhatsApp compose box (not sent).`;

  const preCount = document.querySelectorAll('#main [data-id]').length;
  const sendEl = document.querySelector('#main footer span[data-icon="wds-ic-send-filled"], #main footer button[data-testid="send"], #main footer [data-testid="send"], #main footer span[data-icon="send"], #main footer button[aria-label*="Send" i]');
  if (sendEl) (sendEl.closest('button, [role="button"]') || sendEl).click();
  else box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));

  const end = Date.now() + 1500;
  while (Date.now() < end) {
    if (clean(box.textContent) === '' || document.querySelectorAll('#main [data-id]').length > preCount) {
      return `SENT: "${text}" (verified compose box cleared).`;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  return 'ERROR: Send triggered but compose box did not clear — check WhatsApp Web.';
})();
```

---

## Extend This Pattern to ANY Website You Use at Work

You don't need a custom Chrome extension for every tool you use (Slack, LinkedIn, Notion, Jira, HubSpot, Salesforce, or internal dashboards). Teach Antigravity once using the same 4-step pattern:

1. **Open the site in Chrome** (signed in to your normal session).
2. **Ask Antigravity to map stable selectors once**:
   > *"Inspect [Site Name] with `/browser`, find the stable `data-testid`, `aria-label`, and `role` attributes (avoiding random CSS classes) for listing items, reading details, and drafting replies, and save a reusable `SKILL.md` just like `.agents/skills/gmail-whatsapp-browser/SKILL.md`."*
3. **Test read + draft-only first**: Ask Antigravity to run its new skill in read-only / draft-only mode so you can verify it returns compact text without taking screenshots.
4. **Keep the human-in-the-loop rule**: Copy the Golden Rules above into every new skill so AI always summarizes what it is about to send or submit before clicking the final button.
