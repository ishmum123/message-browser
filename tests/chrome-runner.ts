import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface BunBuildLog {
  message?: string;
}

interface BunBuildOutput {
  text(): Promise<string>;
}

interface BunBuildResult {
  success: boolean;
  logs: BunBuildLog[];
  outputs: BunBuildOutput[];
}

interface BunBuildOptions {
  entrypoints: string[];
  target?: 'browser' | 'node' | 'bun';
  format?: 'esm' | 'cjs' | 'iife';
  minify?: boolean;
  sourcemap?: 'none' | 'inline' | 'external' | 'linked';
}

declare const Bun: {
  build(options: BunBuildOptions): Promise<BunBuildResult>;
};

export const CHROME_EXECUTABLE_PATH =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(THIS_DIR, '..');
export const FIXTURES_DIR = resolve(THIS_DIR, 'fixtures');

let cachedAdaptersBundlePromise: Promise<string> | null = null;

function escapeForInlineScript(js: string): string {
  return js.replace(/<\/script/gi, '<\\/script');
}

/**
 * Bundles `packages/adapters/src/index.ts` once per test process into a browser
 * script that assigns all exports to `window.__MBAdapters`.
 */
export function getAdaptersBrowserBundle(): Promise<string> {
  if (!cachedAdaptersBundlePromise) {
    cachedAdaptersBundlePromise = (async () => {
      const entry = resolve(REPO_ROOT, 'packages/adapters/src/index.ts');
      const result = await Bun.build({
        entrypoints: [entry],
        target: 'browser',
        format: 'cjs',
        minify: false,
        sourcemap: 'none',
      });

      if (!result.success || result.outputs.length === 0) {
        const details = result.logs
          .map((l) => l.message ?? String(l))
          .join('\n');
        throw new Error(`Failed to bundle adapters for Chrome:\n${details}`);
      }

      const firstOutput = result.outputs[0];
      if (!firstOutput) {
        throw new Error('Bun.build returned no outputs for adapters bundle');
      }
      const cjsCode = await firstOutput.text();

      return [
        'window.__MBAdapters = (function () {',
        '  var module = { exports: {} };',
        '  var exports = module.exports;',
        cjsCode,
        '  return module.exports;',
        '})();',
      ].join('\n');
    })();
  }
  return cachedAdaptersBundlePromise;
}

export interface RunChromeScenarioOptions {
  virtualTimeBudgetMs?: number;
  timeoutMs?: number;
}

interface ChromeResultEnvelope<T> {
  ok: boolean;
  result?: T;
  error?: string;
  stack?: string;
}

/**
 * Runs an async JS scenario body against a local HTML fixture inside real
 * headless Google Chrome, with `window.__MBAdapters` preloaded.
 *
 * The `scenarioBody` is executed inside `async function runScenario(adapters)`.
 * Its return value is serialized to JSON and returned to Node/Bun.
 */
export async function runChromeScenario<T = unknown>(
  fixturePath: string,
  scenarioBody: string,
  opts: RunChromeScenarioOptions = {},
): Promise<T> {
  const virtualTimeBudgetMs = opts.virtualTimeBudgetMs ?? 5000;
  const timeoutMs = opts.timeoutMs ?? 25_000;

  const [fixtureHtml, adaptersBundle] = await Promise.all([
    readFile(fixturePath, 'utf8'),
    getAdaptersBrowserBundle(),
  ]);

  const tempDir = await mkdtemp(join(tmpdir(), 'mb-chrome-'));
  const profileDir = join(tempDir, 'profile');
  const pagePath = join(tempDir, 'scenario.html');

  const runnerScript = `
(async function () {
  function writeResult(envelope) {
    var existing = document.getElementById('mb-test-result');
    if (existing) existing.remove();
    var scriptEl = document.createElement('script');
    scriptEl.id = 'mb-test-result';
    scriptEl.type = 'application/json';
    scriptEl.textContent = JSON.stringify(envelope).replace(/<\\/script/gi, '<\\\\/script');
    (document.body || document.documentElement).appendChild(scriptEl);
  }
  try {
    var adapters = window.__MBAdapters;
    if (!adapters) {
      throw new Error('window.__MBAdapters was not initialized');
    }
    var runScenario = async function (adapters) {
${scenarioBody}
    };
    var result = await runScenario(adapters);
    writeResult({ ok: true, result: result });
  } catch (err) {
    writeResult({
      ok: false,
      error: err && err.message ? String(err.message) : String(err),
      stack: err && err.stack ? String(err.stack) : undefined,
    });
  }
})();
`;

  const injectedTags = [
    `<script>${escapeForInlineScript(adaptersBundle)}</script>`,
    `<script>${escapeForInlineScript(runnerScript)}</script>`,
  ].join('\n');

  const combinedHtml = fixtureHtml.includes('</body>')
    ? fixtureHtml.replace('</body>', `${injectedTags}\n</body>`)
    : `${fixtureHtml}\n${injectedTags}`;

  try {
    await writeFile(pagePath, combinedHtml, 'utf8');

    const args = [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-extensions',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${profileDir}`,
      `--virtual-time-budget=${virtualTimeBudgetMs}`,
      '--dump-dom',
      pathToFileURL(pagePath).href,
    ];

    const { stdout, stderr, exitCode } = await new Promise<{
      stdout: string;
      stderr: string;
      exitCode: number | null;
    }>((resolveProc, rejectProc) => {
      const child = spawn(CHROME_EXECUTABLE_PATH, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];

      const killTimer = setTimeout(() => {
        child.kill('SIGKILL');
        rejectProc(
          new Error(
            `Headless Chrome timed out after ${timeoutMs}ms on ${fixturePath}`,
          ),
        );
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

      child.on('error', (err) => {
        clearTimeout(killTimer);
        rejectProc(err);
      });

      child.on('close', (code) => {
        clearTimeout(killTimer);
        resolveProc({
          stdout: Buffer.concat(stdoutChunks).toString('utf8'),
          stderr: Buffer.concat(stderrChunks).toString('utf8'),
          exitCode: code,
        });
      });
    });

    const match = stdout.match(
      /<script\s+id="mb-test-result"\s+type="application\/json">([\s\S]*?)<\/script>/i,
    );

    if (!match || !match[1]) {
      throw new Error(
        `Missing #mb-test-result in Chrome DOM dump (exit=${exitCode}) for ${fixturePath}.\n` +
          `stderr: ${stderr.slice(0, 1200)}\n` +
          `stdout tail: ${stdout.slice(-1200)}`,
      );
    }

    const envelope = JSON.parse(match[1]) as ChromeResultEnvelope<T>;
    if (!envelope.ok) {
      throw new Error(
        `Chrome scenario failed (${fixturePath}): ${envelope.error ?? 'Unknown error'}` +
          (envelope.stack ? `\n${envelope.stack}` : ''),
      );
    }

    return envelope.result as T;
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}
