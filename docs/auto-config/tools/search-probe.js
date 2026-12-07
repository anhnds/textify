/* Đo search trên các site mà probe.js không thấy search (research-search.md).
 *
 *   node search-probe.js [corpus-search.json] [out.json]
 *
 * corpus: [{ name, pages: [url…], tries: [url có {q}…] }]
 *   pages  trang để tìm tín hiệu search (list, bài): chạy Detect.run + searchHints (dưới)
 *   tries  URL search ứng viên: mở với một từ thật (Q) và một từ rác (JUNK) rồi so:
 *          - status, URL cuối (có bị chuyển hướng / bỏ tham số không)
 *          - từ khoá có trong <title> / trong value của một input không
 *          - nội dung hai lần mở có khác nhau không (giống hệt → site bỏ qua tham số)
 * Q=kubernetes mặc định (đổi bằng env Q). ONLY=a,b lọc theo tên. Cài: xem research.md § 6.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const corpusPath = process.argv[2] || path.join(__dirname, 'corpus-search.json');
const outPath = process.argv[3] || 'search-out.json';
const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
const detectSrc = fs.readFileSync(path.join(__dirname, 'detect.js'), 'utf8');
const Q = process.env.Q || 'kubernetes';
const JUNK = 'zzqxnotfound';

// Tín hiệu search trong DOM mà Detect (form[role=search], input[type=search], input[name=q|s|…]) có thể bỏ sót
const searchHints = () => {
  const vis = e => (e.checkVisibility ? e.checkVisibility() : e.getClientRects().length > 0);
  const t = s => (s || '').replace(/\s+/g, ' ').trim();
  const RE = /\bsearch\b/i; // không bắt "research"
  const label = e => t([e.getAttribute('aria-label'), e.getAttribute('title'), e.innerText || e.textContent].join(' | '));
  const triggers = [...document.querySelectorAll('button, a[href], [role=button], summary')]
    .filter(e => RE.test(label(e)) || RE.test(e.getAttribute('data-testid') || '') || (e.localName === 'a' && /\/search\b/i.test(e.pathname)))
    .slice(0, 8)
    .map(e => ({ tag: e.localName, label: label(e).slice(0, 60), href: e.getAttribute('href'), aria: e.getAttribute('aria-label'), expanded: e.getAttribute('aria-expanded'), vis: vis(e) }));
  const textInputs = 'input:not([type]), input[type=text], input[type=search]';
  const forms = [...document.querySelectorAll('form')].filter(f => f.querySelector(textInputs))
    .map(f => ({ action: f.getAttribute('action'), method: f.getAttribute('method'), role: f.getAttribute('role'), id: f.id || null,
      inputs: [...f.querySelectorAll('input')].map(i => (i.type || 'text') + ':' + (i.name || '∅')).join(','), vis: vis(f) }));
  const inputs = [...document.querySelectorAll(textInputs)].map(i => {
    const lab = i.labels?.[0] ? t(i.labels[0].innerText || i.labels[0].getAttribute('aria-label')) : '';
    return { name: i.name || null, type: i.type, placeholder: i.placeholder || null, aria: i.getAttribute('aria-label'), role: i.getAttribute('role'), label: lab || null, id: i.id || null, inForm: !!i.form, vis: vis(i) };
  }).filter(i => RE.test([i.name, i.placeholder, i.aria, i.label, i.id].join(' ')) || /looking for/i.test(i.placeholder || ''));
  return { triggers, forms, inputs, wpApi: !!document.querySelector('link[rel="https://api.w.org/"]') };
};

const tryUrl = async (page, tmpl, q) => {
  const url = tmpl.replace('{q}', encodeURIComponent(q));
  let status = null;
  try { const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); status = r && r.status(); }
  catch (e) { return { url, error: String(e.message).split('\n')[0] }; }
  await page.waitForTimeout(4000);
  return page.evaluate(([q, url, status]) => {
    const text = (document.body?.innerText || '').replace(/\s+/g, ' ');
    return {
      url, status, finalUrl: location.href, title: document.title,
      qInTitle: document.title.toLowerCase().includes(q.toLowerCase()),
      qInInput: [...document.querySelectorAll('input')].some(i => (i.value || '').toLowerCase() === q.toLowerCase()),
      bodyClass: (document.body?.className || '').slice(0, 80),
      robots: document.querySelector('meta[name=robots]')?.content || null,
      textLen: text.length, textHead: text.slice(0, 200),
    };
  }, [q, url, status]);
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    locale: 'en-US', viewport: { width: 1280, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  });
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const out = [];
  for (const site of corpus) {
    if (only && !only.includes(site.name)) continue;
    const page = await ctx.newPage();
    const row = { name: site.name, pages: [], tries: [] };
    for (const url of site.pages || []) {
      try {
        const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(3500);
        await page.evaluate(detectSrc);
        const m = await page.evaluate(h => {
          const d = Detect.run(document);
          return { det: { search: d.config.search || null, from: d.provenance['search.url']?.from || d.provenance['search.input']?.from || null },
            hints: eval('(' + h + ')')(), title: document.title, finalUrl: location.href };
        }, searchHints.toString());
        row.pages.push({ url, status: r && r.status(), ...m });
        const tr = m.hints.triggers.map(x => `${x.tag}${x.aria ? '[aria=' + x.aria + ']' : ''}${x.href ? '→' + x.href : ''}${x.vis ? '' : '(ẩn)'}`).join(' ; ');
        const fm = m.hints.forms.map(f => `form${f.role ? '[role=' + f.role + ']' : ''} action=${f.action} ${f.inputs}${f.vis ? '' : '(ẩn)'}`).join(' ; ');
        const ip = m.hints.inputs.map(i => `input name=${i.name} ph=${i.placeholder} aria=${i.aria} label=${i.label}${i.vis ? '' : '(ẩn)'}`).join(' ; ');
        console.log(`${site.name.padEnd(12)} ${r && r.status()} ${url}\n  det: ${m.det.from || '-'} ${JSON.stringify(m.det.search)}\n  trigger: ${tr || '-'}\n  form: ${fm || '-'}\n  input: ${ip || '-'}\n  wp-api: ${m.hints.wpApi}`);
      } catch (e) {
        row.pages.push({ url, error: String(e.message).split('\n')[0] });
        console.log(`${site.name.padEnd(12)} ERR ${url} ${String(e.message).split('\n')[0]}`);
      }
    }
    for (const tmpl of site.tries || []) {
      const a = await tryUrl(page, tmpl, Q);
      const b = await tryUrl(page, tmpl, JUNK);
      const reacts = !a.error && !b.error && (a.qInTitle || a.qInInput || a.textHead !== b.textHead || Math.abs(a.textLen - b.textLen) > 50);
      row.tries.push({ tmpl, q: a, junk: b, reacts });
      console.log(`  try ${tmpl}\n    ${a.error || `${a.status} → ${a.finalUrl} | "${a.title}" | q∈title:${a.qInTitle} q∈input:${a.qInInput} | len ${a.textLen} vs junk ${b.textLen}`} | phản ứng theo q: ${reacts}`);
    }
    out.push(row);
    await page.close();
  }
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  await browser.close();
})();
