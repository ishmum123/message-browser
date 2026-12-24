import { resolve } from 'node:path';
import { FIXTURES_DIR, runChromeScenario } from './chrome-runner.js';

interface SmokeCheck {
  name: string;
  fixture: string;
  scenario: string;
  verify: (result: Record<string, unknown>) => void;
}

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

const CHECKS: readonly SmokeCheck[] = [
  {
    name: 'WhatsApp primary fixture (healthy, list/read/send)',
    fixture: resolve(FIXTURES_DIR, 'whatsapp.html'),
    scenario: `
      const wa = new adapters.WhatsAppAdapter(document);
      const health = wa.diagnose();
      const chats = wa.listChats();
      const convo = await wa.readMessages({ limit: 10 });
      const sent = await wa.sendMessage({ text: 'Smoke ping' });
      return {
        degraded: health.degraded,
        chatCount: chats.length,
        msgCount: convo.messages.length,
        sentStatus: sent.status,
        recordedCount: window.__sentMessages.length,
      };
    `,
    verify: (r) => {
      assert(r['degraded'] === false, 'expected healthy (degraded=false)');
      assert(r['chatCount'] === 4, `expected 4 chats, got ${String(r['chatCount'])}`);
      assert(r['msgCount'] === 4, `expected 4 messages, got ${String(r['msgCount'])}`);
      assert(r['sentStatus'] === 'sent', 'expected sendMessage status=sent');
      assert(r['recordedCount'] === 1, 'expected 1 recorded sent message');
    },
  },
  {
    name: 'WhatsApp degraded fixture (fallback tiers + degraded=true)',
    fixture: resolve(FIXTURES_DIR, 'whatsapp-degraded.html'),
    scenario: `
      const wa = new adapters.WhatsAppAdapter(document);
      const health = wa.diagnose();
      const chats = wa.listChats();
      const sent = await wa.sendMessage({ text: 'Degraded smoke ping' });
      return {
        degraded: health.degraded,
        missing: health.missingRequired.length,
        chatCount: chats.length,
        sentStatus: sent.status,
      };
    `,
    verify: (r) => {
      assert(r['degraded'] === true, 'expected degraded=true');
      assert(r['missing'] === 0, 'expected 0 missing required selectors');
      assert(r['chatCount'] === 2, 'expected 2 fallback chats');
      assert(r['sentStatus'] === 'sent', 'expected fallback sendMessage to succeed');
    },
  },
  {
    name: 'Gmail primary fixture (healthy, list/open/read/compose/send)',
    fixture: resolve(FIXTURES_DIR, 'gmail.html'),
    scenario: `
      const gm = new adapters.GmailAdapter(document);
      const health = gm.diagnose();
      const threads = await gm.listThreads();
      await gm.openThread({ threadId: 'thread-1001' });
      const detail = await gm.readThread({ expandCollapsed: true, includeQuoted: false });
      const sent = await gm.sendEmail({
        to: 'alice@example.com',
        subject: 'Smoke Email',
        body: 'Hello from Chrome smoke test',
      });
      return {
        degraded: health.degraded,
        threadCount: threads.length,
        msgCount: detail.messages.length,
        sentStatus: sent.status,
        recordedCount: window.__sentEmails.length,
      };
    `,
    verify: (r) => {
      assert(r['degraded'] === false, 'expected healthy (degraded=false)');
      assert(r['threadCount'] === 4, 'expected 4 threads');
      assert(r['msgCount'] === 2, 'expected 2 thread messages');
      assert(r['sentStatus'] === 'sent', 'expected sendEmail status=sent');
      assert(r['recordedCount'] === 1, 'expected 1 recorded sent email');
    },
  },
  {
    name: 'Gmail degraded fixture (fallback tiers + degraded=true)',
    fixture: resolve(FIXTURES_DIR, 'gmail-degraded.html'),
    scenario: `
      const gm = new adapters.GmailAdapter(document);
      const listHealth = gm.diagnose();
      const threads = await gm.listThreads();
      await gm.openThread({ subjectContains: 'Budget' });
      const threadHealth = gm.diagnose();
      const detail = await gm.readThread({ includeQuoted: false });
      return {
        listDegraded: listHealth.degraded,
        threadDegraded: threadHealth.degraded,
        threadCount: threads.length,
        msgCount: detail.messages.length,
      };
    `,
    verify: (r) => {
      assert(r['listDegraded'] === true, 'expected list degraded=true');
      assert(r['threadDegraded'] === true, 'expected thread degraded=true');
      assert(r['threadCount'] === 2, 'expected 2 fallback threads');
      assert(r['msgCount'] === 1, 'expected 1 fallback thread message');
    },
  },
];

async function main(): Promise<void> {
  console.log('Running headless Google Chrome adapter smoke checks...\n');
  let passed = 0;
  let failed = 0;

  for (const check of CHECKS) {
    const start = Date.now();
    try {
      const result = await runChromeScenario<Record<string, unknown>>(
        check.fixture,
        check.scenario,
      );
      check.verify(result);
      const elapsed = Date.now() - start;
      console.log(`  PASS  ${check.name} (${elapsed}ms)`);
      passed += 1;
    } catch (err) {
      const elapsed = Date.now() - start;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  FAIL  ${check.name} (${elapsed}ms)\n        ${msg}`);
      failed += 1;
    }
  }

  console.log(`\nChrome smoke summary: ${passed}/${CHECKS.length} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

void main();
