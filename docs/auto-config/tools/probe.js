/* Chạy tools/detect.js trên một bộ trang thật, in bảng tín hiệu + config đoán được.
 *
 *   node probe.js [corpus.json] [out.json]
 *
 * corpus: [{ name, url, follow?: true }] — follow: mở trang chủ rồi đi theo link bài viết đầu tiên
 * (đường dẫn kiểu slug-có-gạch hoặc .html) để có một trang "bài".
 * Cài: npm i playwright && npx playwright install chromium (xem docs/auto-config/README.md).
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const corpusPath = process.argv[2] || path.join(__dirname, 'corpus.json');
const outPath = process.argv[3] || 'probe-out.json';
const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
const detectSrc = fs.readFileSync(path.join(__dirname, 'detect.js'), 'utf8');

// findArticle hiện tại của readmode.js (đối chứng)
const BASELINE = () => {
  const vis = el => el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0;
  const len = el => (el?.innerText || '').trim().length;
  const arts = [...document.querySelectorAll('article')].filter(vis);
  if (arts.length === 1 && len(arts[0]) > 300) return arts[0];
  const main = document.querySelector('main, [role="main"]');
  if (main && vis(main) && len(main) > 200) return main;
  return null;
};

// Link bài: cùng host, đoạn cuối đường dẫn là slug dài (≥ 5 từ); trang chuyên mục có slug ngắn hơn
const pickArticle = () => {
  const host = location.hostname.replace(/^www\./, '');
  const SKIP = /\/(tag|tags|category|categories|author|topics?|chu-de|event|su-kien|videos?|tim-kiem|search)\b/i;
  const score = a => {
    const last = decodeURIComponent(a.pathname).replace(/\/$/, '').split('/').pop().replace(/\.\w+$/, '');
    return last.split('-').filter(w => /^\p{L}+$/u.test(w)).length;
  };
  const links = [...document.querySelectorAll('a[href]')].slice(0, 400)
    .filter(a => a.hostname.replace(/^www\./, '') === host && !SKIP.test(a.pathname) && score(a) >= 5);
  return links[0]?.href || null;
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await browser.newContext({
    locale: 'vi-VN',
    viewport: { width: 1280, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  });
  const results = [];
  for (const entry of corpus) {
    const page = await ctx.newPage();
    const row = { name: entry.name, url: entry.url };
    try {
      await page.goto(entry.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2500);
      if (entry.follow) {
        const next = await page.evaluate(pickArticle);
        if (!next) throw new Error('không tìm được link bài');
        row.url = next;
        await page.goto(next, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(2500);
      }
      await page.addScriptTag({ content: detectSrc }).catch(() => page.evaluate(detectSrc));
      const r = await page.evaluate(baselineSrc => {
        const baseline = eval('(' + baselineSrc + ')')();
        const out = Detect.run(document);
        const el = out.signals.scopeEl;
        const t = e => (e?.innerText || '').replace(/\s+/g, ' ').trim();
        out.signals.scopeEl = undefined;
        out.scopeText = t(el).slice(0, 160);
        out.baseline = baseline ? { same: baseline === el, contains: !!(el && baseline.contains(el)), inside: !!(el && el.contains(baseline)), len: t(baseline).length, tag: baseline.localName } : null;
        out.finalUrl = location.href;
        out.title = document.title;
        return out;
      }, BASELINE.toString());
      Object.assign(row, r);
      if (!entry.follow) row.url = r.finalUrl;
    } catch (e) {
      row.error = String(e.message || e).split('\n')[0];
    }
    results.push(row);
    const s = row.signals || {};
    console.log([
      row.name.padEnd(14),
      row.error ? 'ERR ' + row.error : [
        (row.config?.type || '-').padEnd(8),
        'ld:' + (s.ldTypes || []).slice(0, 4).join(','),
        'scope:' + (row.provenance?.scope?.from || '-'),
        'search:' + (row.provenance?.['search.url']?.from?.slice(0, 18) || '-') + '/' + (row.provenance?.['search.input']?.from || '-'),
        row.ms + 'ms',
      ].join(' | '),
    ].join(' '));
    await page.close();
  }
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  await browser.close();
})();
