/* Tray — khung điều khiển quanh nội dung (T trong mô hình A + C + T, xem docs/textify/site-config.md).
 * Vẽ từ config trang (Sites): thanh đầu, thanh search ở đáy, nút điều hướng, nút thêm, phím tắt,
 * bảng giao diện [t] (Look) và bảng config [s]. Cần src/look.js và src/sites.js nạp trước.
 *
 *   const tray = Tray.mount({
 *     parent,                    // gắn thanh đầu vào đây (thanh đáy: nơi gọi tự đặt tray.foot)
 *     site,                      // config đã gộp (Sites.resolve)
 *     prompt: '$ read',
 *     title: location.hostname,
 *     buttons: [{ key, label, title, run }],   // nút riêng của renderer, đứng trước nút điều hướng
 *     look: { get, onChange },                 // bảng [t]
 *     onSite(config | null),                   // bảng [s] lưu / xoá config người dùng
 *     onExit(),                                // [esc] thoát
 *   });
 *   -> { head, foot (null nếu không có search), meta, buttons: { key: element },
 *        keys: { key: fn },   // t s / n p + phím của actions
 *        setLabel(key, label),  // đổi nhãn nút (đừng gán textContent: mất phần thu gọn)
 *        closePanels() -> đã đóng bảng nào không, refreshLook(), notice(text) }
 *   Tray.css(scope)  — CSS (scope: tiền tố selector, '' trong shadow root)
 * Thanh đầu luôn một dòng: hẹp dần thì thu nhãn nút, ẩn meta, gấp nút vào menu […]
 * (xem fit bên dưới). Lớp phủ YouTube dùng lại: Tray.fitCss(scope), Tray.fit(head), Tray.setLabel.
 */
