/* Sites — config theo trang (C trong mô hình A + C + T, xem docs/textify/site-config.md).
 * Config là DỮ LIỆU (JSON được), không có hàm. Mọi trường tuỳ chọn; {} = đoán hoàn toàn như trước.
 *
 *   id        tên ngắn trên thanh đầu ("$ read <id>")
 *   match     ['host', ...] (khớp cả subdomain) hoặc { host, path: 'regex' }   — chỉ dùng cho BUILTIN
 *   tray      'default' | 'youtube'
 *   ready     selector: có là trang đã sẵn sàng (thay ngưỡng 200 ký tự)
 *   scope     selector vùng "bài viết" cho phím f (thay đoán article / main)
 *   hide      [selector]: bỏ khi trích
 *   expand    [selector]: phím e bấm thêm
 *   nav       { home, next, prev }: URL ('/', 'http…') hoặc selector phần tử để click
 *   search    { input, submit, url: '…{q}…' }
 *   actions   [{ key, label, click: selector }]
 *   pages     [{ path: 'regex', ...ghi đè }]: khớp location.pathname, gộp vào config cha
 *
 * Ghép: BUILTIN khớp host  <-  của người dùng (chrome.storage.local "sites"[key])  <-  pages[] khớp path.
 * Gộp theo trường; nav / search gộp thêm một tầng; null = tắt trường đó.
 *
 *   Sites.resolve(url, userSites)  -> config đã gộp + { key, userKey, builtin, user }
 *   Sites.keyOf(hostname)          -> khoá lưu config người dùng (bỏ "www.")
 *   Sites.check(config)            -> [lỗi] (trường lạ, sai kiểu, selector / regex hỏng)
 *   Sites.probe(config, root)      -> [{ field, selector, count }] số phần tử khớp trên trang
 */
