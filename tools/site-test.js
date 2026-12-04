// Test Textify bước 1–4: config trang (scope, hide, expand, ready, nav, search, actions, pages) + bảng [s]
// node tools/site-test.js <repo> <chrome path>   (chạy ở thư mục có node_modules/playwright, xem README)
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const requireCwd = require('module').createRequire(path.join(process.cwd(), 'noop.js'));
const { chromium } = requireCwd('playwright');

const [EXT, CHROME] = process.argv.slice(2);
const PORT = 4111;

const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
const filler = 'Đoạn văn mẫu dài để trang có đủ chữ cho read mode trích. '.repeat(8);

const PAGES = {
  '/a': page('Trang A', `
    <nav><a href="/">Home</a></nav>
    <form action="/search"><input name="q" placeholder="search"><button>Go</button></form>
    <div id="content">
      <h1>Bài A</h1><p>${filler}</p>
      <div class="ad">QUẢNG CÁO KHÔNG ĐƯỢC HIỆN</div>
      <p id="hiddenpart" style="display:none">NỘI DUNG MỞ RỘNG</p>
      <span class="expand-me" onclick="document.getElementById('hiddenpart').style.display='block'">bung</span>
    </div>
    <aside>Ngoài scope ASIDE-TEXT</aside>
    <a class="morelink" href="/b">More</a>`),
  '/b': page('Trang B', `<div id="content"><h1>Bài B</h1><p>${filler}</p></div>`),
  '/slow': page('Slow', `<div id="content"></div><script>
    setTimeout(() => { document.getElementById('content').innerHTML = '<p id="late">CHỮ ĐẾN MUỘN</p>'; }, 800);
  </script>`),
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('content-type', 'text/html; charset=utf-8');
  if (url.pathname === '/search') {
    return res.end(page('Search', `<div id="content"><h1>Kết quả cho ${url.searchParams.get('q')}</h1><p>${filler}</p></div>`));
  }
  res.end(PAGES[url.pathname] || page('404', 'không có'));
});

const USER_SITES = {
  '127.0.0.1': {
    id: 'test',
    scope: '#content',
    hide: ['.ad'],
    expand: ['.expand-me'],
    nav: { home: '/a', next: 'a.morelink' },
    search: { input: 'input[name="q"]' },
    pages: [{ path: '^/slow', ready: '#late' }],
  },
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  -> ' + detail));
};

const shadow = (p, fn, arg) => p.evaluate(([src, a]) => {
  const root = document.getElementById('readmode-extension')?.shadowRoot;
  return root ? new Function('root', 'arg', src)(root, a) : null;
}, [fn, arg]);

const text = p => shadow(p, 'return root.querySelector(".rm").innerText');
const waitOverlay = (p, needle) => p.waitForFunction(n => {
  const t = document.getElementById('readmode-extension')?.shadowRoot?.querySelector('.rm')?.innerText || '';
  return t.includes(n);
}, needle, { timeout: 8000 });

