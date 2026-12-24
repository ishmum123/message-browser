# Free AI Setup Guide

This guide covers installing the extension in Chromium browsers, connecting free browser-based AI chats via the Side Panel Relay, connecting local MCP clients, and troubleshooting common issues.

## 1. Build & Load the Extension

Build the extension bundle first:

```bash
bun scripts/build.ts
```

Load the unpacked extension from `packages/extension/dist` in any Chromium browser:

| Browser | Extensions URL |
| --- | --- |
| Google Chrome | `chrome://extensions` |
| Brave | `brave://extensions` |
| Microsoft Edge | `edge://extensions` |
| Arc | `arc://extensions` |

Steps:
1. Open the extensions URL above.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select `packages/extension/dist`.
4. Pin **Message Browser** to the toolbar for quick access to the popup and Side Panel.
5. Open `https://web.whatsapp.com` and/or `https://mail.google.com` and log in. If either tab was already open before loading the extension, reload it once.

---

## 2. Workflow 1: Free Web AI (ChatGPT, Claude.ai, Gemini)

Use this workflow with any free web AI interface in your browser. It runs entirely inside the Chrome extension with no background process or terminal required.

1. Click the **Message Browser** toolbar icon and click **Open Assistant Panel**.
2. Switch to the **Web Chat** tab (alongside **Home** and **Activity**).
3. Under **1 · Copy from Gmail or WhatsApp**, click one of the extraction buttons:
   - **Gmail:** **Copy Gmail Inbox**, **Copy Unread Emails**, or **Copy Open Email**
   - **WhatsApp:** **Copy WhatsApp Chats**, **Copy Unread Chats**, or **Copy Open Chat**
4. Review the compact text preview, then click **Copy Ready-to-Paste Prompt** (includes instructions + allowed tool JSON schema) or **Copy Text Only**.
5. Paste into ChatGPT, Claude.ai, or Gemini and add your request (for example: *"Summarize unread threads and draft a reply to Alice"*).
6. When the AI returns a JSON action block like:

```json
{
  "tool": "whatsapp_draft_message",
  "params": {
    "chatName": "Alice",
    "text": "On my way — see you at 3pm."
  },
  "note": "Draft reply to Alice"
}
```

7. Expand **2 · Run an AI Suggestion** and paste the AI's reply (raw JSON or full markdown response containing a ` ```json ` block).
8. Check the parsed action preview, then click **Run Safely**.
9. If the tool sends a message and Sending Safety is **Ask before sending** (the default), switch to the **Home** tab (or click the **waiting for OK** pill in the header) to choose **Send Now**, **Save as Draft**, or **Cancel**.

---

## 3. Workflow 2: Local MCP Clients (Claude Desktop, Cursor, OpenCode, Gemini CLI)

Connect local MCP-compatible clients over stdio to `packages/bridge/dist/cli.js`. The bridge exposes all 15 Message Browser tools over MCP stdio while listening for the Chrome extension on a local WebSocket (`ws://127.0.0.1:18792` by default).

### CLI Options

```bash
node /abs/path/to/message-browser/packages/bridge/dist/cli.js [options]
```

| Flag | Environment Variable | Default | Purpose |
| --- | --- | --- | --- |
| `--port`, `-p <number>` | `MESSAGE_BROWSER_PORT` | `18792` | Loopback WebSocket bridge port on `127.0.0.1`. |
| `--token`, `-t <string>` | `MESSAGE_BROWSER_TOKEN` | *(unset)* | Optional shared bearer token required for extension WebSocket upgrades. |
| `--status` | — | `false` | Queries `http://127.0.0.1:<port>/health`, prints JSON status, and exits (`0` if healthy). |
| `--help`, `-h` | — | `false` | Prints usage and sample MCP client config. |

### Client Config Examples

Replace `/abs/path/to/message-browser` with your actual repository path.

#### Claude Desktop (Free Plan)

Edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "message-browser": {
      "command": "node",
      "args": ["/abs/path/to/message-browser/packages/bridge/dist/cli.js"],
      "env": {
        "MESSAGE_BROWSER_PORT": "18792"
      }
    }
  }
}
```

#### Cursor

Add to `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global):

```json
{
  "mcpServers": {
    "message-browser": {
      "command": "node",
      "args": ["/abs/path/to/message-browser/packages/bridge/dist/cli.js"],
      "env": {
        "MESSAGE_BROWSER_PORT": "18792"
      }
    }
  }
}
```

#### Gemini CLI

Add to `~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "message-browser": {
      "command": "node",
      "args": ["/abs/path/to/message-browser/packages/bridge/dist/cli.js"],
      "env": {
        "MESSAGE_BROWSER_PORT": "18792"
      }
    }
  }
}
```