(() => {
  'use strict';

  if (globalThis.Tray) return;

  const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  const SEARCH_FALLBACK_MS = 2500;   // điền ô search của trang mà không chuyển trang thì dùng search.url
  const NOTICE_MS = 3000;

  const css = (scope = '') => {
    const S = scope ? scope + ' ' : '';
    return [
      S + '.tx-head { position: sticky; top: 0; z-index: 2; display: flex;',
      '  align-items: center; gap: 6px 12px; padding: 8px 16px; background: var(--bg);',
      '  border-bottom: 1px solid var(--border); color: var(--muted); font: 12px/1.4 ' + MONO + '; }',
      S + '.tx-prompt { color: var(--accent); font-weight: bold; }',
      S + '.tx-grow { flex: 1 1 0; }',
      S + '.tx-notice { color: var(--warn); }',
      S + '.tx-head > button, ' + S + '.tx-foot > button { all: unset; cursor: pointer; color: var(--fg);',
      '  padding: 2px 8px; border: 1px solid var(--border); border-radius: 4px; }',
      S + '.tx-head > button:hover, ' + S + '.tx-foot > button:hover { border-color: var(--muted); }',
      S + '.tx-head > button[hidden] { display: none; }',
      S + '.tx-head > button.is-active { border-color: var(--accent); color: var(--accent); }',
      S + '.tx-foot { position: sticky; bottom: 0; z-index: 2; display: flex; gap: 8px; align-items: center;',
      '  padding: 8px 16px; background: var(--bg); border-top: 1px solid var(--border);',
      '  font: 12px/1.4 ' + MONO + '; }',
      S + '.tx-search { flex: 1; min-width: 0; font: 13px/1.4 ' + MONO + '; color: var(--fg);',
      '  background: var(--surface); border: 1px solid var(--border); border-radius: 4px; padding: 5px 8px; }',
      S + '.tx-search:focus { outline: 1px solid var(--link); outline-offset: 1px; }',
      // bảng config: khung chung với bảng giao diện (.sc-settings của Look)
      S + '.tx-config { width: 560px; }',
      S + '.tx-config textarea { display: block; width: 100%; min-height: 12em; resize: vertical;',
      '  font: 12px/1.45 ' + MONO + '; color: var(--fg); background: var(--surface);',
      '  border: 1px solid var(--border); border-radius: 4px; padding: 6px 8px; tab-size: 2; }',
      S + '.tx-config pre { margin: 0; max-height: 14em; overflow: auto; white-space: pre-wrap;',
      '  font: 12px/1.45 ' + MONO + '; background: var(--surface); border-radius: 4px; padding: 6px 8px; }',
      S + '.tx-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }',
      S + '.tx-status { margin-top: 8px; white-space: pre-wrap; font-size: 12px; color: var(--muted); }',
      S + '.tx-status.is-error { color: var(--warn); }',
      S + '.tx-probe { width: 100%; border-collapse: collapse; font-size: 12px; }',
      S + '.tx-probe td { padding: 2px 6px 2px 0; vertical-align: top; overflow-wrap: anywhere; }',
      S + '.tx-probe td:last-child { text-align: right; white-space: nowrap; }',
      S + '.tx-probe .is-zero { color: var(--warn); }',
    ].join('\n') + '\n' + fitCss(scope);
  };

  /* ---------- Thanh đầu luôn một dòng (fit) ----------
   * Dùng chung cho .tx-head (read mode) và .sc-head (YouTube): thêm class tx-fit vào thanh.
   * Thanh hẹp dần thì thu gọn theo bậc, đo bằng chính độ rộng của thanh (ResizeObserver):
   *   is-compact  nút chỉ còn phím: [t] giao diện -> [t] (nhãn vẫn ở title / aria-label)
   *   is-narrow   ẩn .tx-meta (số dòng / link…)
   *   gấp nút     nút có data-fold (số nhỏ gấp trước) chuyển vào menu […]; [esc] không gấp
   *   is-tight    tiêu đề cắt tới 0 (trước đó giữ tối thiểu 10ch)
   * Tiêu đề / thông báo luôn co được (cắt "…"), nút không co. */
  const fitCss = (scope = '') => {
    const S = scope ? scope + ' ' : '';
    const H = S + '.tx-fit';
    return [
      H + ' { flex-wrap: nowrap; white-space: nowrap; }',
      H + ' > * { flex-shrink: 0; }',
      H + ' > .tx-title, ' + H + ' > .tx-notice { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }',
      H + ' > .tx-title { min-width: 10ch; }',
      H + '.is-compact { column-gap: 8px; }',
      H + '.is-compact .tx-label { display: none; }',
      H + '.is-narrow > .tx-meta { display: none; }',
      H + '.is-tight > .tx-title { min-width: 0; }',
      H + ' > .is-folded { display: none !important; }',
      S + '.tx-menu { position: absolute; top: 100%; right: 16px; z-index: 3; margin-top: 6px;',
      '  display: flex; flex-direction: column; gap: 2px; min-width: 160px; max-width: calc(100% - 32px);',
      '  max-height: calc(100vh - 120px); overflow: auto; padding: 6px; box-sizing: border-box;',
      '  background: var(--bg); border: 1px solid var(--border); border-radius: 6px;',
      '  box-shadow: 0 8px 24px rgba(0,0,0,.4); font: 12px/1.4 ' + MONO + '; }',
      S + '.tx-menu[hidden] { display: none !important; }',
      S + '.tx-menu button { all: unset; box-sizing: border-box; cursor: pointer; padding: 4px 8px;',
      '  border-radius: 4px; color: var(--fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      S + '.tx-menu button:hover, ' + S + '.tx-menu button:focus-visible { background: var(--surface); }',
      S + '.tx-menu button.is-active { color: var(--accent); }',
    ].join('\n');
  };

  // Nhãn nút: <span.tx-key>[t]</span><span.tx-label> giao diện</span>; thu gọn thì ẩn .tx-label
  // key: phần luôn hiện ('[t]', '←'); không có key thì cả nhãn luôn hiện. Gọi lại để đổi nhãn.
  // title = nhãn đầy đủ + mô tả (mô tả lấy từ title lúc gọi lần đầu)
  const setLabel = (button, key, label = '') => {
    if (!key) [key, label] = [label, ''];
    const full = label ? key + ' ' + label : key;
    if (!('tip' in button.dataset)) button.dataset.tip = button.title || '';
    const tip = button.dataset.tip;
    button.replaceChildren();
    el('span', button, { cls: 'tx-key', text: key });
    if (label) el('span', button, { cls: 'tx-label', text: ' ' + label });
    button.setAttribute('aria-label', full);
    button.title = tip && tip !== full ? full + ' — ' + tip : full;
  };

  // fit(head, { before }): gắn ResizeObserver + menu […] (đặt trước nút `before`, thường là [esc]).
  // -> { more, menu: { panel, show, isOpen }, update(), destroy() }
  const fit = (head, { before = null } = {}) => {
    head.classList.add('tx-fit');

    const more = btn(null, '[…]', { title: 'Các nút khác', attrs: { 'aria-label': 'Các nút khác', 'aria-haspopup': 'menu' } });
    head.insertBefore(more, before);
    const panel = el('div', head, { cls: 'tx-menu', attrs: { role: 'menu' } });
    panel.hidden = true;

    const folded = () => [...head.querySelectorAll(':scope > button.is-folded')].filter(button => !button.hidden);

    const renderMenu = () => {
      panel.replaceChildren();
      folded().forEach(button => {
        const item = btn(panel, button.getAttribute('aria-label') || button.textContent, { title: button.title, attrs: { role: 'menuitem' } });
        item.classList.toggle('is-active', button.classList.contains('is-active'));
        item.onclick = () => {
          show(false);
          button.click();
        };
      });
    };

    const show = (visible = panel.hidden) => {
      panel.hidden = !visible;
      if (visible) renderMenu();
      more.setAttribute('aria-expanded', String(visible));
      more.classList.toggle('is-active', visible);
      return visible;
    };

    // Không tràn: nội dung không rộng hơn thanh (panel / menu là absolute, không tính)
    const fits = () => head.scrollWidth <= head.clientWidth;

    // Luôn đo lại từ bậc rộng nhất: kết quả chỉ phụ thuộc độ rộng hiện tại, không dao động
    const update = () => {
      head.classList.remove('is-compact', 'is-narrow', 'is-tight');
      head.querySelectorAll(':scope > .is-folded').forEach(button => button.classList.remove('is-folded'));
      more.classList.add('is-folded');

      if (!fits()) head.classList.add('is-compact');
      if (!fits()) head.classList.add('is-narrow');
      if (!fits()) {
        more.classList.remove('is-folded');
        const candidates = [...head.querySelectorAll(':scope > button[data-fold]')]
          .filter(button => !button.hidden)
          .sort((a, b) => a.dataset.fold - b.dataset.fold);
        for (const button of candidates) {
          if (fits()) break;
          button.classList.add('is-folded');
        }
        if (!folded().length) more.classList.add('is-folded');
      }
      if (!fits()) head.classList.add('is-tight');

      if (!panel.hidden) {
        if (folded().length) renderMenu();
        else show(false);
      }
    };

    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };

    const resize = new ResizeObserver(schedule);
    resize.observe(head);

    // Nội dung thanh đổi (meta, thông báo, nút hiện / ẩn / đổi nhãn) -> đo lại; bỏ qua thay đổi trong bảng / menu
    const mutation = new MutationObserver(records => {
      if (records.some(record => {
        const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        return !node?.closest('.sc-settings, .tx-menu');
      })) schedule();
    });
    mutation.observe(head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });

    document.fonts?.ready.then(schedule);
    update();

    return {
      more,
      menu: { panel, show, isOpen: () => !panel.hidden },
      update,
      destroy: () => {
        resize.disconnect();
        mutation.disconnect();
        cancelAnimationFrame(frame);
      },
    };
  };

  const el = (tag, parent, { cls, text, title, attrs } = {}) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (text) element.textContent = text;
    if (title) element.title = title;
    Object.entries(attrs || {}).forEach(([key, value]) => element.setAttribute(key, value));
    if (parent) parent.appendChild(element);
    return element;
  };

  const btn = (parent, text, options = {}) => {
    const element = el('button', parent, { text, ...options });
    element.type = 'button';
    return element;
  };

  // Điền ô của trang gốc (React... đọc qua setter gốc + sự kiện input)
  const fill = (element, value) => {
    const view = element.ownerDocument?.defaultView || window;
    const proto = element.tagName === 'TEXTAREA' ? view.HTMLTextAreaElement.prototype : view.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(element, value);
    else element.value = value;
    element.dispatchEvent(new view.Event('input', { bubbles: true }));
    element.dispatchEvent(new view.Event('change', { bubbles: true }));
  };

  const copyText = async text => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = el('textarea', document.documentElement, { attrs: { style: 'position:fixed;left:-9999px' } });
      area.value = text;
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    }
  };

  const json = value => JSON.stringify(value, null, 2);

  /* ---------- Bảng config [s] ---------- */

  const configPanel = ({ parent, site, onSite }) => {
    const root = el('div', parent, { cls: 'sc-settings tx-config' });
    root.hidden = true;

    const builtinName = site.builtin ? (site.builtin.id || 'built-in') : 'không có';
    el('div', root, { cls: 'sc-set-head', text: 'Config của bạn · ' + (site.userKey || site.key) });
    const area = el('textarea', root, { attrs: { spellcheck: 'false', autocomplete: 'off' } });
    area.value = site.user ? json(site.user) : '{\n  \n}';

    const row = el('div', root, { cls: 'tx-row' });
    const saveBtn = btn(row, 'Lưu', { title: 'Lưu vào trình duyệt, mở lại trang với config mới' });
    const resetBtn = btn(row, 'Xoá ghi đè', { title: 'Bỏ config của bạn, về built-in' });
    const seedBtn = btn(row, 'Chép built-in vào ô');
    const copyBtn = btn(row, 'Copy cho sites.js', { title: 'Config đã gộp, dán vào src/sites.js' });
    seedBtn.hidden = !site.builtin;
    resetBtn.hidden = !site.user;

    const status = el('div', root, { cls: 'tx-status' });

    el('div', root, { cls: 'sc-set-head', text: 'Selector khớp trên trang' });
    const probeTable = el('table', root, { cls: 'tx-probe' });

    el('div', root, { cls: 'sc-set-head', text: 'Built-in (src/sites.js) · ' + builtinName });
    el('pre', root, { text: site.builtin ? json(site.builtin) : '—' });

    const parse = () => {
      const text = area.value.trim();
      if (!text) return { config: {} };
      try {
        return { config: JSON.parse(text) };
      } catch (error) {
        return { error: 'JSON lỗi: ' + error.message };
      }
    };

    const setStatus = (text, isError = false) => {
      status.textContent = text;
      status.classList.toggle('is-error', isError);
    };

    const renderProbe = config => {
      probeTable.replaceChildren();
      const rows = Sites.probe(config);
      if (!rows.length) {
        el('td', el('tr', probeTable), { text: '(config không có selector nào)' });
        return;
      }
      rows.forEach(({ field, selector, count }) => {
        const tr = el('tr', probeTable);
        el('td', tr, { text: field });
        el('td', tr, { text: selector });
        el('td', tr, { cls: count > 0 ? '' : 'is-zero', text: count < 0 ? 'hỏng' : count + ' khớp' });
      });
    };

    // Kiểm tra bản đang gõ: lỗi + số khớp của config sẽ có nếu lưu
    const validate = () => {
      const { config, error } = parse();
      if (error) {
        setStatus(error, true);
        return null;
      }
      const errors = Sites.check(config);
      setStatus(errors.length ? errors.join('\n') : 'hợp lệ', errors.length > 0);
      if (!errors.length) {
        const key = site.userKey || site.key;
        renderProbe(Sites.resolve(location.href, { [key]: config }));
      }
      return errors.length ? null : config;
    };

    let timer = 0;
    area.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(validate, 300);
    });

    saveBtn.onclick = () => {
      const config = validate();
      if (!config) return;
      setStatus('đang lưu…');
      onSite?.(Object.keys(config).length ? config : null);
    };

    resetBtn.onclick = () => {
      setStatus('đang xoá…');
      onSite?.(null);
    };

    seedBtn.onclick = () => {
      const { match: _match, ...rest } = site.builtin || {};
      area.value = json(rest);
      validate();
    };

    copyBtn.onclick = async () => {
      const { config = {} } = parse();
      const merged = Sites.merge(Sites.merge({}, site.builtin), config);
      merged.match = merged.match || [site.key];
      const ok = await copyText(json(merged));
      setStatus(ok ? 'đã copy config đã gộp' : 'copy lỗi', !ok);
    };

    const show = (visible = root.hidden) => {
      root.hidden = !visible;
      if (visible) {
        validate();
        area.focus();
      }
      return visible;
    };

    return { panel: root, show, isOpen: () => !root.hidden };
  };

  /* ---------- Tray ---------- */

  // Thứ tự gấp vào menu […] khi thanh quá hẹp: số nhỏ gấp trước. [esc] không bao giờ gấp.
  const FOLD = { config: 10, actions: 20, buttons: 30, home: 40, back: 41, prev: 50, next: 51, look: 60 };

  // Nút có nhãn thu gọn được (setLabel); fold: thứ tự gấp vào menu
  const labelled = (parent, key, label, { title, fold } = {}) => {
    const element = btn(parent, '', { title });
    setLabel(element, key, label);
    if (fold != null) element.dataset.fold = fold;
    return element;
  };

  const mount = ({ parent, site, prompt = '$ read', title = location.hostname, buttons = [], look, onSite, onExit }) => {
    const head = el('header', parent, { cls: 'tx-head' });
    const nav = site.nav || {};
    const keys = {};
    const buttonMap = {};

    el('span', head, { cls: 'tx-prompt', text: site.id ? '$ ' + site.id : prompt });

    if (nav.home) {
      labelled(head, '←', 'lùi', { title: 'Quay lại trang trước', fold: FOLD.back }).onclick = () => history.back();
      labelled(head, '⌂', 'trang chủ', { title: 'Trang chủ', fold: FOLD.home }).onclick = () => go(nav.home, 'nav.home');
    }

    el('span', head, { cls: 'tx-title', text: title, title });
    const meta = el('span', head, { cls: 'tx-meta' });
    const noticeEl = el('span', head, { cls: 'tx-notice' });
    el('span', head, { cls: 'tx-grow' });

    let noticeTimer = 0;
    const notice = text => {
      noticeEl.textContent = text;
      clearTimeout(noticeTimer);
      if (text) noticeTimer = setTimeout(() => { noticeEl.textContent = ''; }, NOTICE_MS);
    };

    // URL -> chuyển trang; selector -> click phần tử trên trang gốc
    const go = (target, field) => {
      if (Sites.isUrl(target)) {
        location.assign(new URL(target, location.href));
        return;
      }
      const element = Sites.find(target);
      if (element) element.click();
      else notice('không thấy ' + field);
    };

    const addButton = ({ key, label, title: tip, run, fold }) => {
      const element = labelled(head, key ? '[' + key + ']' : '', label, { title: tip, fold });
      element.onclick = () => run();
      if (key) {
        keys[key] = run;
        buttonMap[key] = element;
      }
      return element;
    };

    // nút của renderer: nút sau gấp trước
    buttons.forEach((button, i) => addButton({ fold: FOLD.buttons + buttons.length - i, ...button }));

    if (nav.prev) addButton({ key: 'p', label: 'trước', title: 'Trang trước (nav.prev)', fold: FOLD.prev, run: () => go(nav.prev, 'nav.prev') });
    if (nav.next) addButton({ key: 'n', label: 'sau', title: 'Trang sau (nav.next)', fold: FOLD.next, run: () => go(nav.next, 'nav.next') });

    (site.actions || []).forEach((action, i) => {
      const key = action.key && !keys[action.key] ? action.key : '';
      addButton({
        key,
        label: action.label || 'action ' + (i + 1),
        title: action.click,
        fold: FOLD.actions,
        run: () => go(action.click, 'actions[' + i + ']'),
      });
    });

    /* ----- bảng [s] / [t]: mở bảng này thì đóng bảng kia ----- */

    const panels = [];

    const addPanel = (panel, button) => {
      const entry = { panel, button };
      panels.push(entry);
      return (visible = !panel.isOpen()) => {
        panels.forEach(other => {
          if (other !== entry && visible && other.panel.isOpen()) {
            other.panel.show(false);
            other.button.classList.remove('is-active');
          }
        });
        button.classList.toggle('is-active', panel.show(visible));
      };
    };

    const configButton = labelled(head, '[s]', 'config', { title: 'Config trang này (selector search, nav…)', fold: FOLD.config });
    const config = configPanel({ parent: head, site, onSite });
    keys.s = addPanel(config, configButton);
    configButton.onclick = () => keys.s();

    let lookPanel = null;
    if (look) {
      const lookButton = labelled(head, '[t]', 'giao diện', { title: 'Theme, font, cỡ chữ', fold: FOLD.look });
      lookPanel = Look.panel({ parent: head, get: look.get, onChange: look.onChange });
      keys.t = addPanel(lookPanel, lookButton);
      lookButton.onclick = () => keys.t();
    }

    const exitButton = labelled(head, '[esc]', 'thoát');
    exitButton.onclick = () => onExit?.();

    // Luôn một dòng: hẹp thì thu nhãn, ẩn meta, gấp nút vào menu […] (đứng trước [esc])
    const fitter = fit(head, { before: exitButton });
    const menuButton = fitter.more;
    const toggleMenu = addPanel(fitter.menu, menuButton);
    menuButton.onclick = () => toggleMenu();

    // click ra ngoài bảng thì đóng bảng
    parent.addEventListener('pointerdown', event => {
      panels.forEach(({ panel, button }) => {
        if (!panel.isOpen()) return;
        if (panel.panel.contains(event.target) || button.contains(event.target)) return;
        panel.show(false);
        button.classList.remove('is-active');
      });
    });

    const closePanels = () => {
      let closed = false;
      panels.forEach(({ panel, button }) => {
        if (!panel.isOpen()) return;
        panel.show(false);
        button.classList.remove('is-active');
        closed = true;
      });
      return closed;
    };

    /* ----- thanh search ở đáy ----- */

    let foot = null;
    const search = site.search;

    if (search && (search.input || search.url)) {
      foot = el('footer', null, { cls: 'tx-foot' });
      const input = el('input', foot, {
        cls: 'tx-search',
        attrs: { type: 'search', placeholder: 'Tìm trên ' + (site.id || site.key) + '…  (phím /)', autocomplete: 'off', spellcheck: 'false' },
      });
      const searchBtn = btn(foot, 'Tìm');

      const viaUrl = query => {
        location.assign(new URL(search.url.replace('{q}', encodeURIComponent(query)), location.href));
      };

      // Có ô search của trang: điền rồi submit (giữ SPA). Không chuyển trang thì dùng search.url
      const run = () => {
        const query = input.value.trim();
        if (!query) return;

        const pageInput = Sites.find(search.input);
        if (!pageInput) {
          if (search.url) viaUrl(query);
          else notice('không thấy search.input');
          return;
        }

        const before = location.href;
        fill(pageInput, query);

        const submit = Sites.find(search.submit);
        if (submit) {
          submit.click();
        } else {
          const view = pageInput.ownerDocument.defaultView || window;
          const notHandled = pageInput.dispatchEvent(new view.KeyboardEvent('keydown', {
            key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true,
          }));
          if (notHandled && pageInput.form) pageInput.form.requestSubmit();
        }

        if (search.url) {
          setTimeout(() => {
            if (location.href === before) viaUrl(query);
          }, SEARCH_FALLBACK_MS);
        }
      };

      input.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          run();
        }
      });
      searchBtn.onclick = run;

      keys['/'] = () => {
        input.focus();
        input.select();
      };
    }

    return {
      head,
      foot,
      meta,
      buttons: buttonMap,
      keys,
      setLabel: (key, label) => buttonMap[key] && setLabel(buttonMap[key], '[' + key + ']', label),
      notice,
      closePanels,
      refreshLook: () => lookPanel?.refresh(),
    };
  };

  globalThis.Tray = Object.freeze({ mount, css, fitCss, fit, setLabel });
})();
