/* Chạy tools/detect.js (+ tools/extras.js) trên một bộ trang thật, in bảng tín hiệu + config đoán được.
 *
 *   node probe.js [corpus.json] [out.json]          LOCALE=en-US để đổi locale (mặc định vi-VN)
 *
 * corpus: [{ name, url, follow?, pair?, pick?, article? }]
 *   follow: true   mở trang chủ rồi đi theo link bài đầu tiên, chỉ đo trang bài (corpus.json cũ)
 *   pair: true     đo CẢ trang list (url) LẪN một trang bài: 2 dòng kết quả, kind = 'list' | 'article'
 *     pick         selector link bài trên trang list (mặc định: heuristic pickArticle)
 *     article      URL bài cố định (bỏ qua pick)
 * Với trang list còn đo cuộn: số item của nhóm lặp lớn nhất trước / sau khi cuộn tới cuối 3 lần.
 * Lọc: ONLY=hn,devto chỉ chạy các tên này. Cài: xem research.md § 6.
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const corpusPath = process.argv[2] || path.join(__dirname, 'corpus.json');
const outPath = process.argv[3] || 'probe-out.json';
const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
const detectSrc = fs.readFileSync(path.join(__dirname, 'detect.js'), 'utf8');
const extrasSrc = fs.readFileSync(path.join(__dirname, 'extras.js'), 'utf8');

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
const pickArticle = sel => {
  if (sel) return document.querySelector(sel)?.href || null;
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

const inject = async page => {
  // CSP chặn script inline thì addScriptTag không ném lỗi mà script không chạy: kiểm tra rồi evaluate
  await page.addScriptTag({ content: detectSrc + '\n' + extrasSrc }).catch(() => {});
  if (!await page.evaluate(() => !!globalThis.Detect && !!globalThis.Extras)) {
    await page.evaluate(detectSrc);
    await page.evaluate(extrasSrc);
  }
};

const measure = page => page.evaluate(baselineSrc => {
  const baseline = eval('(' + baselineSrc + ')')();
  const out = Detect.run(document);
  const el = out.signals.scopeEl;
  const t = e => (e?.innerText || '').replace(/\s+/g, ' ').trim();
  const h1 = [...document.querySelectorAll('h1')].find(e => e.checkVisibility());
  out.signals.scopeEl = undefined;
  out.scopeText = t(el).slice(0, 160);
  out.scopeLen = t(el).length;
  out.scopeHasH1 = !!(el && h1 && el.contains(h1));
  out.baseline = baseline ? {
    same: baseline === el, contains: !!(el && baseline.contains(el)), inside: !!(el && el.contains(baseline)),
    len: t(baseline).length, tag: baseline.localName, hasH1: !!(h1 && baseline.contains(h1)),
  } : null;
  out.extras = Extras.run(document);
  out.finalUrl = location.href;
  out.title = document.title;
  return out;
}, BASELINE.toString());

const go = async (page, url) => {
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);
  return resp ? resp.status() : null;
};

const print = row => {
  const s = row.signals || {};
  const x = row.extras || {};
  console.log([
    (row.name + (row.kind ? ':' + row.kind[0] : '')).padEnd(16),
    row.error ? 'ERR ' + row.error : [
      String(row.status).padEnd(3),
      (row.config?.type || '-').padEnd(7),
      'ld:' + (s.ldTypes || []).slice(0, 4).join(','),
      'pf:' + (x.platform?.marks || []).join(','),
      'scope:' + (row.provenance?.scope?.from || '-') + '/' + (row.baseline?.tag || '-'),
      'search:' + (row.provenance?.['search.url']?.from?.slice(0, 14) || '-') + '/' + (row.provenance?.['search.input']?.from || '-'),
      'list:' + (x.list?.top ? x.list.top.sig.slice(0, 30) + '×' + x.list.top.count : '-') + (row.scroll ? '→' + row.scroll.after : ''),
      'cmt:' + (x.comments?.count || 0) + '/d' + (x.comments?.maxDepth || 0),
      x.block ? 'BLOCK:' + x.block : '',
    ].join(' | '),
  ].join(' '));
};

(async () => {
  // HEADFUL=1 CHROME=<đường dẫn Chrome thật>: cho site chặn Chromium headless (Cloudflare)
  const browser = await chromium.launch({ headless: !process.env.HEADFUL, executablePath: process.env.CHROME || undefined });
  const ctx = await browser.newContext({
    locale: process.env.LOCALE || 'vi-VN',
    viewport: { width: 1280, height: 900 },
    // Chrome thật: giữ UA gốc (UA giả lệch phiên bản làm Cloudflare chặn)
    userAgent: process.env.CHROME ? undefined : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  });
  const results = [];
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  for (const entry of corpus) {
    if (only && !only.includes(entry.name)) continue;
    const page = await ctx.newPage();
    const rows = [];
    try {
      if (entry.pair) {
        const list = { name: entry.name, kind: 'list', url: entry.url };
        rows.push(list);
        list.status = await go(page, entry.url);
        await inject(page);
        Object.assign(list, await measure(page));
        const next = entry.article || await page.evaluate(pickArticle, entry.pick || null);
        // cuộn: nhóm lặp có lớn lên không (infinite scroll / tải lười)
        const before = await page.evaluate(() => Extras.count());
        for (let i = 0; i < 3; i++) {
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
          await page.waitForTimeout(1500);
        }
        list.scroll = { before, after: await page.evaluate(() => Extras.count()) };
        print(list);
        const art = { name: entry.name, kind: 'article', url: next };
        rows.push(art);
        if (!next) throw new Error('không tìm được link bài');
        art.status = await go(page, next);
        await inject(page);
        Object.assign(art, await measure(page));
        print(art);
      } else {
        const row = { name: entry.name, url: entry.url };
        rows.push(row);
        row.status = await go(page, entry.url);
        if (entry.follow) {
          const next = await page.evaluate(pickArticle, null);
          if (!next) throw new Error('không tìm được link bài');
          row.url = next;
          row.status = await go(page, next);
        }
        await inject(page);
        Object.assign(row, await measure(page));
        if (!entry.follow) row.url = row.finalUrl;
        print(row);
      }
    } catch (e) {
      const row = rows[rows.length - 1];
      row.error = String(e.message || e).split('\n')[0];
      print(row);
    }
    results.push(...rows);
    await page.close();
  }
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  await browser.close();
})();
