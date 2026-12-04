import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

/** Stop a spawned Chrome process gracefully, escalating to SIGKILL if needed. */
export async function stopChromeProcess(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  await new Promise((resolve) => {
    const force = setTimeout(() => { try { proc.kill('SIGKILL'); } catch (_) {} resolve(); }, 1000);
    proc.once('exit', () => { clearTimeout(force); resolve(); });
    try { proc.kill('SIGTERM'); } catch (_) { clearTimeout(force); resolve(); }
  });
}

/** Launch headless Chrome with WebGL flags and resolve its active CDP port reliably. */
export async function launchHeadlessChrome(chromePath, userDataDir, initialUrl = 'about:blank') {
  let chrome = null;
  let cdpPort = null;
  let chromeStderr = '';
  for (let attempt = 0; attempt < 2 && !cdpPort; attempt++) {
    chromeStderr = '';
    const attemptDir = path.join(userDataDir, `a${attempt}`);
    fs.mkdirSync(attemptDir, { recursive: true });
    chrome = spawn(chromePath, [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist',
      `--user-data-dir=${attemptDir}`, initialUrl
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    chrome.stderr.on('data', (chunk) => {
      chromeStderr += chunk.toString();
      const match = chromeStderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
      if (match) cdpPort = parseInt(match[1], 10);
    });
    const pf = path.join(attemptDir, 'DevToolsActivePort');
    for (let i = 0; i < 250 && !cdpPort; i++) {
      if (chrome.exitCode !== null) break;
      if (fs.existsSync(pf)) {
        const parsed = parseInt((fs.readFileSync(pf, 'utf-8').split('\n')[0] || '').trim(), 10);
        if (Number.isInteger(parsed) && parsed > 0) { cdpPort = parsed; break; }
      }
      await new Promise(r => setTimeout(r, 100));
    }
    if (!cdpPort) await stopChromeProcess(chrome);
  }
  if (!Number.isInteger(cdpPort) || cdpPort <= 0) {
    throw new Error(`Chrome CDP port unavailable: ${chromeStderr.slice(0, 400)}`);
  }
  return { chrome, cdpPort };
}

/** Connect to the active page WebSocket with timeout and crash rejection guards. */
export async function connectCdpSession(cdpPort, { collectConsoleErrors = false } = {}) {
  let targetPage = null;
  for (let i = 0; i < 15 && !targetPage; i++) {
    const pages = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    targetPage = pages.find(p => p.type === 'page') || pages[0] || null;
    if (!targetPage) await new Promise(r => setTimeout(r, 100));
  }
  if (!targetPage?.webSocketDebuggerUrl) {
    throw new Error(`Chrome CDP page target unavailable on port ${cdpPort}`);
  }
  const ws = new WebSocket(targetPage.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let msgId = 1;
  const pending = new Map();
  const consoleErrors = [];
  const rejectAll = (reason) => {
    for (const [id, entry] of pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(reason);
      pending.delete(id);
    }
  };
  ws.onerror = () => rejectAll(new Error('CDP WebSocket error'));
  ws.onclose = () => rejectAll(new Error('CDP WebSocket closed unexpectedly'));
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message || JSON.stringify(msg.error))) : resolve(msg.result);
    }
    if (collectConsoleErrors && msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      consoleErrors.push(msg.params.args.map(a => a.value || a.description || '').join(' '));
    }
  };
  const cdp = (method, params = {}, timeoutMs = 15000) => new Promise((resolve, reject) => {
    const id = msgId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP timeout calling ${method}`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { ws, cdp, consoleErrors };
}
