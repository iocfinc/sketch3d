import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { connectCdpSession, launchHeadlessChrome, stopChromeProcess } from '../mcp/cdpHelper.mjs';

export async function runPhaseCBrowserParity({ rootDir, chromePath, mime, treeBundle, lampBundle, assert }) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketch3d-c-cdp-'));
  const server = http.createServer((req, res) => {
    let rel = '';
    try { rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, ''); } catch (_) { res.writeHead(400); res.end('Bad'); return; }
    const fp = path.resolve(rootDir, rel || 'index.html');
    if (fp !== rootDir && !fp.startsWith(rootDir + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
    if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(fp).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  let chrome = null;
  let ws = null;
  try {
    const launched = await launchHeadlessChrome(chromePath, userDataDir);
    chrome = launched.chrome;
    const sock = await connectCdpSession(launched.cdpPort, { collectConsoleErrors: true });
    ws = sock.ws;
    const { cdp, consoleErrors } = sock;
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('DOM.enable');
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
    await new Promise(r => setTimeout(r, 1000));

    for (const [label, bundle] of [['Dual-Shell Tree', treeBundle], ['Open Basket Lamp', lampBundle]]) {
      const doc = await cdp('DOM.getDocument', { depth: 1 });
      const inp = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#loadProjectInput' });
      await cdp('DOM.setFileInputFiles', { nodeId: inp.nodeId, files: [bundle.projectJsonPath] });
      await new Promise(r => setTimeout(r, 350));
      const uiRes = await cdp('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const meshes = window.sketch3d.viewport3D.partsGroup.children.filter(c => c.isMesh);
          const box = new window.THREE.Box3();
          meshes.forEach(m => { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); });
          return {
            parts: window.sketch3d.state.parts.length,
            printerProfile: document.getElementById('printerProfileSelect')?.value,
            slicerTarget: document.getElementById('slicerTargetSelect')?.value,
            slicerProfile: document.getElementById('slicerProfileSelect')?.value,
            fitBadge: document.getElementById('fitBadge')?.textContent,
            w: +(box.max.x - box.min.x).toFixed(2),
            d: +(box.max.z - box.min.z).toFixed(2),
            h: +(box.max.y - box.min.y).toFixed(2)
          };
        })()`
      });
      const ui = uiRes.result.value;
      const mcpBox = bundle.boundingBoxMm;
      const match = Math.abs(ui.w - mcpBox.width) <= 0.6 && Math.abs(ui.d - mcpBox.depth) <= 0.6 && Math.abs(ui.h - mcpBox.height) <= 0.6;
      assert(match && ui.printerProfile === bundle.printerProfile && ui.slicerTarget === bundle.slicerTarget,
        `${label}: Browser reload matches MCP bounding box & printer/slicer state`,
        `browser=${ui.w}x${ui.d}x${ui.h} vs mcp=${mcpBox.width}x${mcpBox.depth}x${mcpBox.height} (${ui.printerProfile}/${ui.slicerTarget})`);
    }

    const pSwitch = await cdp('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.getElementById('stageTab5').click();
        const sel = document.getElementById('printerProfileSelect');
        sel.value = 'bambu_a1_mini';
        sel.dispatchEvent(new Event('change'));
        return {
          fit: document.getElementById('fitBadge')?.textContent,
          arrange: document.getElementById('autoArrangeBtn')?.textContent,
          badge: document.getElementById('printerBadgeLabel')?.textContent
        };
      })()`
    });
    assert(pSwitch.result.value.arrange.includes('180×180') && pSwitch.result.value.fit.includes('A1 Mini'),
      'Stage 5 #printerProfileSelect dynamically updates #fitBadge and #autoArrangeBtn bounds',
      `${pSwitch.result.value.fit} | ${pSwitch.result.value.arrange}`);
    assert(consoleErrors.length === 0, 'Zero browser console errors during Phase C parity verification', consoleErrors.join(' | '));
  } finally {
    try { ws?.close(); } catch (_) {}
    await stopChromeProcess(chrome);
    await new Promise(resolve => server.close(() => resolve()));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}
