---
name: message-assistant
description: >-
  Everyday Gmail and WhatsApp Web workflows using the message-browser MCP tools.
  Use when the user asks to triage unread emails, catch up on WhatsApp chats,
  draft or send safe replies, or follow up across Gmail and WhatsApp.
---

# Message Assistant Workflows

Use these step-by-step workflows whenever helping the user manage Gmail or WhatsApp Web in Chrome. Always pass `format: "compact"` to list, search, and read tools.

## Before You Start

If you are unsure whether Gmail or WhatsApp Web is open, call `list_tabs`.
- If the needed app is missing or the bridge is disconnected, reply with a friendly 1-sentence instruction (e.g., "Please open Gmail in Chrome and click the Message Browser extension icon to make sure it shows Connected, then try again.").
- If a page looks blank or logged out, you can run `diagnose_dom` to check auth status and guide the user in plain English.

---

## Workflow 1: Morning Email Triage

Use when the user asks to check, summarize, or prioritize unread emails.

1. Call `gmail_list_threads` with `{ unreadOnly: true, limit: 15, format: "compact" }`.
2. For any thread that looks urgent, ambiguous, or time-sensitive, open and read it:
   - `gmail_open_thread` (by `threadId` or `subjectContains`)
   - `gmail_read_thread` with `{ format: "compact" }`
3. Present a clean, plain-English summary grouped into:
   - **Urgent** — deadlines today, time-sensitive requests, or cancellations
   - **Needs Reply** — messages waiting on an answer from the user
   - **FYI** — newsletters, receipts, and updates requiring no action
4. Offer a concrete next step, such as: "Want me to draft replies to any of the Needs Reply emails?"

---

## Workflow 2: WhatsApp Catch-Up

Use when the user asks what they missed on WhatsApp or wants a summary of unread chats.

1. Call `whatsapp_list_chats` with `{ unreadOnly: true, limit: 15, format: "compact" }`.
2. For the top unread chats (prioritize direct messages and active group discussions), call `whatsapp_read_messages` with `{ chatName: "<name>", limit: 25, format: "compact" }`.
3. Summarize in plain English, grouped by **Urgent**, **Needs Reply**, and **FYI**, with clear bullet points of action items and questions awaiting the user's answer.
4. Offer to draft replies to any specific chat.

---

## Workflow 3: Safe Reply Drafting & Sending

Use when the user asks to reply to an email or WhatsApp message, or compose a new message.

1. **Read context first**: Read the thread (`gmail_read_thread`) or conversation (`whatsapp_read_messages`) with `format: "compact"` so the reply is accurate and matches the user's tone.
2. **Draft first**:
   - Email reply: `gmail_reply_thread` with `{ body, draftOnly: true }` (or `replyAll: true` if appropriate).
   - New email: `gmail_compose_draft` with `{ to, subject, body }`.
   - WhatsApp message: `whatsapp_draft_message` with `{ chatName, text }`.
3. **Review with the user**: Show the exact recipient, subject (if email), and message text, and ask if they want to edit anything or send it.
4. **Send only after confirmation**:
   - Call `gmail_reply_thread` (`draftOnly: false`), `gmail_send_email`, or `whatsapp_send_message`.
   - Before/when triggering send, summarize the recipient and message, and remind the user: *"If 'Ask before sending' is turned on in Chrome, click **Send Now** in the Message Browser Side Panel to finish sending."*

---

## Workflow 4: Cross-App Follow-Up (Gmail ↔ WhatsApp)

Use when an update in one app requires notifying someone in the other (for example, a meeting cancellation email in Gmail that needs a quick WhatsApp heads-up to a colleague).

1. Find and read the source context in Gmail:
   - `gmail_search` with `{ query: "...", format: "compact" }`
   - `gmail_open_thread` + `gmail_read_thread` (`format: "compact"`)
2. Locate the recipient in WhatsApp:
   - `whatsapp_search_chats` with `{ query: "<colleague name>", format: "compact" }`
   - Never guess or invent a contact—if multiple matches appear, ask the user which chat to use.
3. Draft a concise, natural WhatsApp heads-up using `whatsapp_draft_message`.
4. Show the recipient and drafted text to the user and offer to send it (following Workflow 3's send confirmation & Side Panel **Send Now** reminder).