(() => {
  'use strict';

  if (globalThis.Sites) return;

  const BUILTIN = [
    {
      id: 'ytb',
      match: ['youtube.com'],
      tray: 'youtube',
    },
    {
      id: 'hn',
      match: ['news.ycombinator.com'],
      nav: { home: '/', next: 'a.morelink' },
      search: { url: 'https://hn.algolia.com/?q={q}' },
      pages: [{ path: '^/item', scope: '.comment-tree' }],
    },
    {
      id: 'wiki',
      match: ['wikipedia.org'],
      scope: '#mw-content-text',
      hide: ['.mw-editsection'],
      nav: { home: '/' },
      search: { url: '/w/index.php?search={q}' },
    },
  ];

  const DEEP = ['nav', 'search'];

  const FIELDS = {
    id: 'string',
    match: 'any',
    tray: 'string',
    ready: 'selector',
    scope: 'selector',
    hide: 'selectors',
    expand: 'selectors',
    nav: 'object',
    search: 'object',
    actions: 'array',
    pages: 'array',
  };

  const TRAYS = ['default', 'youtube'];

  const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

  const toList = value => (value == null ? [] : Array.isArray(value) ? value : [value]).filter(Boolean);

  const keyOf = hostname => String(hostname || '').toLowerCase().replace(/^www\./, '');

  const hostMatches = (hostname, host) => {
    host = keyOf(host);
    hostname = keyOf(hostname);
    return hostname === host || hostname.endsWith('.' + host);
  };

  const safeRegex = source => {
    try {
      return new RegExp(source);
    } catch {
      return null;
    }
  };

  const matches = (site, url) =>
    toList(site.match).some(rule => {
      if (typeof rule === 'string') return hostMatches(url.hostname, rule);
      if (!isObject(rule) || !hostMatches(url.hostname, rule.host)) return false;
      return !rule.path || !!safeRegex(rule.path)?.test(url.pathname);
    });

  // Gộp b vào a theo trường; nav / search gộp thêm một tầng; null xoá
  const merge = (a, b) => {
    const out = { ...a };
    if (!isObject(b)) return out;
    Object.entries(b).forEach(([key, value]) => {
      if (value === null) delete out[key];
      else if (DEEP.includes(key) && isObject(value) && isObject(out[key])) {
        const inner = { ...out[key], ...value };
        Object.keys(inner).forEach(k => inner[k] === null && delete inner[k]);
        out[key] = inner;
      } else out[key] = value;
    });
    return out;
  };

  // Config người dùng: thử host đầy đủ rồi bỏ dần subdomain (a.b.com -> b.com)
  const userFor = (hostname, userSites) => {
    if (!isObject(userSites)) return null;
    const parts = keyOf(hostname).split('.');
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts.slice(i).join('.');
      if (isObject(userSites[key])) return { key, config: userSites[key] };
    }
    return null;
  };

  const resolve = (href = location.href, userSites = {}) => {
    const url = new URL(href);
    const builtin = BUILTIN.find(site => matches(site, url)) || null;
    const found = userFor(url.hostname, userSites);
    const user = found?.config || null;

    let config = merge(merge({}, builtin), user);

    const page = toList(config.pages).find(entry =>
      isObject(entry) && typeof entry.path === 'string' && !!safeRegex(entry.path)?.test(url.pathname));
    if (page) {
      const { path: _path, ...patch } = page;
      config = merge(config, patch);
    }

    delete config.match;
    delete config.pages;
    config.hide = toList(config.hide);
    config.expand = toList(config.expand);
    config.actions = toList(config.actions).filter(a => isObject(a) && a.click);
    if (!TRAYS.includes(config.tray)) config.tray = 'default';

    return Object.freeze({ ...config, key: keyOf(url.hostname), userKey: found?.key || null, builtin, user });
  };

  /* ---------- Kiểm tra ---------- */

  const scratch = () => document.createDocumentFragment();

  const badSelector = selector => {
    if (typeof selector !== 'string' || !selector.trim()) return true;
    try {
      scratch().querySelector(selector);
      return false;
    } catch {
      return true;
    }
  };

  const check = config => {
    const errors = [];
    if (!isObject(config)) return ['config phải là object {…}'];

    const selector = (where, value) => {
      if (value != null && badSelector(value)) errors.push(where + ': selector hỏng ' + JSON.stringify(value));
    };

    // nav.home / search.url là URL; nav.next... có thể là URL hoặc selector
    const target = (where, value) => {
      if (value == null) return;
      if (typeof value !== 'string') errors.push(where + ': phải là chuỗi');
      else if (!isUrl(value)) selector(where, value);
    };

    const checkOne = (entry, prefix) => {
      Object.entries(entry).forEach(([key, value]) => {
        const where = prefix + key;
        const kind = FIELDS[key];
        if (key === 'path' && prefix) {
          if (typeof value !== 'string' || !safeRegex(value)) errors.push(where + ': regex hỏng');
          return;
        }
        if (!kind) return errors.push(where + ': trường lạ');
        if (value === null) return;
        if (kind === 'string' && typeof value !== 'string') errors.push(where + ': phải là chuỗi');
        if (kind === 'selector') selector(where, value);
        if (kind === 'selectors') toList(value).forEach((s, i) => selector(where + '[' + i + ']', s));
        if (kind === 'object' && !isObject(value)) errors.push(where + ': phải là object');
        if (kind === 'array' && !Array.isArray(value)) errors.push(where + ': phải là mảng');
      });

      if (entry.tray != null && !TRAYS.includes(entry.tray)) errors.push(prefix + 'tray: chỉ nhận ' + TRAYS.join(' | '));

      if (isObject(entry.nav)) {
        Object.entries(entry.nav).forEach(([key, value]) => {
          if (!['home', 'next', 'prev'].includes(key)) errors.push(prefix + 'nav.' + key + ': trường lạ');
          else target(prefix + 'nav.' + key, value);
        });
      }

      if (isObject(entry.search)) {
        Object.entries(entry.search).forEach(([key, value]) => {
          if (!['input', 'submit', 'url'].includes(key)) errors.push(prefix + 'search.' + key + ': trường lạ');
          else if (key === 'url') {
            if (value != null && (typeof value !== 'string' || !value.includes('{q}'))) {
              errors.push(prefix + 'search.url: phải là chuỗi có {q}');
            }
          } else selector(prefix + 'search.' + key, value);
        });
      }

      if (Array.isArray(entry.actions)) {
        entry.actions.forEach((action, i) => {
          const where = prefix + 'actions[' + i + ']';
          if (!isObject(action)) return errors.push(where + ': phải là object');
          selector(where + '.click', action.click ?? '');
          if (action.key != null && (typeof action.key !== 'string' || action.key.length !== 1)) {
            errors.push(where + '.key: một ký tự');
          }
        });
      }
    };

    checkOne(config, '');

    if (Array.isArray(config.pages)) {
      config.pages.forEach((entry, i) => {
        if (!isObject(entry)) return errors.push('pages[' + i + ']: phải là object');
        if (entry.pages) errors.push('pages[' + i + '].pages: không lồng được');
        checkOne(entry, 'pages[' + i + '].');
      });
    }

    return errors;
  };

  /* ---------- Số phần tử khớp trên trang (bảng config, cảnh báo selector gãy) ---------- */

  const isUrl = value => /^(\/|\.|https?:)/.test(value);

  const count = (selector, root = document) => {
    try {
      return root.querySelectorAll(selector).length;
    } catch {
      return -1;
    }
  };

  const probe = (config, root = document) => {
    const rows = [];
    const add = (field, selector) => {
      if (typeof selector === 'string' && selector && !isUrl(selector)) {
        rows.push({ field, selector, count: count(selector, root) });
      }
    };
    add('ready', config.ready);
    add('scope', config.scope);
    toList(config.hide).forEach((s, i) => add('hide[' + i + ']', s));
    toList(config.expand).forEach((s, i) => add('expand[' + i + ']', s));
    if (isObject(config.nav)) ['home', 'next', 'prev'].forEach(k => add('nav.' + k, config.nav[k]));
    if (isObject(config.search)) ['input', 'submit'].forEach(k => add('search.' + k, config.search[k]));
    toList(config.actions).forEach((a, i) => add('actions[' + i + ']', a?.click));
    return rows;
  };

  // Tìm phần tử đầu tiên khớp mà đang hiện (selector hỏng -> null)
  const find = (selector, root = document) => {
    if (typeof selector !== 'string' || !selector) return null;
    try {
      const all = [...root.querySelectorAll(selector)];
      return all.find(el => el.getClientRects().length > 0) || all[0] || null;
    } catch {
      return null;
    }
  };

  globalThis.Sites = Object.freeze({ BUILTIN, resolve, keyOf, merge, check, probe, find, isUrl });
})();
