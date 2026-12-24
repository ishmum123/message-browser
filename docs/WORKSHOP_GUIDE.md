# Message Browser — Workshop Presenter Guide

**AI in Action: From Prompting to AI Agents** · 26 August 2026

---

## Before Session (9:40 AM Setup / Lunch Prep)

Run through this 2-minute pre-flight before going on stage:

- [ ] Open **`mail.google.com`** and **`web.whatsapp.com`** in Chrome, signed into your workshop demo profile (refresh both tabs once if the extension was freshly loaded).
- [ ] Pin **Message Browser** to the Chrome toolbar and verify the green **Connected to AI** badge.
- [ ] Confirm Safety Mode is set to **Ask before sending** (default).
- [ ] Open the **Message Browser Side Panel** on the right side of Chrome so the audience can see approval cards appear live next to Gmail and WhatsApp Web.
- [ ] Keep a **dedicated test contact / self-email** ready (for example, your own email address and a WhatsApp test group or "Message Yourself" chat), plus 1–2 seeded unread emails and WhatsApp messages for clean demos.
- [ ] Run a quick smoke prompt in Antigravity (*"List my connected browser tabs"*) to confirm instant responses.

---

## 2:30 PM – 3:05 PM — Connecting AI to Your Everyday Tools (Gmail Demo)

### Live Prompt 1: Inbox Triage
- **Say & run:**
  > *"Check my unread Gmail messages and give me a prioritized summary of what needs action today."*
- **What the audience sees:** Antigravity pulls a clean, structured ~500-token summary straight from the open Gmail tab in seconds — senders, subjects, and snippets rendered cleanly with fast turnaround.

### Live Prompt 2: Read & Draft Reply
- **Say & run:**
  > *"Open the email from [Test Sender] about [Topic], summarize what they are asking for, and draft a concise, friendly reply confirming I'm available tomorrow at 2 PM."*
- **What the audience sees:** Gmail opens the thread, Antigravity reads the clean conversation text, and a ready-to-review draft appears directly inside Gmail's compose box without sending.

### Live Prompt 3: The Safety "Wow Moment"
- **Say & run:**
  > *"Send a test email to [your own email] confirming tomorrow's meeting."*
- **What the audience sees:**
  1. Gmail fills the email fields, and an amber approval card pops up live in the **Chrome Side Panel** showing the recipient, subject, message body, and three buttons: **Send Now**, **Save as Draft**, and **Cancel**.
  2. Pause here to talk through human-in-the-loop AI guardrails: the agent does the legwork, while the human keeps final sign-off on real-world actions.
  3. Click **Send Now** — the email sends immediately and lands in your inbox live on screen.

---

## 3:05 PM – 3:35 PM — WhatsApp & Cross-App Workflows (WhatsApp Demo)

### Live Prompt 1: Unread Catch-Up
- **Say & run:**
  > *"Summarize my unread WhatsApp chats and highlight any questions I need to reply to."*
- **What the audience sees:** Antigravity lists each unread chat, sender, and message summary so busy professionals can triage group chats and direct messages in seconds.

### Live Prompt 2: Cross-App Magic (Gmail → WhatsApp)
- **Say & run:**
  > *"Check my Gmail for any schedule changes or cancelled meetings today, then draft a short WhatsApp update to [Test Chat / Group] letting everyone know."*
- **What the audience sees:** Antigravity reads the update from Gmail, switches seamlessly to WhatsApp Web, opens the test chat, and prepares the message — holding at the Side Panel approval card (or saved cleanly in the composer) until you click to approve.

---

## 30-Second Backup Plan

- **Attendee didn't finish the installer (or prefers zero setup):**
  Have them click the **Web Chat** tab in the Message Browser Side Panel. They can extract unread Gmail or WhatsApp context in one click, paste it into free web **ChatGPT**, **Gemini**, or **Claude.ai**, and paste the reply back to run safe drafts and approvals right in Chrome.
- **Gmail or WhatsApp Web layout changed before August:**
  In the Side Panel, open **Advanced & Troubleshooting → Check Page Health**. It pinpoints the exact selector that needs updating, and [docs/SELECTORS.md](SELECTORS.md) walks through the 2-minute patch and rebuild.