#### OpenCode

Add to `opencode.json`:

```json
{
  "mcp": {
    "message-browser": {
      "type": "local",
      "command": [
        "node",
        "/abs/path/to/message-browser/packages/bridge/dist/cli.js",
        "--port",
        "18792"
      ]
    }
  }
}
```

### Enabling Optional Bearer Token Auth

1. Add `"MESSAGE_BROWSER_TOKEN": "your-local-secret"` to the MCP server `env` block (or pass `--token your-local-secret`).
2. Open the extension popup (**Advanced settings**) or click **Open Assistant Panel** → **Advanced & Troubleshooting → Connection Settings**.
3. Enter the same token in **Token (optional)** and click **Save & Reconnect**.

### Health Check

While your MCP client is running, verify connectivity from any terminal:

```bash
node /abs/path/to/message-browser/packages/bridge/dist/cli.js --status
# Custom port:
node /abs/path/to/message-browser/packages/bridge/dist/cli.js --port 19000 --status
```

A healthy response reports `"ok": true`, `"extensionConnected": true`, active tab count, current `safetyMode`, and `paused` state.

---

## 4. Security Model

- **Loopback-only bridge:** `LocalWebSocketServer` binds exclusively to `127.0.0.1` (and refuses non-loopback hosts by default). No external network ports are opened.
- **Optional bearer token:** When `MESSAGE_BROWSER_TOKEN` / `--token` is configured, WebSocket upgrades require a matching token (verified in constant time using SHA-256 + `crypto.timingSafeEqual`). The extension supplies it via `?token=`; the server also accepts `Authorization: Bearer <token>` and `Sec-WebSocket-Protocol`.
- **Restricted host permissions:** `manifest.json` grants access strictly to `https://web.whatsapp.com/*` and `https://mail.google.com/*`.
- **Content-script sender isolation:** Both `content-whatsapp.js` and `content-gmail.js` reject any runtime message unless `sender.id === chrome.runtime.id` and `sender.tab === undefined` (background/extension UI origin only).
- **Default send approval gate:** Sending Safety defaults to **Ask before sending** (`require_approval`; you can also switch to **Drafts only** or **Send automatically**). Every send action pauses in the extension until you explicitly click **Send Now**, **Save as Draft**, or **Cancel** (unanswered approvals time out after 150s and return `rejected`).
- **Instant kill switches:** Use the **Pause AI** button in the popup or Assistant Panel header for a global pause, or pause individual tabs under **Your Apps** (in the popup or the Assistant Panel's **Home** tab).
- **Session audit log:** Every tool call, duration, token estimate, and outcome (up to 100 entries) is recorded in `chrome.storage.session` and visible under the **Activity** tab (**Recent Activity**).

---

## 5. Troubleshooting

| Symptom / Error Code | Cause | Fix |
| --- | --- | --- |
| `EXTENSION_NOT_CONNECTED` or pill shows **Waiting for AI** / **Waiting for Antigravity** | Bridge CLI is stopped, port mismatch, or token mismatch. | Start your MCP client (which launches `cli.js`), verify port and optional token match in the popup's **Advanced settings** or Assistant Panel → **Advanced & Troubleshooting → Connection Settings**, click **Save & Reconnect**, and run `node .../cli.js --status`. |
| `CONTENT_UNAVAILABLE` on already-open tabs | WhatsApp Web or Gmail tab was open before the extension loaded/reloaded, or dynamic injection failed. | Reload the WhatsApp Web or Gmail tab (`Cmd+R` / `Ctrl+R`) so Chrome injects `content-whatsapp.js` / `content-gmail.js`. |
| `EADDRINUSE` when starting `cli.js` | Another process (or another MCP client instance) is already bound to port `18792`. | Pass a different `--port <num>` (or `MESSAGE_BROWSER_PORT`), update **Port** in **Advanced settings** (or **Advanced & Troubleshooting → Connection Settings**), and click **Save & Reconnect**. |
| `NO_TAB` | No matching WhatsApp Web or Gmail tab is open. | Open `https://web.whatsapp.com` or `https://mail.google.com` in Chrome. |
| `PAUSED` or `TAB_PAUSED` | Global pause or per-tab pause is active. | Click **Resume AI** in the extension header or click **Resume** on the target tab under **Your Apps** (in the popup or **Home** tab). |
| `diagnose_dom` or **Check Page Health** reports `DEGRADED` or missing selectors | Live WhatsApp Web or Gmail DOM changed, or the tab is still on a login/loading screen. | Open **Advanced & Troubleshooting → Check Page Health** to inspect failing keys and confirm the tab is logged in and loaded; if still `DEGRADED`, follow the 2-minute selector update runbook in [docs/SELECTORS.md](SELECTORS.md). |
