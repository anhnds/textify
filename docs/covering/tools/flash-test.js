// Đo chớp khi click link trong lớp phủ sang trang mới. Xem ../testing.md
//   node flash-test.js <extension-dir> [same|cross]
// Cần: npm i playwright pngjs (chạy từ thư mục có node_modules đó).
'use strict';

const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
// Nạp playwright/pngjs từ thư mục đang đứng (không cài vào repo)
const requireCwd = require('module').createRequire(path.join(process.cwd(), 'noop.js'));
const { chromium } = requireCwd('playwright');
const { PNG } = requireCwd('pngjs');

const EXT = path.resolve(process.argv[2] || '.');
const MODE = process.argv[3] || 'cross';
const OVERLAY = process.env.OVERLAY || '#readmode-extension';
const COVER_RGB = (process.env.COVER_RGB || '0,0,0').split(',').map(Number);
const CHROME = process.env.CHROME || undefined;

/* ---------- hai trang thử ---------- */

const filler = n => Array.from({ length: n }, (_, i) =>
  '<p>Đoạn ' + i + ': lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor.</p>').join('');

const pageA = target => '<!doctype html><html><head><title>A</title></head><body style="background:#fff">' +
  '<h1>Trang A</h1><p><a href="' + target + '">Sang trang B</a></p>' + filler(10) + '</body></html>';

// Trang đích: nền đỏ, HTML về rải rác trong 1.2s
const serveB = res => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.write('<!doctype html><html><head><title>B</title><style>html,body{background:#f00;color:#fff}</style></head><body><h1>Trang B</h1>' + filler(2));
  setTimeout(() => res.write(filler(10)), 600);
  setTimeout(() => res.end('</body></html>'), 1200);
};

const target = MODE === 'same' ? 'http://127.0.0.1:4101/b' : 'http://127.0.0.1:4102/b';
const s1 = http.createServer((req, res) => {
  if (req.url.startsWith('/b')) return serveB(res);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(pageA(target));
}).listen(4101);
const s2 = http.createServer((_req, res) => serveB(res)).listen(4102);

/* ---------- phân loại khung hình ---------- */

const near = (a, b) => Math.abs(a - b) < 4;

const classify = buf => {
  const { data } = PNG.sync.read(buf);
  const n = data.length / 4;
  let red = 0, white = 0, cover = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (r > 200 && g < 70 && b < 70) red++;
    else if (r > 240 && g > 240 && b > 240) white++;
    else if (near(r, COVER_RGB[0]) && near(g, COVER_RGB[1]) && near(b, COVER_RGB[2])) cover++;
  }
  if (red / n > 0.01) return 'đỏ';
  if (white / n > 0.5) return 'trắng';
  if (cover / n > 0.995) return 'trống';
  return 'lớp phủ';
};

const LABEL = { 'đỏ': 'ĐỎ (trang đích lộ)', 'trắng': 'TRẮNG', 'trống': 'nền trống', 'lớp phủ': 'lớp phủ có chữ' };

const paints = page => page.evaluate(() =>
  performance.getEntriesByType('paint').map(e => e.name + '@' + Math.round(e.startTime)).join(', '));

/* ---------- chạy ---------- */

// Bật cờ cho đúng một tab: định dạng của Textify (chrome.storage.session 'tab:<id>')
const enableTab = (sw, urlPattern) => sw.evaluate(async pattern => {
  const [tab] = await chrome.tabs.query({ url: pattern });
  await chrome.storage.session.set({ ['tab:' + tab.id]: true });
}, urlPattern);

(async () => {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'flash-')), {
    executablePath: CHROME,
    headless: true,
    viewport: { width: 800, height: 600 },
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT],
  });

  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent('serviceworker');

  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto('http://127.0.0.1:4101/a');
  await enableTab(sw, 'http://127.0.0.1:4101/*');
  await page.reload();
  await page.waitForFunction(sel => document.querySelector(sel)?.shadowRoot?.querySelector('a'), OVERLAY, { timeout: 8000 });

  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    frames.push({ t: metadata.timestamp, buf: Buffer.from(data, 'base64') });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1, maxWidth: 400, maxHeight: 300 });

  // Click link "Sang trang B" bên trong lớp phủ (chuột thật)
  const box = await page.evaluate(sel => {
    const a = [...document.querySelector(sel).shadowRoot.querySelectorAll('a')]
      .find(x => x.textContent.includes('Sang trang B'));
    a.scrollIntoView({ block: 'center' });
    const r = a.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, OVERLAY);
  await page.mouse.click(box.x, box.y);

  await page.waitForURL(/\/b$/);
  const opened = await page.waitForFunction(sel => document.querySelector(sel), OVERLAY, { timeout: 8000 })
    .then(() => true, () => false);
  await page.waitForTimeout(800);
  await cdp.send('Page.stopScreencast').catch(() => {});

  const t0 = frames[0]?.t ?? 0;
  const kinds = frames.map(f => ({ ms: Math.round((f.t - t0) * 1000), kind: classify(f.buf) }));
  let prev = null;
  for (const { ms, kind } of kinds) {
    if (kind !== prev) console.log('  +' + ms + 'ms', LABEL[kind]);
    prev = kind;
  }
  const count = k => kinds.filter(x => x.kind === k).length;
  console.log(MODE, '| frames:', kinds.length, '| overlay on B:', opened, '| đỏ:', count('đỏ'), '| trống:', count('trống'));
  console.log('paint on B:', await paints(page));

  // Tab không liên quan (không opener): không được có lớp phủ, phải vẽ sớm
  const otherPage = ctx.waitForEvent('page');
  await sw.evaluate(() => chrome.tabs.create({ url: 'http://127.0.0.1:4102/b' }));
  const other = await otherPage;
  await other.waitForLoadState();
  await other.waitForTimeout(300);
  const otherOverlay = await other.evaluate(sel => !!document.querySelector(sel), OVERLAY);
  console.log('tab khác: overlay=' + otherOverlay + ', ' + await paints(other));

  await ctx.close();
  s1.close();
  s2.close();
})().catch(error => {
  console.error(error);
  process.exit(1);
});
