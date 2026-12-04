/* Detect — bản thử C-auto (docs/auto-config.md § 1). Chưa phải src/detect.js: dùng để đo trên trang thật
 * bằng tools/probe.js. Cùng hình dạng API dự kiến:
 *
 *   Detect.run(document) -> { config, provenance, signals, ms }
 *     config      cùng schema với sites.js (dữ liệu thuần, không hàm) + trường mới: type, title, breadcrumb, meta, feed, source
 *     provenance  { 'scope': { from: 'itemprop=articleBody', level: 'cao' | 'vừa' | 'thấp' }, ... }
 *     signals     số liệu thô để đo (không dùng trong extension)
 *
 * Chỉ querySelector + JSON.parse; không fetch (OpenSearch XML để background làm).
 */
(() => {
  'use strict';

  const $ = (s, r = document) => { try { return r.querySelector(s); } catch { return null; } };
  const $$ = (s, r = document) => { try { return [...r.querySelectorAll(s)]; } catch { return []; } };
  const text = el => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const attr = (s, a) => $(s)?.getAttribute(a) || null;
  const meta = name => attr(`meta[property="${name}"], meta[name="${name}"]`, 'content');
  const asList = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const visible = el => !!el && (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0);

  // ---------- JSON-LD ----------
  const readJsonLd = () => {
    const nodes = [];
    let errors = 0;
    const walk = node => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      if (node['@graph']) walk(node['@graph']);
      if (node['@type']) nodes.push(node);
    };
    $$('script[type="application/ld+json"]').forEach(s => {
      try { walk(JSON.parse(s.textContent)); } catch { errors++; }
    });
    const types = node => asList(node['@type']).map(String);
    const ofType = (...want) => nodes.filter(n => types(n).some(t => want.includes(t)));
    return { nodes, errors, types, ofType, blocks: $$('script[type="application/ld+json"]').length };
  };

  // Microdata: itemtype ...schema.org/X
  const microTypes = () =>
    [...new Set($$('[itemscope][itemtype]').map(el => el.getAttribute('itemtype').split('/').pop()))];

  // ---------- so khớp chữ ----------
  const words = s => String(s || '').toLowerCase().normalize('NFC').match(/[\p{L}\p{N}]+/gu) || [];
  // phần trăm từ của a có trong b (bag of words, cắt 400 từ đầu để rẻ)
  const overlap = (a, b) => {
    const wa = words(a).slice(0, 400);
    if (!wa.length) return 0;
    const wb = new Set(words(b));
    return wa.filter(w => wb.has(w)).length / wa.length;
  };

  const linkDensity = el => {
    const all = text(el).length || 1;
    const linked = $$('a', el).reduce((n, a) => n + text(a).length, 0);
    return linked / all;
  };

  // ---------- Selector ổn định cho phần tử tìm được ----------
  const HASHY = /\d{3,}|[a-z]+-[a-z0-9]{5,}$|^css-|__[a-z0-9]{5}$|^sc-|^jsx-/i;
  const selectorFor = el => {
    if (!el) return null;
    if (el.id && !HASHY.test(el.id)) return '#' + CSS.escape(el.id);
    for (const a of ['itemprop', 'data-testid', 'role']) {
      const v = el.getAttribute(a);
      if (v) {
        const s = `${el.localName}[${a}="${v}"]`;
        if ($$(s).length === 1) return s;
      }
    }
    const cls = [...el.classList].filter(c => !HASHY.test(c)).slice(0, 2).map(c => '.' + CSS.escape(c)).join('');
    const s = el.localName + cls;
    if ($$(s).length === 1) return s;
    const parent = el.parentElement && el.parentElement !== document.body ? selectorFor(el.parentElement) : null;
    return parent ? parent + ' > ' + s : s;
  };

  // ---------- Từng trường ----------
  const run = () => {
    const t0 = performance.now();
    const ld = readJsonLd();
    const config = {};
    const provenance = {};
    const set = (field, value, from, level) => {
      if (value == null || value === '' || field in config) return;
      config[field] = value;
      provenance[field] = { from, level };
    };
    const signals = {};

    // --- type ---
    const ldTypes = [...new Set(ld.nodes.flatMap(ld.types))];
    const mTypes = microTypes();
    const ogType = meta('og:type');
    signals.ldTypes = ldTypes;
    signals.microTypes = mTypes;
    signals.ldBlocks = ld.blocks;
    signals.ldErrors = ld.errors;
    signals.ogType = ogType;
    const TYPE_MAP = [
      ['article', ['Article', 'NewsArticle', 'BlogPosting', 'TechArticle', 'ReportageNewsArticle', 'AnalysisNewsArticle', 'LiveBlogPosting', 'ScholarlyArticle']],
      ['product', ['Product', 'ProductGroup']],
      ['recipe', ['Recipe']],
      ['howto', ['HowTo']],
      ['faq', ['FAQPage']],
      ['qa', ['QAPage', 'DiscussionForumPosting']],
      ['video', ['VideoObject']],
      ['list', ['ItemList', 'CollectionPage', 'SearchResultsPage']],
    ];
    const allTypes = [...ldTypes, ...mTypes];
    const hit = TYPE_MAP.find(([, ts]) => ts.some(t => allTypes.includes(t)));
    if (hit) set('type', hit[0], (ldTypes.some(t => hit[1].includes(t)) ? 'JSON-LD ' : 'microdata ') + hit[1].find(t => allTypes.includes(t)), 'vừa');
    else if (ogType === 'article') set('type', 'article', 'og:type=article', 'vừa');

    // --- id ---
    const site = ld.ofType('WebSite')[0];
    const org = ld.ofType('Organization', 'NewsMediaOrganization')[0];
    set('id', meta('og:site_name'), 'og:site_name', 'cao');
    set('id', site?.name, 'JSON-LD WebSite.name', 'cao');
    set('id', org?.name, 'JSON-LD Organization.name', 'vừa');

    // --- search.url ---
    const sa = ld.nodes.flatMap(n => asList(n.potentialAction)).find(a => a && asList(a['@type']).includes('SearchAction'));
    signals.searchAction = !!sa;
    if (sa) {
      const target = asList(sa.target).map(t => (typeof t === 'string' ? t : t?.urlTemplate)).find(Boolean);
      const m = String(sa['query-input'] || sa['query'] || '').match(/name=(\S+)/);
      const slot = m ? m[1] : 'search_term_string';
      if (target && target.includes('{' + slot + '}')) {
        config.search = { url: target.replace('{' + slot + '}', '{q}') };
        provenance['search.url'] = { from: 'JSON-LD SearchAction', level: 'cao' };
      }
    }
    const osd = $('link[rel="search"][type="application/opensearchdescription+xml"]');
    signals.openSearch = osd ? osd.href : null;
    if (osd && !config.search) provenance['search.url'] = { from: 'OpenSearch (cần fetch XML ở background): ' + osd.href, level: 'cao' };

    // --- search.input ---
    const INPUTS = [
      ['form[role="search"] input:not([type=hidden])', 'form[role=search]', 'cao'],
      ['[role="search"] input:not([type=hidden])', '[role=search]', 'cao'],
      ['input[type="search"]', 'input[type=search]', 'vừa'],
      ['input[name="q"], input[name="s"], input[name="query"], input[name="keyword"], input[name="search"], input[name="k"], input[name="search_query"]', 'input[name=q|s|…]', 'vừa'],
    ];
    for (const [s, from, level] of INPUTS) {
      const el = $$(s).find(i => i.form || visible(i));
      if (el) {
        config.search = { ...config.search, input: selectorFor(el) };
        provenance['search.input'] = { from, level };
        break;
      }
    }

    // --- scope ---
    const h1s = $$('h1').filter(visible);
    signals.h1 = h1s.length;
    signals.main = $$('main').length;
    signals.roleMain = $$('[role="main"]').length;
    signals.article = $$('article').filter(visible).length;
    const articleLd = ld.ofType(...TYPE_MAP[0][1])[0];
    const candidates = [];
    const ab = $('[itemprop="articleBody"]');
    if (ab) candidates.push([ab, 'itemprop=articleBody', 'cao']);
    if (articleLd?.articleBody) {
      signals.ldArticleBody = true;
      // đối chiếu: khối nhỏ nhất chứa phần lớn chữ articleBody
      const body = String(articleLd.articleBody);
      const blocks = $$('article, main, [role=main], section, div').filter(el => text(el).length > body.length * 0.6 && text(el).length < body.length * 3);
      const best = blocks.map(el => [el, overlap(body, text(el))]).filter(([, o]) => o > 0.8)
        .sort((a, b) => text(a[0]).length - text(b[0]).length)[0];
      if (best) candidates.push([best[0], 'JSON-LD articleBody (khớp DOM ' + Math.round(best[1] * 100) + '%)', 'cao']);
      else signals.ldArticleBodyMismatch = true;
    }
    // skip link: a[href^="#"] trong 5 link đầu, chữ skip / bỏ qua / nội dung
    const skip = $$('a[href^="#"]').slice(0, 30).find(a => /skip|bỏ qua|chuyển đến nội dung|jump to/i.test(text(a) || a.getAttribute('aria-label') || ''));
    signals.skipLink = skip ? skip.getAttribute('href') : null;
    if (skip && skip.getAttribute('href').length > 1) {
      const target = document.getElementById(decodeURIComponent(skip.getAttribute('href').slice(1)));
      signals.skipTarget = !target ? 'thiếu' : text(target).length < 200 ? 'rỗng / quá nhỏ' : 'ok';
      // đích rỗng (mốc kiểu GitHub #start-of-content) không cho biết vùng nào: bỏ, không lấy cha
      if (target && text(target).length >= 200) candidates.push([target, 'skip link ' + skip.getAttribute('href'), 'vừa']);
    }
    const mains = $$('main, [role="main"]').filter(visible);
    if (mains.length === 1) candidates.push([mains[0], mains[0].localName === 'main' ? 'main' : '[role=main]', 'vừa']);
    const arts = $$('article').filter(visible).filter(a => text(a).length > 300);
    if (arts.length === 1) candidates.push([arts[0], 'article duy nhất', 'vừa']);
    // Readability-ish: cha của h1 đi lên tới khi chữ (ngoài link) đủ nhiều
    if (h1s.length >= 1) {
      let el = h1s[0].parentElement;
      while (el && el !== document.body && text(el).length * (1 - linkDensity(el)) < 800) el = el.parentElement;
      if (el && el !== document.body) candidates.push([el, 'khối quanh h1', 'thấp']);
    }
    // chọn: ứng viên đầu tiên đủ chữ và không quá nhiều link
    signals.scopeCandidates = candidates.map(([el, from, level]) => ({
      from, level, sel: selectorFor(el), len: text(el).length, ld: +linkDensity(el).toFixed(2), hasH1: !!(h1s[0] && el.contains(h1s[0])),
    }));
    // chọn: đủ chữ, ít link; trong đó ưu tiên khối NHỎ NHẤT chứa h1 (h1 nằm ngoài cả mọi ứng viên: lấy ứng viên đầu)
    const ok = candidates.filter(([el]) => text(el).length > 200 && linkDensity(el) < 0.5);
    const withH1 = h1s[0] ? ok.filter(([el]) => el.contains(h1s[0])).sort((a, b) => text(a[0]).length - text(b[0]).length) : [];
    const pick = ok.find(([, , level]) => level === 'cao') || withH1[0] || ok[0];
    if (pick) set('scope', selectorFor(pick[0]), pick[1], pick[2]);
    signals.scopeEl = pick?.[0] || null;

    // --- nav ---
    const nav = {};
    const relNext = $('link[rel="next"]') || $('a[rel~="next"]');
    const relPrev = $('link[rel="prev"]') || $('a[rel~="prev"]');
    signals.relNext = !!relNext;
    signals.relPrev = !!relPrev;
    if (relNext) { nav.next = relNext.localName === 'link' ? relNext.getAttribute('href') : selectorFor(relNext); provenance['nav.next'] = { from: relNext.localName + '[rel=next]', level: 'cao' }; }
    if (relPrev) { nav.prev = relPrev.localName === 'link' ? relPrev.getAttribute('href') : selectorFor(relPrev); provenance['nav.prev'] = { from: relPrev.localName + '[rel=prev]', level: 'cao' }; }
    const pag = $('nav[aria-label*="pagination" i], nav[aria-label*="phân trang" i], .pagination, [class*="paginat" i]');
    signals.pagination = !!pag;
    if (site?.url) { nav.home = new URL(site.url, location.href).pathname === '/' ? '/' : site.url; provenance['nav.home'] = { from: 'JSON-LD WebSite.url', level: 'cao' }; }
    else if ($('header a[href="/"], a[rel="home"]')) { nav.home = '/'; provenance['nav.home'] = { from: 'header a[href=/]', level: 'vừa' }; }
    if (Object.keys(nav).length) config.nav = nav;

    // --- breadcrumb ---
    const bl = ld.ofType('BreadcrumbList')[0];
    signals.breadcrumbLd = !!bl;
    const bcNav = $('nav[aria-label*="breadcrumb" i], [itemtype*="BreadcrumbList"], ol.breadcrumb, .breadcrumb, .breadcrumbs');
    signals.breadcrumbDom = !!bcNav;
    if (bl) {
      config.breadcrumb = asList(bl.itemListElement).sort((a, b) => (a.position || 0) - (b.position || 0))
        .map(i => ({ name: i.name || i.item?.name, url: typeof i.item === 'string' ? i.item : i.item?.['@id'] || i.item?.url }))
        .filter(i => i.name);
      provenance.breadcrumb = { from: 'JSON-LD BreadcrumbList', level: 'cao' };
    } else if (bcNav) {
      config.breadcrumb = $$('a', bcNav).map(a => ({ name: text(a), url: a.href }));
      provenance.breadcrumb = { from: 'breadcrumb DOM', level: 'vừa' };
    }

    // --- title ---
    const h1 = text(h1s[0]);
    const headline = articleLd?.headline;
    signals.headlineVsH1 = headline && h1 ? +overlap(headline, h1).toFixed(2) : null;
    if (h1s.length === 1) set('title', h1, 'h1 duy nhất', 'cao');
    set('title', meta('og:title'), 'og:title', 'vừa');
    set('title', headline, 'JSON-LD headline', 'vừa');

    // --- meta: tác giả, ngày ---
    const author = asList(articleLd?.author).map(a => (typeof a === 'string' ? a : a?.name)).filter(Boolean).join(', ')
      || meta('author') || text($('[rel="author"]')) || null;
    const published = articleLd?.datePublished || meta('article:published_time') || attr('time[datetime]', 'datetime');
    const modified = articleLd?.dateModified || meta('article:modified_time');
    if (author || published) {
      config.meta = { author: author || undefined, published: published || undefined, modified: modified || undefined };
      provenance.meta = { from: articleLd ? 'JSON-LD ' + asList(articleLd['@type'])[0] : 'meta / time', level: articleLd ? 'cao' : 'vừa' };
    }

    // --- hide ---
    const hide = [];
    const inMain = el => !!el.closest('main, [role="main"], article');
    ['header', 'footer', 'nav', 'aside'].forEach(tag => { if ($$(tag).some(el => !inMain(el))) hide.push(tag + ':not(main *):not(article *)'); });
    ['banner', 'contentinfo', 'complementary'].forEach(r => { if ($(`[role="${r}"]`)) hide.push(`[role="${r}"]`); });
    signals.nosnippet = $$('[data-nosnippet]').length;
    if (signals.nosnippet) hide.push('[data-nosnippet]');
    signals.dialogs = $$('[role="dialog"], [aria-modal="true"], dialog').length;
    if (signals.dialogs) hide.push('[role="dialog"]:not(main *), [aria-modal="true"]');
    if (hide.length) { config.hide = hide; provenance.hide = { from: 'landmark ngoài main' + (signals.nosnippet ? ' + data-nosnippet' : ''), level: 'vừa' }; }

    // --- feed / source / lang / canonical ---
    const feed = $('link[rel="alternate"][type*="rss"], link[rel="alternate"][type*="atom"]');
    signals.feed = !!feed;
    if (feed) set('feed', feed.href, 'link[rel=alternate] ' + feed.type, 'cao');
    const amp = $('link[rel="amphtml"]');
    signals.amp = !!amp;
    if (amp) set('source', amp.href, 'link[rel=amphtml]', 'vừa');
    signals.lang = document.documentElement.lang || null;
    signals.hreflang = $$('link[rel="alternate"][hreflang]').length;
    signals.canonical = !!$('link[rel="canonical"]');
    signals.tablists = $$('[role="tablist"]').length;
    signals.forms = $$('form').length;
    signals.ogSiteName = !!meta('og:site_name');

    // --- app? ---
    const bodyLen = text(document.body).length;
    const controls = $$('button, input, select, textarea, [role="button"]').filter(visible).length;
    signals.bodyLen = bodyLen;
    signals.controls = controls;
    if (!pick && !arts.length && !mains.length && controls > 30 && bodyLen / controls < 40) set('type', 'app', 'ít chữ, nhiều control, không main/article', 'thấp');

    return { config, provenance, signals, ms: +(performance.now() - t0).toFixed(1) };
  };

  globalThis.Detect = Object.freeze({ run });
})();
