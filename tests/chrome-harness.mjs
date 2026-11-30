import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { practiceUrl } from '../src/guide.mjs';

const project = fileURLToPath(new URL('..', import.meta.url));

export async function until(check, label, timeout = 5000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await delay(125);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + label);
}

// Chrome exposes its side panel as a DevTools target, outside Playwright's
// normal Page collection. Route input to that target without opening a mock tab.
async function attachPanel(browser, targetId) {
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();
  browser.on('Target.receivedMessageFromTarget', event => {
    if (event.sessionId !== sessionId) return;
    const response = JSON.parse(event.message);
    if (response.method) {
      for (const listener of listeners.get(response.method) ?? []) listener(response.params);
      return;
    }
    const request = pending.get(response.id);
    if (!request) return;
    pending.delete(response.id);
    if (response.error) request.reject(new Error(response.error.message));
    else request.resolve(response.result);
  });

  async function command(method, params) {
    const id = ++nextId;
    let timer;
    const result = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('No side panel response for ' + method)), 5_000);
      pending.set(id, { resolve, reject });
    });
    try {
      const sent = browser.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method, params })
      });
      const [, response] = await Promise.all([sent, result]);
      return response;
    } finally {
      clearTimeout(timer);
      pending.delete(id);
    }
  }

  async function evaluate(expression) {
    const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  }

  async function activate(selector, activationKey = 'Enter') {
    await until(() => evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element || element.hidden || element.disabled) return false;
      element.focus();
      return document.activeElement === element;
    })()`), selector);
    if (activationKey === 'Space') await key(' ', 32);
    else await key('Enter', 13);
  }

  async function key(key, windowsVirtualKeyCode) {
    const code = key === ' ' ? 'Space' : key;
    const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined;
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, text });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  }

  function on(method, listener) {
    if (!listeners.has(method)) listeners.set(method, new Set());
    listeners.get(method).add(listener);
    return () => listeners.get(method).delete(listener);
  }

  return { evaluate, activate, key, command, on };
}

export async function withChromeGuide(extensionDir, run, { profileDirectory, allowComponentUpdates = false, pageUrl = practiceUrl } = {}) {
  const profile = profileDirectory ?? await mkdtemp(join(tmpdir(), 'web-step-guide-chrome-'));
  await mkdir(profile, { recursive: true, mode: 0o700 });
  const server = pageUrl === practiceUrl
    ? spawn(process.execPath, ['fixture/server.mjs'], { cwd: project, stdio: ['ignore', 'pipe', 'inherit'] })
    : undefined;
  const stopped = server && once(server, 'exit');
  let context;
  let connected;
  let chromeProcess;
  let chromeClosed;
  try {
    if (server) {
      const firstOutput = await Promise.race([once(server.stdout, 'data'), stopped]);
      assert.match(String(firstOutput[0]), /Practice page:/, 'Fixture server must start on port 4173');
    }
    if (allowComponentUpdates) {
      // Let Chrome initialize its own model updater and feature trials, without
      // the default Chromium switches Playwright adds when it launches Chrome.
      const executable = process.env.GUIDE_CHROME_EXECUTABLE ??
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
      // Chrome writes this port file after startup. Ignore stale endpoints.
      await rm(join(profile, 'DevToolsActivePort'), { force: true });
      chromeProcess = spawn(executable, [
        '--user-data-dir=' + profile,
        '--remote-debugging-port=0',
        '--enable-unsafe-extension-debugging',
        '--no-first-run',
        '--no-default-browser-check',
        'about:blank'
      ], { stdio: 'ignore' });
      chromeClosed = new Promise(resolve => {
        chromeProcess.once('error', resolve);
        chromeProcess.once('exit', () => resolve(new Error('Dedicated Chrome process exited.')));
      });
      const port = await Promise.race([
        until(async () => {
          const address = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(error => {
            if (error.code !== 'ENOENT') throw error;
            return '';
          });
          return /^([1-9]\d*)\n/.exec(address)?.[1];
        }, 'the dedicated Chrome DevTools endpoint', 15_000),
        chromeClosed.then(error => { throw error; })
      ]);
      connected = await chromium.connectOverCDP('http://127.0.0.1:' + port);
      [context] = connected.contexts();
    } else {
      context = await chromium.launchPersistentContext(profile, {
        channel: 'chrome',
        headless: false,
        ignoreDefaultArgs: ['--disable-extensions'],
        args: ['--enable-unsafe-extension-debugging']
      });
    }
    const browser = await context.browser().newBrowserCDPSession();
    const version = await browser.send('Browser.getVersion');
    const { id } = await browser.send('Extensions.loadUnpacked', { path: extensionDir });
    const extensionUrl = 'chrome-extension://' + id;
    const page = context.pages()[0];
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded' });

    const worker = await until(() => context.serviceWorkers().find(candidate => candidate.url().startsWith(extensionUrl)),
      'extension service worker');
    await until(() => worker.evaluate(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick),
      'toolbar action configuration');

    const targets = async () => (await browser.send('Target.getTargets', { filter: [{}] })).targetInfos;
    const tab = await until(async () => (await targets()).find(candidate =>
      candidate.type === 'tab' && candidate.url === page.url()), 'the real Chrome tab');
    await browser.send('Extensions.triggerAction', { id, targetId: tab.targetId });
    const panelTarget = await until(async () => (await targets()).find(candidate =>
      candidate.type === 'page' && candidate.url === extensionUrl + '/panel.html'), 'native side panel target');
    await until(async () => {
      const sidePanels = await worker.evaluate(() => chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }));
      return sidePanels.some(panel => panel.documentUrl.endsWith('/panel.html'));
    }, 'SIDE_PANEL extension context');
    const panel = await attachPanel(browser, panelTarget.targetId);
    return await run({ panel, page, worker, browser, context, version });
  } finally {
    try {
      if (connected) await connected.close();
      else await context?.close();
    } finally {
      if (chromeProcess?.exitCode === null && chromeProcess.signalCode === null) chromeProcess.kill();
      await chromeClosed;
      if (server?.exitCode === null && server.signalCode === null) server.kill();
      await stopped;
      if (!profileDirectory) await rm(profile, { recursive: true, force: true });
    }
  }
}