(async () => {
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'textify-')), {
    executablePath: CHROME,
    headless: true,
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT],
  });
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent('serviceworker');

  const errors = [];
  const p = ctx.pages()[0] || await ctx.newPage();
  p.on('pageerror', e => errors.push(String(e)));
  p.on('console', m => m.type() === 'error' && errors.push(m.text()));

  await sw.evaluate(sites => chrome.storage.local.set({ sites }), USER_SITES);
  await p.goto(`http://127.0.0.1:${PORT}/a`);
  await sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
    await chrome.storage.session.set({ ['tab:' + tab.id]: true });
  });
  await p.reload();
  await waitOverlay(p, 'Bài A');

  let t = await text(p);
  check('prompt dùng site.id', t.includes('$ test'), t.slice(0, 200));
  check('hide: .ad bị bỏ', !t.includes('QUẢNG CÁO'));
  check('scope: aside ngoài #content không hiện (chế độ bài viết)', !t.includes('ASIDE-TEXT'));
  check('nút [n] sau + [s] config + [t]', ['[n] sau', '[s] config', '[t] giao diện'].every(x => t.includes(x)), t.slice(0, 300));
  check('thanh search ở đáy', !!(await shadow(p, 'return !!root.querySelector(".tx-foot .tx-search")')));
  check('nút ← lùi / ⌂ (có nav.home)', t.includes('← lùi') && t.includes('⌂'));

  // expand
  await p.keyboard.press('e');
  await waitOverlay(p, 'NỘI DUNG MỞ RỘNG').then(() => check('expand: phím e bấm .expand-me', true))
    .catch(async () => check('expand: phím e bấm .expand-me', false, (await text(p)).slice(-300)));

  // config panel
  await p.keyboard.press('s');
  const area = await shadow(p, 'const ta = root.querySelector(".tx-config textarea"); return ta && !root.querySelector(".tx-config").hidden ? ta.value : null');
  check('[s] mở bảng config với config người dùng', !!area && area.includes('"expand-me"') === false && area.includes('.expand-me'), String(area).slice(0, 200));
  const probe = await shadow(p, 'return root.querySelector(".tx-probe").innerText');
  check('bảng [s] hiện số khớp', /scope\s+#content\s+1 khớp/.test(probe) && /nav\.next\s+a\.morelink\s+1 khớp/.test(probe), probe);

  // sửa JSON sai -> báo lỗi, không lưu
  await shadow(p, `const ta = root.querySelector(".tx-config textarea"); ta.value = '{"scope": "##bad", "foo": 1}'; ta.dispatchEvent(new Event('input'));`);
  await p.waitForTimeout(400);
  const status = await shadow(p, 'return root.querySelector(".tx-status").innerText');
  check('check: selector hỏng + trường lạ', status.includes('scope: selector hỏng') && status.includes('foo: trường lạ'), status);

  // Esc: rời textarea, Esc lần 2 đóng bảng, lớp phủ vẫn mở
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  const panelHidden = await shadow(p, 'return root.querySelector(".tx-config").hidden');
  check('Esc đóng bảng trước, không thoát lớp phủ', panelHidden === true);

  // lưu config mới có action -> lớp phủ mở lại với nút mới
  await p.keyboard.press('s');
  const next = { ...USER_SITES['127.0.0.1'], actions: [{ key: 'x', label: 'sang B', click: 'a.morelink' }] };
  await shadow(p, `const ta = root.querySelector(".tx-config textarea"); ta.value = a_json; ta.dispatchEvent(new Event('input'));`.replace('a_json', JSON.stringify(JSON.stringify(next))));
  await shadow(p, `[...root.querySelectorAll(".tx-config button")].find(b => b.textContent === "Lưu").click()`);
  await waitOverlay(p, '[x] sang B').then(() => check('Lưu config -> mở lại có nút action', true))
    .catch(async () => check('Lưu config -> mở lại có nút action', false, (await text(p)).slice(0, 300)));
  const stored = await sw.evaluate(() => chrome.storage.local.get('sites'));
  check('config lưu vào storage.local.sites', stored.sites?.['127.0.0.1']?.actions?.[0]?.key === 'x', JSON.stringify(stored));

  // search: điền ô của trang + submit form
  await p.keyboard.press('/');
  await p.keyboard.type('xin chao');
  await p.keyboard.press('Enter');
  await waitOverlay(p, 'Kết quả cho xin chao').then(() => check('search: điền input trang + submit', true))
    .catch(async () => check('search: điền input trang + submit', false, p.url()));

  // nav.home là URL
  await p.goto(`http://127.0.0.1:${PORT}/a`);
  await waitOverlay(p, 'Bài A');
  await p.keyboard.press('n');
  await waitOverlay(p, 'Bài B').then(() => check('nav.next: phím n click a.morelink', true))
    .catch(() => check('nav.next: phím n click a.morelink', false, p.url()));

  // pages[] + ready
  await p.goto(`http://127.0.0.1:${PORT}/slow`);
  await waitOverlay(p, 'CHỮ ĐẾN MUỘN').then(() => check('pages[].ready: chờ #late rồi mới trích', true))
    .catch(async () => check('pages[].ready: chờ #late rồi mới trích', false, (await text(p)).slice(0, 300)));

  // Trang không có config: như cũ
  await p.goto(`http://localhost:${PORT}/a`);
  await sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'http://localhost/*' });
    await chrome.storage.session.set({ ['tab:' + tab.id]: true });
  });
  await p.reload();
  await waitOverlay(p, 'Bài A');
  t = await text(p);
  check('không config: "$ read", không search, vẫn có [s]', t.includes('$ read') && !(await shadow(p, 'return !!root.querySelector(".tx-foot")')) && t.includes('[s] config'), t.slice(0, 200));
  check('không config: .ad vẫn hiện (không hide)', t.includes('QUẢNG CÁO'));

  // Esc thoát
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  check('Esc thoát lớp phủ', !(await p.evaluate(() => !!document.getElementById('readmode-extension'))));

  check('không lỗi JS trên trang', errors.length === 0, errors.join(' | '));

  await ctx.close();
  server.close();
  const failed = results.filter(ok => !ok).length;
  console.log(failed ? failed + ' FAIL' : 'ALL PASS (' + results.length + ')');
  process.exit(failed ? 1 : 0);
})().catch(error => {
  console.error(error);
  process.exit(2);
});
