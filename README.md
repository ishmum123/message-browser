# Message Browser

Connect **Antigravity** directly to **Gmail** and **WhatsApp Web** in Chrome so AI can read, summarize, search, and draft replies for you — privately on your own computer, with you approving every message before it sends.

Built for everyday users and featured in **"AI in Action: From Prompting to AI Agents"** (26 August 2026).

---

## Two Ways to Connect

Choose the path that fits how you work:

- **Path 1 — Universal `/browser` Skill (Zero Install, Works Beyond Gmail & WhatsApp)**
  Copy [`.agents/skills/gmail-whatsapp-browser/SKILL.md`](.agents/skills/gmail-whatsapp-browser/SKILL.md) into your Antigravity project (or global skills folder) and use Antigravity's built-in `/browser` (or Chrome's `chrome://inspect/#remote-debugging`). Zero `Load unpacked`, zero extension scope limits — runs live-verified 1-shot JS extractors (~200–540 tokens vs. ~3,000+ per screenshot) and includes a 4-step template to extend the exact same pattern to **any** work website (Slack, Notion, LinkedIn, Jira, etc.).
- **Path 2 — Dedicated Chrome Extension + MCP (`message-browser`)**
  Install the local Chrome extension + MCP bridge below for ultra-fast ~500-token dedicated MCP tools (`gmail_*` / `whatsapp_*`), visual Chrome Side Panel **Send Now / Save as Draft / Cancel** approval cards, and a zero-MCP **Web Chat** copy mode for ChatGPT, Gemini, and Claude.ai.

---

## Quick Start for Antigravity (2 Minutes)

### Workshop / Everyday Users (Pre-Built Bundle)

1. **Download & run the installer**
   Download **`message-browser-workshop.zip`** from **GitHub Releases** (already pre-built), unzip it, and double-click **`Install-Mac.command`** (Mac) or **`Install-Windows.bat`** (Windows). It connects Antigravity automatically and opens the `extension` folder.
   > **macOS Gatekeeper tip:** If macOS blocks `Install-Mac.command`, right-click it → **Open** (or on macOS Sequoia: **System Settings → Privacy & Security → Open Anyway**).
2. **Load the Chrome extension**
   Open `chrome://extensions` in Google Chrome, turn on **Developer mode** (top right), click **Load unpacked**, and select the `extension` folder. Pin **Message Browser** to your Chrome toolbar.
3. **Restart Antigravity & open your tabs**
   Restart Antigravity and keep **Gmail** (`mail.google.com`) and/or **WhatsApp Web** (`web.whatsapp.com`) open in Chrome. Click the **Message Browser** toolbar icon and look for the green **Connected to AI** badge.

### Developers Cloning Source

If you cloned this repository instead of downloading the pre-built release bundle, install dependencies and build first:

```bash
bun install && bun run build
```

Then run `./Install-Mac.command` / `Install-Windows.bat` (or `bun run setup:agy`) and load `packages/extension/dist` in `chrome://extensions`.

---

## 6 Everyday Prompts to Try

- **Morning inbox triage:** *"Check my unread Gmail messages and summarize what needs my attention today."*
- **Summarize & draft a reply:** *"Open the latest email from [Name], summarize it in 3 bullets, and draft a polite reply."*
- **Find a receipt or booking:** *"Search my Gmail for my latest order receipt and pull out the date, order number, and total."*
- **WhatsApp catch-up:** *"Check my unread WhatsApp chats and tell me who is waiting on a reply."*
- **Cross-app workflow:** *"Check my Gmail for any cancelled meetings today and draft a WhatsApp message to let my team know."*
- **Safe send demo:** *"Send a test email to [your email] confirming tomorrow's meeting"* — watch the amber **Send Now / Save as Draft / Cancel** approval card appear live in the Chrome Side Panel.

### Built-In Safety

- **Ask before sending (default):** Every outgoing email or WhatsApp message pauses in the Chrome Side Panel so you can choose **Send Now**, **Save as Draft**, or **Cancel**.
- **Drafts only, Send automatically & Pause AI:** Switch to **Drafts only** anytime to keep all replies as drafts, opt into **Send automatically** only when you want instant sends, or click **Pause AI** for an instant kill switch.
- **100% local & private:** Runs locally on your machine using your existing Chrome session, with zero passwords shared.

---

## Guides, Presentation & Documentation

- **[Participant Quick Start](docs/PARTICIPANT_QUICKSTART.md)** — Friendly 1-page handout for workshop attendees.
- **[Workshop Presenter Guide](docs/WORKSHOP_GUIDE.md)** — Timed demo script, live prompts, pre-flight checklist, and 30-second backup plan.
- **Workshop Presentation Slides** — [Interactive HTML Deck](presentation/ai-in-action-slides.html) · [PDF Export](presentation/AI-in-Action-Session.pdf) · [PowerPoint (.pptx)](presentation/AI-in-Action-Session.pptx)
- **[Advanced Setup & Other AI Clients](docs/FREE_AI_SETUP.md)** — Using the built-in **Web Chat** Side Panel relay (ChatGPT, Gemini, Claude.ai) or connecting Claude Desktop, Cursor, Gemini CLI, and OpenCode.
- **[Selector Maintenance Runbook](docs/SELECTORS.md)** — 3-tier DOM selector inventory and 2-minute repair guide if Gmail or WhatsApp Web changes layout.

---

## For Developers & Packaging

### Architecture

- **`packages/extension`** — Chrome MV3 extension with service worker tab routing, safety gate (`require_approval` / `draft_only` / `auto_send`), session audit log, popup, and Side Panel (Approvals, Web Chat relay, and Page Health diagnostics).
- **`packages/adapters`** — 3-tier DOM selector engine (`data` → `aria` → `structural`) plus WhatsApp Web (Lexical composer) and Gmail adapters exposing 15 structured, token-efficient read/draft/send tools.
- **`packages/bridge`** — Zero-dependency local MCP server (`packages/bridge/dist/cli.js`) communicating over stdio with Antigravity / MCP clients and over loopback WebSocket (`127.0.0.1:18792`, optional bearer token) with the Chrome extension.
- **`packages/shared`** — Shared protocol types, tool schemas, and compact text formatters.

### Build, Package & Test

Requires [Bun](https://bun.sh) (plus Node.js 18+ to run the standalone MCP bridge CLI):

```bash
# Build Chrome extension (packages/extension/dist) and MCP bridge CLI (packages/bridge/dist/cli.js)
bun scripts/build.ts

# Package the distributable workshop bundle (extension + Install-Mac.command + Install-Windows.bat)
bun scripts/package-workshop.ts

# Type-check all workspaces
./node_modules/.bin/tsc --noEmit

# Run unit and protocol tests
bun test

# Run headless Chrome fixture smoke tests (primary + degraded WhatsApp & Gmail DOMs)
bun tests/chrome-smoke.ts
```

When loading directly from a source checkout, load `packages/extension/dist` in `chrome://extensions`. After loading, run **Check Page Health** (or `diagnose_dom`) on signed-in `mail.google.com` and `web.whatsapp.com` tabs to confirm live DOM parity.
