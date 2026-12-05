/* Extras — các phép đo thêm cho research-target-sites.md (chỉ probe.js dùng, không phải phần của Detect):
 *
 *   Extras.run(document) -> { platform, list, comments, paywall, block, h1, ogTitle }
 *
 *   platform  dấu vết nền tảng: generator, Substack, WordPress, Ghost, Forem, Next / Nuxt…
 *   list      nhóm anh em lặp lại có link tiêu đề (ứng viên list.item), ItemList JSON-LD, phân trang / tải thêm
 *   comments  số khối bình luận, độ sâu lồng nhau, nút tải thêm
 *   paywall   isAccessibleForFree, hasPart.cssSelector, khối paywall trong DOM
 *   block     trang chặn bot (Cloudflare, captcha, access denied)
 */
(() => {
  'use strict';
  const $ = (s, r = document) => { try { return r.querySelector(s); } catch { return null; } };
  const $$ = (s, r = document) => { try { return [...r.querySelectorAll(s)]; } catch { return []; } };
  const text = el => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const asList = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const visible = el => !!el && (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0);

  const ldNodes = () => {
    const out = [];
    const walk = n => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (!n || typeof n !== 'object') return;
      if (n['@graph']) walk(n['@graph']);
      if (n['@type']) out.push(n);
    };
    $$('script[type="application/ld+json"]').forEach(s => { try { walk(JSON.parse(s.textContent)); } catch {} });
    return out;
  };

  // ---------- nền tảng ----------
  const platform = () => {
    // bỏ chính các script probe đã chèn (detect.js / extras.js chứa các chuỗi dưới đây)
    let h = document.documentElement.outerHTML;
    $$('script:not([src])').filter(s => /globalThis\.(Detect|Extras)/.test(s.textContent)).forEach(s => { h = h.replace(s.textContent, ''); });
    const gen = $('meta[name="generator"]')?.content || null;
    const marks = [];
    const has = (name, cond) => { if (cond) marks.push(name); };
    has('substack', /substackcdn\.com/.test(h));
    has('beehiiv', /media\.beehiiv\.com|beehiiv\.com\/tou/.test(h));
    has('wordpress', /\/wp-content\/|\/wp-includes\/|api\.w\.org/.test(h) || /wordpress/i.test(gen || ''));
    has('ghost', /ghost/i.test(gen || ''));
    has('forem', /forem/i.test(h) && /crayons/i.test(h));
    has('next', !!$('#__next') || !!$('script#__NEXT_DATA__') || /\/_next\/static\//.test(h));
    has('nuxt', !!$('#__nuxt') || /window\.__NUXT__|\/_nuxt\//.test(h));
    has('gatsby', !!$('#___gatsby'));
    has('drupal', /drupal/i.test(gen || '') || /data-drupal|drupalSettings/.test(h));
    has('hugo', /hugo/i.test(gen || ''));
    has('rails', !!$('meta[name="csrf-param"][content="authenticity_token"]'));
    has('django', /csrfmiddlewaretoken/.test(h));
    has('aem', /\/etc\.clientlibs\//.test(h));
    has('medium', /cdn-client\.medium\.com|miro\.medium\.com/.test(h));
    return { generator: gen, marks };
  };

  // ---------- trang list ----------
  const HASHY = /\d{3,}|^css-|^sc-|^jsx-|__[a-z0-9]{5}$|-[a-z0-9]{6,}$/i;
  const sig = el => el.localName + [...el.classList].filter(c => !HASHY.test(c)).sort().slice(0, 3).map(c => '.' + c).join('');
  // link tiêu đề của item: link có chữ dài nhất (≥ 15 ký tự)
  const titleLink = el => {
    let best = null;
    for (const a of $$('a[href]', el)) {
      const t = text(a).length;
      if (t >= 15 && (!best || t > text(best).length)) best = a;
    }
    return best;
  };
  // Nhóm anh em cùng chữ ký, mỗi phần tử chứa đúng một link tiêu đề riêng; ≥ 4 phần tử
  const listGroups = () => {
    const parents = new Map();
    for (const a of $$('a[href]').slice(0, 3000)) {
      if (text(a).length < 15) continue;
      let el = a;
      for (let i = 0; i < 6 && el.parentElement && el.parentElement !== document.body; i++) {
        const p = el.parentElement;
        if (!parents.has(p)) parents.set(p, new Map());
        const m = parents.get(p);
        const s = sig(el);
        if (!m.has(s)) m.set(s, new Set());
        m.get(s).add(el);
        el = p;
      }
    }
    const groups = [];
    for (const [p, m] of parents) {
      for (const [s, set] of m) {
        const items = [...set].filter(it => titleLink(it));
        if (items.length < 4) continue;
        if (new Set(items.map(titleLink)).size < items.length) continue;
        const avg = items.reduce((n, it) => n + text(it).length, 0) / items.length;
        const inNav = !!p.closest('nav, header, footer, [role=navigation]');
        groups.push({ parent: p, sig: s, count: items.length, avg: Math.round(avg), inNav, items, score: inNav ? 0 : items.length * Math.min(avg, 400) });
      }
    }
    groups.sort((a, b) => b.score - a.score);
    const kept = [];
    for (const g of groups) {
      if (kept.some(k => k.parent.contains(g.parent) || g.parent.contains(k.parent))) continue;
      kept.push(g);
      if (kept.length >= 3) break;
    }
    return kept;
  };

  const list = () => {
    const ld = ldNodes();
    const groups = listGroups();
    const describe = g => {
      if (!g) return null;
      const it = g.items[0];
      return {
        sig: g.sig, count: g.count, avgLen: g.avg, parent: sig(g.parent),
        article: it.localName === 'article' || !!$('article', it),
        heading: !!$('h1,h2,h3,h4', it) || /^h[1-4]$/.test(it.localName),
        time: !!$('time', it),
        sample: g.items.slice(0, 3).map(i => text(titleLink(i)).slice(0, 70)),
      };
    };
    const moreRe = /^(load|show|see|view) more|^more( (stories|posts|articles|news))?$|^older (posts|entries)|^next( page)?\b|^more articles/i;
    const more = $$('button, a').filter(b => visible(b) && text(b).length < 40 && moreRe.test(text(b)))
      .map(b => ({ tag: b.localName, text: text(b), href: b.getAttribute('href') })).slice(0, 3);
    return {
      ldItemList: ld.filter(n => asList(n['@type']).includes('ItemList')).map(n => asList(n.itemListElement).length),
      articles: $$('article').length,
      top: describe(groups[0]),
      others: groups.slice(1).map(describe),
      relNext: $('link[rel="next"]')?.getAttribute('href') || $('a[rel~="next"]')?.getAttribute('href') || null,
      pagination: !!$('nav[aria-label*="pagination" i], .pagination, [class*="paginat" i]'),
      pageLinks: $$('a[href]').filter(a => /[?&](page|p|offset|after|before)=\w+|\/page\/\d+/i.test(a.getAttribute('href'))).length,
      more,
    };
  };

  // ---------- bình luận ----------
  const comments = () => {
    const ld = ldNodes();
    const ldc = ld.find(n => n.commentCount != null || n.comment);
    const C = '[id^="comment" i], [class~="comment"], [class*="comment-" i]:not([class*="count" i]):not([class*="button" i]):not([class*="form" i]), [data-comment-id], tr.comtr, li.comments_subtree';
    const els = $$(C).filter(e => text(e).length > 20 && visible(e));
    const set = new Set(els);
    let maxDepth = 0;
    for (const e of els.slice(0, 800)) {
      let d = 0;
      for (let p = e.parentElement; p; p = p.parentElement) if (set.has(p)) d++;
      maxDepth = Math.max(maxDepth, d);
    }
    const ind = $$('td.ind[indent]').map(td => +td.getAttribute('indent'));
    const moreRe = /(load|show|view|see) (more|all|\d+)|more comments|more repl|comments? \(\d+\)|^\d+ comments?$|^comments?$|discussion/i;
    return {
      count: els.length,
      maxDepth,
      hnIndentMax: ind.length ? Math.max(...ind) : null,
      ldCommentCount: ldc?.commentCount ?? null,
      ldComment: ldc?.comment ? asList(ldc.comment).length : null,
      loadMore: $$('button, a').filter(b => visible(b) && text(b).length < 50 && moreRe.test(text(b))).map(text).slice(0, 5),
    };
  };

  // ---------- paywall / chặn bot ----------
  const paywall = () => {
    const ld = ldNodes();
    return {
      isAccessibleForFree: ld.map(n => n.isAccessibleForFree).filter(v => v != null),
      hasPart: ld.flatMap(n => asList(n.hasPart)).filter(p => p && p.cssSelector).map(p => p.cssSelector),
      dom: $$('[class*="paywall" i], [id*="paywall" i], [class*="regwall" i], [class*="subscribe-wall" i], [class*="meter" i][class*="wall" i]')
        .filter(visible).slice(0, 3).map(e => e.localName + '.' + [...e.classList].slice(0, 2).join('.')),
    };
  };
  const block = () => {
    const t = document.title + ' ' + text(document.body).slice(0, 800);
    const m = t.match(/just a moment|attention required|access denied|verify you are human|are you a robot|captcha|request blocked|unusual traffic|enable javascript and cookies|403 forbidden|pardon our interruption|performing security verification/i);
    return m ? m[0] : null;
  };

  const run = () => ({
    platform: platform(), list: list(), comments: comments(), paywall: paywall(), block: block(),
    h1: text($$('h1').filter(visible)[0]).slice(0, 120), ogTitle: $('meta[property="og:title"]')?.content || null,
    bodyLen: text(document.body).length,
  });
  globalThis.Extras = Object.freeze({ run, count: () => (listGroups()[0]?.count || 0) });
})();
