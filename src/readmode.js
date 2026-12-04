/* Read Mode — core, lớp phủ cho mọi trang không phải YouTube.
 * Cần src/look.js, src/sites.js, src/tray.js nạp trước.
 * API: ReadMode.open({ settings, site, onClose, onSettings, onSite }) · ReadMode.close() · ReadMode.isOpen()
 *   settings: cài đặt giao diện (Look); không có thì mặc định
 *   site: config trang (Sites.resolve) — scope, hide, expand dùng ở đây; nav, search, actions do Tray vẽ
 *   onSite(config | null): bảng [s] lưu / xoá config người dùng của trang
 *   onClose(reason): 'user' khi người dùng thoát (Esc / nút), 'api' khi gọi close()
 *   onSettings(settings): khi đổi giao diện trong bảng [t]
 */
globalThis.ReadMode = globalThis.ReadMode || (() => {
  'use strict';

  /* ============================================================
   * BROWSER UTILS — LITE
   * Trích từ toolkit (window.$utils), chỉ phần read mode cần.
   * Không setTimeout / setInterval: dùng RAF (sleep).
   * fill/click nhận cả phần tử trong iframe cùng domain (realm khác).
   * ============================================================ */

  const U = (() => {
    const $ = (selector, root = document) =>
      root.querySelector(selector);

    const $$ = (selector, root = document) =>
      [...root.querySelectorAll(selector)];

    const sleep = (duration = 300) =>
      new Promise(resolve => {
        const start = performance.now();

        const tick = now =>
          now - start >= duration
            ? resolve()
            : requestAnimationFrame(tick);

        requestAnimationFrame(tick);
      });

    const isDisabled = element =>
      !element ||
      element.disabled ||
      element.getAttribute('aria-disabled') === 'true';

    const isEditable = element =>
      !!element && !isDisabled(element) && !element.readOnly;

    const click = element => {
      if (!element || isDisabled(element)) return false;
      element.click();
      return true;
    };

    // window của phần tử (iframe cùng domain có window riêng)
    const viewOf = element => element?.ownerDocument?.defaultView ?? window;

    const getValueSetter = element => {
      const view = viewOf(element);

      const prototype =
        element.tagName === 'TEXTAREA'
          ? view.HTMLTextAreaElement.prototype
          : element.tagName === 'SELECT'
            ? view.HTMLSelectElement.prototype
            : view.HTMLInputElement.prototype;

      return Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    };

    // InputEvent (insertText): một số ô (vd OTP) đọc event.data
    const fill = (element, value) => {
      if (!isEditable(element)) return false;

      const setter = getValueSetter(element);
      if (!setter) return false;

      const view = viewOf(element);
      const text = String(value);

      setter.call(element, text);

      element.dispatchEvent(new view.InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: text,
      }));

      element.dispatchEvent(new view.Event('change', { bubbles: true }));

      return true;
    };

    const createElement = (
      tag,
      { attributes = {}, styles = {}, text = '', parent = document.body } = {}
    ) => {
      const element = document.createElement(tag);

      Object.entries(attributes).forEach(([key, value]) => {
        element.setAttribute(key, value);
      });

      Object.assign(element.style, styles);

      if (text) element.textContent = text;

      parent.appendChild(element);

      return element;
    };

    return Object.freeze({
      $,
      $$,
      sleep,
      isDisabled,
      isEditable,
      click,
      viewOf,
      fill,
      createElement,
    });
  })();


  /* ============================================================
   * READ MODE
   * Bấm lần 1: phủ một lớp chỉ gồm chữ, link và ô nhập (kiểu CLI / reader).
   * Bấm lần 2 (hoặc Esc): gỡ lớp phủ, trang gốc về đúng vị trí cuộn cũ.
   * - Bảng (table, role=table/grid) vẽ lại thành bảng ASCII.
   * - Danh sách lồng nhau thụt lề theo cấp, <ol> đánh số.
   * - Panel đang ẩn sẵn trong DOM (tab, accordion, <details>) đọc luôn;
   *   phím e bấm mở các mục còn thu gọn (nội dung tải khi mở) rồi đọc lại trang để
   *   nội dung vừa mở nằm đúng chỗ; thoát thì đóng lại.
   * - Ô nhập / nút / select là bản sao nối với ô gốc.
   * - Shadow root (open) và iframe cùng domain được đọc vào luôn;
   *   iframe khác domain hiện thành link mở riêng.
   * - Cuộn lớp phủ thì trang gốc cuộn theo; tới cuối thì đẩy trang gốc
   *   xuống đáy để nó tải thêm, nội dung mới được nối vào cuối.
   * Phím: j/k cuộn · g/G đầu/cuối · f bài viết/toàn trang · e mở rộng + đọc lại
   *       t bảng giao diện · Esc đóng bảng / thoát (đang gõ: bỏ focus)
   * ============================================================ */

  const HOST_ID = 'readmode-extension';

  let current = null;   // hàm close của lớp phủ đang mở

  /* ---------- Phân loại phần tử ---------- */

  const INLINE = new Set((
    'A ABBR B BDI BDO CITE CODE DATA DEL DFN EM FONT I INS KBD LABEL ' +
    'MARK Q S SAMP SMALL SPAN STRONG SUB SUP TIME U VAR WBR'
  ).split(' '));

  const SKIP = new Set((
    'SCRIPT STYLE NOSCRIPT TEMPLATE CANVAS OBJECT EMBED VIDEO ' +
    'AUDIO PICTURE IMG LINK META OPTION OPTGROUP DATALIST'
  ).split(' '));

  const CONTROL = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON']);

  const LIST = new Set(['UL', 'OL', 'MENU']);

  const BUTTON_TYPES = new Set(['submit', 'button', 'reset', 'image']);

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const GRID_SELECTOR = '[role="table"],[role="grid"],[role="treegrid"]';

  const CELL_SELECTOR =
    '[role="cell"],[role="gridcell"],[role="columnheader"],[role="rowheader"]';

  const BLOCK_SELECTOR = [
    'address', 'article', 'aside', 'blockquote', 'dd', 'details', 'div',
    'dl', 'dt', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4',
    'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre',
    'section', 'table', 'tr', 'ul',
  ].join(',');

  // Kiểu dòng theo thẻ; thẻ khác thừa hưởng kiểu của khối cha (LI xử lý riêng)
  const KIND = {
    H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h4', H5: 'h5', H6: 'h6',
    DT: 'dt', DD: 'dd', SUMMARY: 'summary',
    FIGCAPTION: 'caption', CAPTION: 'caption',
  };

  // Chữ trên nút "xem thêm" mà phím e sẽ bấm
  const EXPAND_TEXT =
    /^(xem thêm|đọc thêm|đọc tiếp|hiển thị thêm|mở rộng|xem tất cả|xem chi tiết|show more|read more|see more|view more|load more|show all|expand)\b/i;

  /* ---------- Chính / phụ / lưu ý (theo quy ước phổ biến của web) ---------- */

  // Từ trong class / id: tách theo khoảng trắng, -, _
  const nameTokens = element => new Set(
    ((typeof element.className === 'string' ? element.className : '') + ' ' + element.id)
      .toLowerCase()
      .split(/[\s_-]+/)
      .filter(Boolean)
  );

  const NOTICE_WARN = ['warning', 'warn', 'caution', 'danger', 'error'];
  const NOTICE_INFO = ['alert', 'notice', 'callout', 'admonition', 'disclaimer', 'note', 'tip', 'infobox', 'important'];

  // Dòng mở đầu của hộp lưu ý
  const NOTICE_LEAD =
    /^(lưu ý|chú ý|cảnh báo|thận trọng|quan trọng|ghi chú|note|notice|warning|caution|important|disclaimer|attention)\s*[:!]/i;

  const noticeName = word =>
    /^(cảnh báo|thận trọng|warning|caution)$/i.test(word) ? 'cảnh báo' : 'lưu ý';

  const noticeLabel = element => {
    const role = element.getAttribute('role') || '';

    if (role === 'alert') return 'cảnh báo';
    if (role === 'note' || role === 'status') return 'lưu ý';

    const tokens = nameTokens(element);

    if (NOTICE_WARN.some(word => tokens.has(word))) return 'cảnh báo';
    if (NOTICE_INFO.some(word => tokens.has(word))) return 'lưu ý';

    return '';
  };

  const ASIDE_ROLES = {
    navigation: 'điều hướng', complementary: 'phụ', contentinfo: 'chân trang',
    banner: 'đầu trang', search: 'tìm kiếm',
  };

  // [từ khoá trong class/id, nhãn]
  const ASIDE_NAMES = [
    [['sidebar', 'aside'], 'phụ'],
    [['breadcrumb', 'breadcrumbs', 'menu', 'navbar'], 'điều hướng'],
    [['toc'], 'mục lục'],
    [['related', 'recommended', 'recommend', 'suggested', 'trending', 'popular'], 'liên quan'],
    [['comments', 'comment', 'discussion', 'replies'], 'bình luận'],
    [['share', 'social', 'sharing'], 'chia sẻ'],
    [['ads', 'advert', 'advertisement', 'sponsored', 'promo'], 'quảng cáo'],
    [['newsletter', 'subscribe'], 'đăng ký'],
  ];

  const asideLabel = (element, tag) => {
    const role = element.getAttribute('role') || '';
    if (ASIDE_ROLES[role]) return ASIDE_ROLES[role];

    if (tag === 'NAV') return 'điều hướng';
    if (tag === 'ASIDE') return 'phụ';

    // header / footer của trang (không phải của bài viết)
    if ((tag === 'HEADER' || tag === 'FOOTER') && !element.closest('article, main, [role="main"]')) {
      return tag === 'HEADER' ? 'đầu trang' : 'chân trang';
    }

    const tokens = nameTokens(element);
    const hit = ASIDE_NAMES.find(([words]) => words.some(word => tokens.has(word)));

    return hit ? hit[1] : '';
  };

  const hasBlock = element => !!element.querySelector(BLOCK_SELECTOR);

  // display:contents (vd <slot>) không có box nhưng con của nó vẫn hiện
  const isHidden = element => {
    if (element.hidden || element.getAttribute('aria-hidden') === 'true') {
      return true;
    }

    const visible = element.checkVisibility
      ? element.checkVisibility()
      : element.getClientRects().length > 0;

    return !visible &&
      U.viewOf(element).getComputedStyle(element).display !== 'contents';
  };

  const textLength = element => (element?.innerText || '').trim().length;

  const collapse = text => String(text ?? '').replace(/\s+/g, ' ');

  const inputType = element =>
    (element.getAttribute('type') || 'text').toLowerCase();

  const isButtonLike = element =>
    element.tagName === 'BUTTON' ||
    (element.tagName === 'INPUT' && BUTTON_TYPES.has(inputType(element)));

  const controlLabel = element =>
    collapse(
      element.tagName === 'INPUT'
        ? element.value
        : element.innerText || element.textContent
    ).trim() ||
    element.getAttribute('aria-label') ||
    element.title ||
    '';

  // Nút mở menu / dropdown / combobox / điều hướng: không đụng
  const isMenuLike = element => {
    const popup = element.getAttribute('aria-haspopup');
    const role = element.getAttribute('role') || '';

    return (popup && popup !== 'false') ||
      /^(combobox|menuitem|option|switch)$/.test(role) ||
      !!element.closest('nav, header, [role="navigation"], [role="menubar"], [role="banner"]');
  };

  // Mã số cố định cho mỗi ô gốc, dùng trong khoá dòng
  const controlIds = new WeakMap();
  let nextControlId = 1;

  const controlId = element => {
    if (!controlIds.has(element)) controlIds.set(element, nextControlId++);
    return controlIds.get(element);
  };

  const frameDocument = frame => {
    try {
      return frame.contentDocument;
    } catch {
      return null;
    }
  };

  const segText = seg => (seg.control ? '[#' + controlId(seg.control) + ']' : seg.t);

  /* ---------- Trích nội dung: DOM -> danh sách dòng ---------- */

  // block = { kind, segs: [{ t } | { t, href } | { control }], depth?, marker? }
  //       | { kind: 'table', rows: [{ header, cells: [{ segs }] }] }
  // kind: p | li | quote | pre | dt | dd | summary | caption | panel | frame | h1..h6 | table
  // watch(node): theo dõi thêm shadow root / document iframe gặp trên đường
  // watchFrame(iframe): nghe iframe tải xong
  // revealAll: đang ở trong panel ẩn được mở đọc (bỏ qua kiểm tra ẩn)
  const extract = (
    root,
    { watch = () => {}, watchFrame = () => {}, revealAll = false } = {}
  ) => {
    const options = { watch, watchFrame };
    const blocks = [];
    const lists = [];       // ngăn xếp <ul>/<ol> đang mở: { ordered, n }
    const reveal = new Set();
    let revealing = revealAll ? 1 : 0;
    let segs = [];
    let ctx = { kind: 'p', depth: 0 };

    // Node đầu / cuối của dòng đang gom, để đo vị trí trên trang gốc
    let firstNode = null;
    let lastNode = null;
    let prevPlace = null;   // { doc, bottom } của dòng trước

    const touch = node => {
      if (!node) return;
      firstNode ??= node;
      lastNode = node;
    };

    const rectsOf = node => {
      if (node.nodeType === Node.ELEMENT_NODE) return node.getClientRects();

      const range = node.ownerDocument.createRange();
      range.selectNode(node);
      return range.getClientRects();
    };

    const measure = (first, last) => {
      try {
        const a = rectsOf(first);
        const b = rectsOf(last);
        if (!a.length || !b.length) return null;

        const element = first.nodeType === Node.ELEMENT_NODE ? first : first.parentElement;
        const fontSize = parseFloat(U.viewOf(element).getComputedStyle(element).fontSize) || 16;

        return {
          doc: first.ownerDocument,
          top: a[0].top,
          bottom: b[b.length - 1].bottom,
          fontSize,
        };
      } catch {
        return null;
      }
    };

    // Khoảng trống so với dòng trước trên trang gốc:
    // tight = xuống dòng (br) · para = đoạn mới · section = cách hẳn một quãng
    const place = (block, first, last) => {
      const m = first && last ? measure(first, last) : null;

      if (m && prevPlace && prevPlace.doc === m.doc) {
        const gap = m.top - prevPlace.bottom;

        if (gap >= 0) {
          block.gap = gap < 0.45 * m.fontSize ? 'tight'
            : gap >= 2.2 * m.fontSize ? 'section'
              : 'para';
        }
      }

      if (m) prevPlace = m;

      return block;
    };

    /* ----- Ranh giới: khung / trích dẫn / đường kẻ (theo border của trang gốc) ----- */

    const STRUCT = { segs: [], text: '' };

    const lastBlock = () => blocks[blocks.length - 1];

    const pushRule = () => {
      const prev = lastBlock();
      if (prev?.struct === 'rule' || prev?.struct === 'open') return;
      blocks.push({ ...STRUCT, struct: 'rule' });
    };

    const groups = [];   // loại nhóm đang mở (để không lồng nhóm phụ trong nhóm phụ)

    const openGroup = ({ type, label = '' }) => {
      groups.push(type);
      blocks.push({ ...STRUCT, struct: 'open', frame: type, label });
    };

    const closeGroup = () => {
      groups.pop();

      // Nhóm rỗng: bỏ luôn
      if (lastBlock()?.struct === 'open') {
        blocks.pop();
        return;
      }

      if (lastBlock()?.struct === 'rule') blocks.pop();
      blocks.push({ ...STRUCT, struct: 'close' });
    };

    const rootLength = textLength(root);

    const borderSide = (style, side) => {
      const kind = style['border' + side + 'Style'];

      return kind !== 'none' && kind !== 'hidden' &&
        parseFloat(style['border' + side + 'Width']) >= 1 &&
        !/^transparent$|rgba\(.*,\s*0\)$/.test(style['border' + side + 'Color']);
    };

    // Phần không chiếm gần hết trang (class "has-sidebar" ở <body>... thì bỏ)
    const isPart = element => textLength(element) < 0.6 * rootLength;

    // { type: notice | aside | box | quote | rule-top | rule-bottom, label } | null
    const frameOf = (element, tag) => {
      if (tag === 'BLOCKQUOTE') return { type: 'quote' };
      if (tag === 'LI' || tag === 'TR' || /^H\d$/.test(tag)) return null;

      // 1. Lưu ý / cảnh báo theo ngữ nghĩa
      const notice = noticeLabel(element);

      if (notice && textLength(element) <= 1500 && isPart(element)) {
        return { type: 'notice', label: notice };
      }

      // 2. Nội dung phụ: nav, aside, header/footer trang, sidebar, liên quan...
      const aside = asideLabel(element, tag);

      if (aside && !groups.includes('aside') && isPart(element)) {
        return { type: 'aside', label: aside };
      }

      // 3. Danh sách bài (feed): kẻ ngang giữa các <article> liền nhau
      if (tag === 'ARTICLE' && element.previousElementSibling?.tagName === 'ARTICLE') {
        return { type: 'rule-top' };
      }

      // 4. Dự phòng: theo border của trang gốc
      const width = element.getBoundingClientRect().width;
      if (width < 120) return null;

      const style = U.viewOf(element).getComputedStyle(element);

      const top = borderSide(style, 'Top');
      const right = borderSide(style, 'Right');
      const bottom = borderSide(style, 'Bottom');
      const left = borderSide(style, 'Left');

      if (top && right && bottom && left) {
        // Khung bao gần cả trang (thẻ thư, layout): không tính
        const length = textLength(element);
        if (length > 3000 || !isPart(element)) return null;

        // Hộp viền mở đầu bằng "Lưu ý:", "Warning:"... là hộp lưu ý
        const lead = NOTICE_LEAD.exec((element.innerText || '').trim());
        return lead ? { type: 'notice', label: noticeName(lead[1]) } : { type: 'box' };
      }

      if (width < 200) return null;
      if (left && !right) return { type: 'quote' };
      if (top && !bottom) return { type: 'rule-top' };
      if (bottom && !top) return { type: 'rule-bottom' };

      return null;
    };

    const hiddenHere = element => !revealing && isHidden(element);

    // Panel ẩn nhưng có sẵn trong DOM: tabpanel, panel accordion (aria-controls)
    const collectReveal = scope => {
      U.$$('[role="tabpanel"]', scope).forEach(panel => reveal.add(panel));

      U.$$('[aria-expanded="false"][aria-controls]', scope).forEach(trigger => {
        if (isMenuLike(trigger)) return;

        const rootNode = trigger.getRootNode();

        trigger.getAttribute('aria-controls').split(/\s+/).forEach(id => {
          const panel = id && rootNode.getElementById?.(id);
          if (panel) reveal.add(panel);
        });
      });
    };

    const panelLabel = panel => {
      const rootNode = panel.getRootNode();

      const labelled = (panel.getAttribute('aria-labelledby') || '')
        .split(/\s+/)
        .map(id => id && rootNode.getElementById?.(id))
        .filter(Boolean)
        .map(element => collapse(element.textContent).trim())
        .join(' ');

      return labelled || panel.getAttribute('aria-label') || '';
    };

    const flush = () => {
      const parts = segs.filter(seg => seg.control || seg.t);
      const startNode = firstNode;
      const endNode = lastNode;

      segs = [];
      firstNode = lastNode = null;

      if (!parts.length) return;

      const first = parts[0];
      const last = parts[parts.length - 1];

      if (!first.control) first.t = first.t.replace(/^\s+/, '');
      if (!last.control) last.t = last.t.replace(/\s+$/, '');

      const text = parts.map(segText).join('');
      if (!text.trim()) return;

      // Bỏ dòng trùng liền kề (thẻ tin hay lặp tiêu đề)
      const prev = blocks[blocks.length - 1];
      if (prev && prev.kind === ctx.kind && prev.text === text) return;

      const block = place(
        { kind: ctx.kind, segs: parts, text, depth: ctx.depth },
        startNode,
        endNode
      );

      // Dòng đầu của <li> mang dấu "-" / "1."; dòng sau chỉ thụt lề
      if (ctx.kind === 'li') {
        block.marker = ctx.used ? '' : ctx.marker;
        ctx.used = true;
      }

      blocks.push(block);
    };

    const pushLine = (kind, lineSegs) => {
      flush();
      blocks.push({ kind, segs: lineSegs, text: lineSegs.map(segText).join('') });
    };

    const addText = (raw, node) => {
      const t = collapse(raw);
      if (!t) return;

      if (node && t.trim()) touch(node);

      const last = segs[segs.length - 1];

      if (last && !last.href && !last.control) {
        last.t = (last.t + t).replace(/ {2,}/g, ' ');
      } else {
        segs.push({ t });
      }
    };

    const addLink = anchor => {
      const t =
        collapse(anchor.innerText || anchor.textContent).trim() ||
        anchor.getAttribute('aria-label') ||
        anchor.title ||
        '';

      // Link ảnh không chữ: bỏ, thường đã có link tiêu đề cùng href
      if (!t) return;

      touch(anchor);

      const href = anchor.href;

      if (!href || typeof href !== 'string' || /^javascript:/i.test(href)) {
        addText(' ' + t + ' ');
        return;
      }

      const last = segs[segs.length - 1];

      if (last?.href === href) {
        if (!last.t.includes(t)) last.t += ' · ' + t;
        return;
      }

      segs.push({ t, href });
    };

    const addControl = element => {
      if (element.tagName === 'INPUT' && inputType(element) === 'hidden') return;

      // Nút chỉ có icon, không nhãn: bỏ cho đỡ rối
      if (isButtonLike(element) && !controlLabel(element)) return;

      touch(element);
      segs.push({ control: element });
    };

    /* ----- Bảng ----- */

    // Bảng dữ liệu thì vẽ ASCII; bảng dàn trang (layout) thì đọc như khối thường
    const isDataTable = element => {
      const role = element.getAttribute('role') || '';

      if (element.tagName !== 'TABLE') {
        return /^(table|grid|treegrid)$/.test(role);
      }

      if (role === 'presentation' || role === 'none') return false;
      if (element.querySelector('table')) return false;

      const rows = [...element.rows];
      if (!rows.some(row => row.cells.length > 1)) return false;

      return rows.every(row => [...row.cells].every(cell =>
        (cell.innerText || '').length <= 400 &&
        !cell.querySelector('h1, h2, h3, article, section, ul ul, ol ol')
      ));
    };

    // Nội dung một ô: trích như trang con rồi nối các dòng bằng dấu cách
    const cellSegs = cell =>
      extract(cell, { ...options, revealAll: revealing > 0 })
        .filter(block => block.segs && !block.struct)
        .flatMap((block, index) => (index ? [{ t: ' ' }, ...block.segs] : block.segs));

    const tableRows = table => {
      const isHtml = table.tagName === 'TABLE';

      const rows = isHtml
        ? [...table.rows]
        : U.$$('[role="row"]', table).filter(row => row.closest(GRID_SELECTOR) === table);

      return rows
        .filter(row => !hiddenHere(row))
        .map(row => {
          const cells = (isHtml
            ? [...row.cells]
            : U.$$(CELL_SELECTOR, row).filter(cell => cell.closest('[role="row"]') === row)
          ).filter(cell => !hiddenHere(cell));

          const out = [];

          // colspan: ô gộp chiếm cột đầu, các cột sau để trống
          cells.forEach(cell => {
            out.push({ segs: cellSegs(cell) });

            const span = Number(isHtml ? cell.colSpan : cell.getAttribute('aria-colspan')) || 1;
            for (let s = 1; s < Math.min(span, 20); s++) out.push({ segs: [] });
          });

          const header =
            row.parentElement?.tagName === 'THEAD' ||
            (cells.length > 0 && cells.every(cell =>
              cell.tagName === 'TH' || cell.getAttribute('role') === 'columnheader'
            ));

          return { header, cells: out };
        })
        .filter(row => row.cells.some(cell => cell.segs.length));
    };

    const addTable = table => {
      flush();

      const caption = table.tagName === 'TABLE' && table.caption
        ? collapse(table.caption.innerText).trim()
        : '';

      if (caption) pushLine('caption', [{ t: caption }]);

      const rows = tableRows(table);
      if (!rows.length) return;

      const text = rows
        .map(row => row.cells.map(cell => cell.segs.map(segText).join('')).join(' | '))
        .join('\n');

      blocks.push(place({ kind: 'table', rows, text }, table, table));
    };

    /* ----- Iframe ----- */

    // Iframe cùng domain: đọc document bên trong; khác domain: link mở riêng
    const addFrame = frame => {
      // Iframe tí hon: pixel theo dõi, nút like...
      if (frame.offsetWidth < 50 || frame.offsetHeight < 30) return;

      watchFrame(frame);

      const label = frame.title || frame.name || frame.getAttribute('src') || 'iframe';
      const doc = frameDocument(frame);

      if (doc?.body) {
        watch(doc.documentElement);
        collectReveal(doc);
        pushLine('frame', [{ t: '▸ iframe: ' + label }]);
        walkNodes(doc.body.childNodes);
        flush();
        return;
      }

      if (frame.src && !/^(about|javascript|data):/i.test(frame.src)) {
        pushLine('frame', [
          { t: '↗ iframe khác domain, mở riêng rồi bật read mode ở đó: ' },
          { t: label, href: frame.src },
        ]);
      }
    };

    // Shadow host: nội dung hiển thị là shadow root, không phải con light DOM
    const childrenOf = element => {
      if (element.shadowRoot) {
        watch(element.shadowRoot);
        collectReveal(element.shadowRoot);
        return element.shadowRoot.childNodes;
      }

      return element.childNodes;
    };

    /* ----- Duyệt cây ----- */

    const visit = child => {
      if (child.nodeType === Node.TEXT_NODE) {
        addText(child.data, child);
        return;
      }

      if (child.nodeType !== Node.ELEMENT_NODE) return;

      const tag = child.tagName;

      if (SKIP.has(tag) || child.namespaceURI === SVG_NS || child.id === HOST_ID) return;
      if (hideSelector && matchesSafe(child, hideSelector)) return;

      // Panel ẩn có sẵn trong DOM, hoặc <details> đang đóng: vẫn đọc
      const opens = reveal.has(child) || (tag === 'DETAILS' && !child.open);

      if (!opens && hiddenHere(child)) return;

      if (!opens) {
        visitElement(child, tag);
        return;
      }

      const label = reveal.has(child) && hiddenHere(child) ? panelLabel(child) : '';
      if (label) pushLine('panel', [{ t: '▾ ' + label }]);

      revealing++;

      try {
        visitElement(child, tag);
      } finally {
        revealing--;
      }
    };

    const visitElement = (child, tag) => {
      // <slot>: đi vào các node được chiếu vào slot (không có thì nội dung mặc định)
      if (tag === 'SLOT') {
        const assigned = child.assignedNodes({ flatten: true });
        walkNodes(assigned.length ? assigned : child.childNodes);
        return;
      }

      if (tag === 'IFRAME' || tag === 'FRAME') {
        addFrame(child);
        return;
      }

      if (CONTROL.has(tag)) {
        addControl(child);
        return;
      }

      if (tag === 'BR') {
        flush();
        return;
      }

      if (tag === 'HR') {
        flush();
        if (!hiddenHere(child)) pushRule();
        return;
      }

      if (tag === 'PRE') {
        flush();

        const t = (child.innerText || child.textContent).replace(/\s+$/, '');
        if (t.trim()) blocks.push(place({ kind: 'pre', segs: [{ t }], text: t }, child, child));

        return;
      }

      if ((tag === 'TABLE' || child.matches(GRID_SELECTOR)) && isDataTable(child)) {
        addTable(child);
        return;
      }

      // <a> bọc cả thẻ tin (tiêu đề + mô tả): một dòng link riêng
      if (tag === 'A' && !child.shadowRoot) {
        const card = hasBlock(child);

        if (card) flush();
        addLink(child);
        if (card) flush();

        return;
      }

      // Bảng dàn trang: gộp ô đơn giản thành một dòng "a | b | c"
      if ((tag === 'TD' || tag === 'TH') && !hasBlock(child)) {
        if (segs.length) addText(' | ');
        walkNodes(child.childNodes);
        return;
      }

      if (INLINE.has(tag) && !child.shadowRoot && !hasBlock(child)) {
        walkNodes(child.childNodes);
        return;
      }

      // Khối: chốt dòng đang gom, đi vào trong với kiểu dòng mới
      flush();

      const frame = revealing
        ? (tag === 'BLOCKQUOTE' ? { type: 'quote' } : null)
        : frameOf(child, tag);

      const grouped = frame && !/^rule/.test(frame.type);

      if (grouped) openGroup(frame);
      else if (frame?.type === 'rule-top') pushRule();

      const parentCtx = ctx;
      const isList = LIST.has(tag);

      if (isList) {
        const start = parseInt(child.getAttribute('start'), 10);
        lists.push({ ordered: tag === 'OL', n: Number.isFinite(start) ? start - 1 : 0 });
      }

      if (tag === 'LI') {
        const list = lists[lists.length - 1];

        ctx = {
          kind: 'li',
          depth: Math.max(1, lists.length),
          marker: list?.ordered ? (++list.n) + '.' : '-',
          used: false,
        };
      } else if (KIND[tag]) {
        ctx = { kind: KIND[tag], depth: ctx.depth };
      }

      walkNodes(childrenOf(child));
      flush();

      if (grouped) closeGroup();
      else if (frame?.type === 'rule-bottom') pushRule();

      if (isList) lists.pop();
      ctx = parentCtx;
    };

    const walkNodes = nodes => {
      for (const node of nodes) visit(node);
    };

    collectReveal(root);
    walkNodes(childrenOf(root));
    flush();

    return blocks;
  };

  const blockSegs = block =>
    block.rows ? block.rows.flatMap(row => row.cells.flatMap(cell => cell.segs)) : block.segs;

  // Khoá nhận diện một dòng, để chỉ nối dòng chưa có
  const blockKey = block =>
    block.kind + '|' + blockSegs(block)
      .map(seg => (seg.control ? '#' + controlId(seg.control) : seg.t + '>' + (seg.href ?? '')))
      .join('|') + (block.rows ? '|' + block.text : '');

  /* ---------- Bảng ASCII ---------- */

  const MAX_COL = 36;        // cột rộng nhất (ký tự), dài hơn thì xuống dòng
  const TABLE_BUDGET = 100;  // bề ngang bảng mong muốn, vượt thì thu cột rộng nhất

  const WIDE =
    /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1F300}-\u{1FAFF}]/u;

  // Bề ngang hiển thị trong font monospace: dấu kết hợp 0, chữ CJK/emoji 2
  const textWidth = text => {
    let width = 0;

    for (const ch of text) {
      width += /\p{M}/u.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1;
    }

    return width;
  };

  const controlWidth = element =>
    isButtonLike(element)
      ? textWidth(controlLabel(element)) + 2
      : /^(checkbox|radio)$/.test(inputType(element)) ? 3 : 12;

  // Ô -> danh sách từ (giữ link / ô nhập theo từng từ)
  const tokenize = segs => segs.flatMap(seg =>
    seg.control
      ? [{ control: seg.control, w: controlWidth(seg.control) }]
      : seg.t.normalize('NFC').split(/\s+/).filter(Boolean)
        .map(word => ({ t: word, href: seg.href, w: textWidth(word) }))
  );

  const tokensWidth = tokens =>
    tokens.reduce((sum, token, index) => sum + token.w + (index ? 1 : 0), 0);

  // Xuống dòng theo bề ngang cột; từ dài hơn cột thì cắt
  const wrapTokens = (tokens, width) => {
    const lines = [[]];
    let used = 0;

    const push = token => {
      const line = lines[lines.length - 1];
      const need = (line.length ? 1 : 0) + token.w;

      if (line.length && used + need > width) {
        lines.push([token]);
        used = token.w;
      } else {
        line.push(token);
        used += need;
      }
    };

    for (const token of tokens) {
      if (token.control || token.w <= width) {
        push(token);
        continue;
      }

      let chunk = '';
      let chunkWidth = 0;

      for (const ch of token.t) {
        const w = textWidth(ch);

        if (chunkWidth + w > width && chunk) {
          push({ ...token, t: chunk, w: chunkWidth });
          chunk = '';
          chunkWidth = 0;
        }

        chunk += ch;
        chunkWidth += w;
      }

      if (chunk) push({ ...token, t: chunk, w: chunkWidth });
    }

    return lines;
  };

  const columnWidths = cellTokens => {
    const columns = Math.max(...cellTokens.map(row => row.length));
    const widths = Array(columns).fill(1);
    const minimum = Array(columns).fill(1);

    cellTokens.forEach(row => row.forEach((tokens, c) => {
      widths[c] = Math.max(widths[c], Math.min(MAX_COL, tokensWidth(tokens)));

      tokens.forEach(token => {
        if (token.control) minimum[c] = Math.max(minimum[c], token.w);
      });
    }));

    const total = () => widths.reduce((sum, w) => sum + w, 0) + 3 * columns + 1;

    while (total() > TABLE_BUDGET) {
      const widest = widths.indexOf(Math.max(...widths));
      if (widths[widest] <= Math.max(8, minimum[widest])) break;
      widths[widest]--;
    }

    return widths.map((w, c) => Math.max(w, minimum[c]));
  };

  /* ---------- Phần tử cuộn của trang gốc ---------- */

  // Thường là document; trang SPA hay cuộn trong một div lớn
  const findPageScroller = () => {
    const doc = document.scrollingElement || document.documentElement;

    if (doc.scrollHeight > doc.clientHeight + 50) return doc;

    let best = null;

    for (const element of U.$$('body *')) {
      if (element.scrollHeight <= element.clientHeight + 50) continue;

      const overflowY = getComputedStyle(element).overflowY;
      if (overflowY !== 'auto' && overflowY !== 'scroll') continue;

      if (!best || element.scrollHeight > best.scrollHeight) best = element;
    }

    return best ?? doc;
  };

  /* ---------- Chọn phạm vi: bài viết hay toàn trang ---------- */

  // Config hide (site.hide): bỏ khi trích. Một lớp phủ mỗi lúc -> biến của module, gán lúc open()
  let hideSelector = '';

  const matchesSafe = (element, selector) => {
    try {
      return element.matches(selector);
    } catch {
      return false;
    }
  };

  // Config scope (site.scope) có thì dùng; không khớp thì đoán như cũ
  const findArticle = site => {
    if (site?.scope) {
      const scoped = Sites.find(site.scope);
      if (scoped && !isHidden(scoped)) return scoped;
    }

    const articles = U.$$('article').filter(a => !isHidden(a));

    // Một <article> duy nhất đủ dài: trang bài viết
    if (articles.length === 1 && textLength(articles[0]) > 300) {
      return articles[0];
    }

    const main = U.$('main, [role="main"]');

    if (main && !isHidden(main) && textLength(main) > 200) return main;

    return null;
  };

  /* ---------- Giao diện ---------- */

  const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  const CSS = [
    ':host { all: initial; }',
    '.rm { position: absolute; inset: 0; overflow: auto; outline: none;',
    '  overscroll-behavior: contain;',
    '  background: var(--bg); color: var(--fg); -webkit-font-smoothing: antialiased;',
    '  font-family: var(--font); font-size: var(--size); line-height: 1.7; }',
    /* màu / font / cỡ chữ: biến CSS do Look.apply gắn; data-prose = font không phải mono (kiểu reader) */
    /* thanh đầu / đáy: Tray.css */
    '.page { max-width: 80ch; margin: 0 auto; padding: 20px 16px 0;',
    '  box-sizing: border-box; overflow-wrap: anywhere; }',
    '.rm[data-prose] .page { max-width: 68ch; }',
    '.title { font-size: 1.5em; font-weight: bold; line-height: 1.3;',
    '  color: var(--accent); margin: 0 0 4px; }',
    '.url { color: var(--muted); font-size: 12px; margin-bottom: 24px; }',
    '.p, .li, .quote { margin: .8em 0 0; }',
    '.li { padding-left: calc(var(--d, 1) * 2.5ch); text-indent: -2.5ch; }',
    '.li.cont { text-indent: 0; }',
    '.bullet::before { content: "-"; color: var(--muted); display: inline-block; width: 2.5ch; text-indent: 0; }',
    '.rm[data-prose] .bullet::before { content: "•"; }',
    '.num { color: var(--muted); display: inline-block; min-width: 2.5ch; text-indent: 0; }',
    '.quote { border-left: 3px solid var(--border); padding-left: 1.5ch; color: var(--muted); }',
    '.dt { font-weight: bold; margin: .6em 0 .2em; }',
    '.dd { padding-left: 4ch; margin: 0 0 .4em; }',
    '.summary { font-weight: bold; margin: .6em 0 .3em; }',
    '.summary::before { content: "▸ "; color: var(--muted); }',
    '.caption { color: var(--muted); font-style: italic; margin: .8em 0 .2em; }',
    '.panel { color: var(--accent); margin: 1em 0 .3em; font-size: .9em; }',
    '.h { font-weight: bold; color: var(--accent); margin: 1.4em 0 .5em; line-height: 1.35; }',
    '.h1 { font-size: 1.4em; } .h2 { font-size: 1.25em; } .h3 { font-size: 1.1em; }',
    '.mark { color: var(--muted); font-weight: normal; }',
    '.rm[data-prose] .mark { display: none; }',
    '.frame { margin: 1.2em 0 .6em; padding-top: .3em; border-top: 1px dashed var(--border);',
    '  color: var(--muted); font: 12px/1.5 ' + MONO + '; }',
    '.new { border-top: 1px dashed var(--border); margin: 1em 0; padding-top: .3em;',
    '  color: var(--muted); font: 12px/1.4 ' + MONO + '; }',
    '.more { max-width: 80ch; margin: 0 auto; padding: 48px 16px 96px; box-sizing: border-box;',
    '  color: var(--muted); text-align: center; font: 12px/1.4 ' + MONO + '; }',
    'pre { background: var(--surface); padding: 12px; margin: .8em 0 0; overflow-x: auto;',
    '  border-radius: 6px; white-space: pre; font: 13px/1.5 ' + MONO + '; }',
    '.table { white-space: pre; overflow-x: auto; overflow-wrap: normal; margin: .8em 0 0;',
    '  font: 13px/1.45 ' + MONO + '; color: var(--fg); }',
    '.table .border { color: var(--muted); }',
    '.table .head { font-weight: bold; color: var(--accent); }',
    '.table .ctl { margin: 0; padding: 0 2px; font-size: inherit; line-height: inherit;',
    '  height: 1.45em; vertical-align: top; }',
    /* Khoảng cách theo trang gốc: xuống dòng / đoạn mới / cách quãng */
    '.page [data-gap="tight"] { margin-top: 0; }',
    '.page [data-gap="para"] { margin-top: .8em; }',
    '.page [data-gap="section"] { margin-top: 2em; }',
    /* Ranh giới theo border của trang gốc */
    '.group { margin: 1em 0 0; }',
    '.group { position: relative; }',
    '.group.box { border: 1px solid var(--border); border-radius: 4px; padding: .5em 1.5ch .6em; }',
    '.group.aside { border-style: dashed; }',
    '.group.notice { border-color: var(--warn); border-left-width: 3px; }',
    '.group.labelled { margin-top: 1.6em; padding-top: .9em; }',
    '.glabel { position: absolute; top: -.8em; left: 1.2ch; padding: 0 .6ch; background: var(--bg);',
    '  color: var(--muted); font: 12px/1.6 ' + MONO + '; }',
    '.notice > .glabel { color: var(--warn); }',
    '.group > .glabel + * { margin-top: 0 !important; }',
    '.group.qt { border-left: 2px solid var(--border); padding: .1em 0 .1em 2ch; }',
    '.sep { height: 0; border-top: 1px solid var(--border); margin: 1.4em 0 .2em; }',
    '.group > :first-child, .sep + * { margin-top: 0 !important; }',
    '.page > .group + *, .group + .group { margin-top: 1em; }',
    'a { color: var(--link); text-decoration: underline; text-underline-offset: 2px;',
    '  text-decoration-thickness: 1px; }',
    '.ctl { font: inherit; font-size: .9em; color: var(--fg); background: var(--surface);',
    '  border: 1px solid var(--border); border-radius: 4px; padding: 2px 6px;',
    '  margin: 2px .3em; text-indent: 0; vertical-align: baseline; box-sizing: border-box;',
    '  max-width: 100%; }',
    '.ctl:focus { outline: 1px solid var(--link); outline-offset: 1px; }',
    '.ctl:disabled { opacity: .5; }',
    'input.ctl { width: 32ch; }',
    'input.ctl[type="checkbox"], input.ctl[type="radio"] { width: auto; accent-color: var(--link); }',
    'input.ctl[type="range"], input.ctl[type="color"] { width: auto; padding: 0; }',
    'textarea.ctl { display: block; width: 100%; min-height: 5em; margin: 4px 0; resize: vertical; }',
    'button.ctl { cursor: pointer; }',
    'button.ctl:hover { border-color: var(--muted); }',
  ].join('\n') + '\n' + Look.css('') + '\n' + Tray.css('');   // bảng giao diện, thanh đầu / đáy

  const MORE_IDLE = '↓ cuộn tới cuối để trang tải thêm';
  const MORE_WAIT = '… đang chờ trang tải thêm';
  const MORE_NONE = '— chưa thấy nội dung mới, cuộn tiếp để thử lại —';

  const WAIT_MORE_MS = 4000;    // chờ trang tải thêm tối đa
  const MUTATION_MS = 600;      // gom thay đổi DOM rồi mới trích lại
  const EXPAND_STEP_MS = 250;   // nghỉ sau mỗi lần bấm mở rộng

  const open = ({ settings: initialSettings, site: initialSite, onClose = () => {}, onSettings, onSite } = {}) => {
  if (current) return true;

  // Lớp phủ đã có trên trang: không chồng thêm lớp
  if (document.getElementById(HOST_ID)) {
    return false;
  }

  try {
    const site = initialSite || Sites.resolve(location.href);
    hideSelector = site.hide.join(', ');
    const article = findArticle(site);

    const html = document.documentElement;
    const body = document.body;
    const prevOverflow = [html.style.overflow, body.style.overflow];

    // Vị trí cuộn lúc mở, trả lại khi thoát
    const savedScroll = [...new Set([document.scrollingElement || html, findPageScroller()])]
      .map(element => ({ element, top: element.scrollTop, left: element.scrollLeft }));

    const state = {
      scope: article ? 'article' : 'page',
      settings: Look.normalize(initialSettings),
      captured: [],         // dòng nối thêm trong lúc phím e mở rộng (giữ lại mục tự đóng)
      root: null,
      seen: new Set(),
      lines: 0,
      links: 0,
      scroller: null,       // phần tử cuộn của trang gốc (cache)
      waiting: false,       // đang chờ trang tải thêm
      waitToken: 0,
      mutationPending: false,
      syncFrame: 0,
      closed: false,
      expanding: false,
      restore: [],          // đóng lại những gì phím e đã mở, chạy khi thoát
      proxies: [],          // [{ proxy, element, mode }]
      cleanups: [],         // gỡ listener gắn vào trang gốc
      watched: new Set(),   // node đang được MutationObserver theo dõi
      frames: new WeakSet(),
    };

    // Shadow DOM: CSS của trang không lọt vào lớp phủ và ngược lại
    const host = U.createElement('div', {
      attributes: { id: HOST_ID },
      parent: html,
    });

    host.style.cssText = [
      'all: initial !important',
      'position: fixed !important',
      'inset: 0 !important',
      'z-index: 2147483647 !important',
      'display: block !important',
    ].join(';');

    // Phím gõ trong lớp phủ không lọt ra phím tắt của trang
    ['keydown', 'keyup', 'keypress'].forEach(type => {
      host.addEventListener(type, event => event.stopPropagation());
    });

    const shadow = host.attachShadow({ mode: 'open' });

    U.createElement('style', { text: CSS, parent: shadow });

    const app = U.createElement('div', {
      attributes: { class: 'rm', tabindex: '-1' },
      parent: shadow,
    });

    state.settings = Look.apply(app, state.settings);

    // Thanh đầu / đáy vẽ từ config trang (Tray): nút điều hướng, search, bảng [s] config, [t] giao diện
    const tray = Tray.mount({
      parent: app,
      site,
      prompt: '$ read',
      title: location.hostname,
      buttons: [
        { key: 'f', label: '', title: 'Bài viết / toàn trang', run: () => toggleScope() },
        { key: 'e', label: 'mở rộng', title: 'Mở các mục thu gọn (accordion, tab, "xem thêm") rồi đọc lại trang', run: () => expandAll() },
      ],
      look: { get: () => state.settings, onChange: patch => updateSettings(patch) },
      onSite,
      onExit: () => closeByUser(),
    });

    const meta = tray.meta;
    const scopeButton = tray.buttons.f;

    const page = U.createElement('main', { attributes: { class: 'page' }, parent: app });

    // Đích vẽ hiện tại (trong khung / trích dẫn thì là phần tử nhóm)
    let target = page;
    const targets = [];

    const resetTarget = () => {
      target = page;
      targets.length = 0;
    };
    const more = U.createElement('div', { attributes: { class: 'more' }, text: MORE_IDLE, parent: app });
    if (tray.foot) app.appendChild(tray.foot);

    /* ---------- Ô nhập: bản sao nối với ô gốc ---------- */

    const listen = (target, type, handler) => {
      target.addEventListener(type, handler);
      state.cleanups.push(() => target.removeEventListener(type, handler));
    };

    // Kéo trạng thái ô gốc sang bản sao (trừ ô đang gõ)
    const syncProxy = ({ proxy, element, mode }) => {
      proxy.disabled = U.isDisabled(element);

      if (mode === 'checked') {
        proxy.checked = element.checked;
      } else if (mode === 'value') {
        if (shadow.activeElement !== proxy && proxy.value !== element.value) {
          proxy.value = element.value;
        }
      } else if (mode === 'button') {
        proxy.textContent = controlLabel(element) || proxy.textContent;
      }
    };

    const syncAllProxies = () => state.proxies.forEach(syncProxy);

    // Trang gốc cập nhật state không đồng bộ (React...): đồng bộ ở frame sau
    const afterAction = () => requestAnimationFrame(syncAllProxies);

    const register = (proxy, element, mode) => {
      const entry = { proxy, element, mode };

      proxy.setAttribute(
        'aria-label',
        element.getAttribute('aria-label') || element.placeholder || element.name || controlLabel(element)
      );

      state.proxies.push(entry);
      syncProxy(entry);

      listen(element, 'input', () => syncProxy(entry));
      listen(element, 'change', afterAction);

      return proxy;
    };

    // Enter ở ô text: gửi Enter cho ô gốc; trang không tự xử lý thì submit form
    const pressEnter = element => {
      const view = U.viewOf(element);

      const notHandled = element.dispatchEvent(new view.KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        bubbles: true,
        cancelable: true,
      }));

      if (notHandled && element.form) element.form.requestSubmit();

      afterAction();
    };

    const createProxy = (element, parent) => {
      const tag = element.tagName;
      const type = inputType(element);

      if (isButtonLike(element)) {
        const proxy = U.createElement('button', {
          attributes: { type: 'button', class: 'ctl' },
          text: controlLabel(element),
          parent,
        });

        proxy.addEventListener('click', () => {
          U.click(element);
          afterAction();
        });

        return register(proxy, element, 'button');
      }

      if (tag === 'SELECT') {
        const proxy = U.createElement('select', { attributes: { class: 'ctl' }, parent });

        [...element.options].forEach(option => {
          U.createElement('option', {
            attributes: { value: option.value },
            text: option.text,
            parent: proxy,
          });
        });

        proxy.addEventListener('change', () => {
          U.fill(element, proxy.value);
          afterAction();
        });

        return register(proxy, element, 'value');
      }

      if (tag === 'TEXTAREA') {
        const proxy = U.createElement('textarea', {
          attributes: { class: 'ctl', placeholder: element.placeholder || '' },
          parent,
        });

        proxy.addEventListener('input', () => U.fill(element, proxy.value));

        return register(proxy, element, 'value');
      }

      if (type === 'checkbox' || type === 'radio') {
        const proxy = U.createElement('input', { attributes: { type, class: 'ctl' }, parent });

        // Không tự đổi: bấm ô gốc rồi lấy trạng thái của nó
        proxy.addEventListener('click', event => {
          event.preventDefault();
          U.click(element);
          afterAction();
        });

        return register(proxy, element, 'checked');
      }

      if (type === 'file') {
        const proxy = U.createElement('button', {
          attributes: { type: 'button', class: 'ctl' },
          text: '📎 chọn file…',
          parent,
        });

        proxy.addEventListener('click', () => {
          U.click(element);
          afterAction();
        });

        return register(proxy, element, 'none');
      }

      // text, email, password, search, number, date, range, color...
      const attributes = { type, class: 'ctl', placeholder: element.placeholder || '' };

      ['min', 'max', 'step', 'maxlength', 'autocomplete', 'inputmode'].forEach(name => {
        if (element.hasAttribute(name)) attributes[name] = element.getAttribute(name);
      });

      const proxy = U.createElement('input', { attributes, parent });

      proxy.addEventListener('input', () => U.fill(element, proxy.value));

      proxy.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        pressEnter(element);
      });

      return register(proxy, element, 'value');
    };

    /* ---------- Vẽ ---------- */

    const renderTable = block => {
      const element = U.createElement('div', { attributes: { class: 'table' }, parent: target });
      if (block.gap) element.dataset.gap = block.gap;

      const cellTokens = block.rows.map(row => row.cells.map(cell => tokenize(cell.segs)));
      const widths = columnWidths(cellTokens);

      const cellLines = cellTokens.map(row =>
        widths.map((w, c) => wrapTokens(row[c] ?? [], w))
      );

      // Có ô xuống dòng: kẻ ngang giữa các hàng cho dễ đọc
      const multiline = cellLines.some(row => row.some(lines => lines.length > 1));

      const border = text => U.createElement('span', { attributes: { class: 'border' }, text, parent: element });

      const rule = (left, middle, right, fill) =>
        border(left + widths.map(w => fill.repeat(w + 2)).join(middle) + right + '\n');

      rule('┌', '┬', '┐', '─');

      block.rows.forEach((row, r) => {
        const height = Math.max(...cellLines[r].map(lines => lines.length));

        for (let k = 0; k < height; k++) {
          border('│');

          widths.forEach((w, c) => {
            const line = cellLines[r][c][k] ?? [];

            element.append(' ');

            const cell = row.header
              ? U.createElement('span', { attributes: { class: 'head' }, parent: element })
              : element;

            let used = 0;

            line.forEach((token, index) => {
              if (index) {
                cell.append(' ');
                used++;
              }

              if (token.control) {
                createProxy(token.control, cell).style.width = token.w + 'ch';
              } else if (token.href) {
                U.createElement('a', { attributes: { href: token.href }, text: token.t, parent: cell });
              } else {
                cell.append(token.t);
              }

              used += token.w;
            });

            element.append(' '.repeat(Math.max(0, w - used) + 1));
            border('│');
          });

          element.append('\n');
        }

        const next = block.rows[r + 1];

        if (next && row.header && !next.header) rule('╞', '╪', '╡', '═');
        else if (next && multiline) rule('├', '┼', '┤', '─');
      });

      rule('└', '┴', '┘', '─');
    };

    const renderBlock = block => {
      if (block.struct === 'open') {
        const kind = {
          box: 'box', quote: 'qt', notice: 'box notice', aside: 'box aside',
        }[block.frame] || 'box';

        const group = U.createElement('div', {
          attributes: { class: 'group ' + kind + (block.label ? ' labelled' : '') },
          parent: target,
        });

        if (block.label) {
          U.createElement('span', {
            attributes: { class: 'glabel' },
            text: (block.frame === 'notice' ? '! ' : '') + block.label,
            parent: group,
          });
        }

        targets.push(target);
        target = group;
        return;
      }

      if (block.struct === 'close') {
        target = targets.pop() ?? page;
        return;
      }

      if (block.struct === 'rule') {
        U.createElement('div', { attributes: { class: 'sep' }, parent: target });
        return;
      }

      if (block.kind === 'table') {
        renderTable(block);
        return;
      }

      const level = Number(/^h(\d)$/.exec(block.kind)?.[1] ?? 0);

      const element = U.createElement(block.kind === 'pre' ? 'pre' : 'div', {
        attributes: { class: level ? 'h h' + level : block.kind },
        parent: target,
      });

      if (block.gap && !level) element.dataset.gap = block.gap;

      if (level) {
        U.createElement('span', {
          attributes: { class: 'mark' },
          text: '#'.repeat(level) + ' ',
          parent: element,
        });
      }

      if (block.kind === 'li') {
        element.style.setProperty('--d', String(block.depth || 1));

        if (!block.marker) {
          element.classList.add('cont');
        } else if (block.marker === '-') {
          U.createElement('span', { attributes: { class: 'bullet' }, parent: element });
        } else {
          U.createElement('span', { attributes: { class: 'num' }, text: block.marker + ' ', parent: element });
        }
      }

      block.segs.forEach(seg => {
        if (seg.control) {
          createProxy(seg.control, element);
        } else if (seg.href) {
          U.createElement('a', { attributes: { href: seg.href }, text: seg.t, parent: element });
        } else {
          element.append(seg.t);
        }
      });
    };

    const updateMeta = () => {
      meta.textContent =
        state.lines + ' dòng · ' + state.links + ' link · ' + state.proxies.length + ' ô · ' +
        (state.scope === 'article' ? 'bài viết' : 'toàn trang');
    };

    const addBlocks = blocks => {
      blocks.forEach(block => {
        state.seen.add(blockKey(block));
        renderBlock(block);
      });

      state.lines += blocks.filter(block => !block.struct).length;
      state.links += blocks.reduce((n, b) => n + blockSegs(b).filter(s => s.href).length, 0);

      updateMeta();
    };

    /* ---------- Theo dõi trang gốc (kể cả shadow root, iframe) ---------- */

    const onMutate = async () => {
      if (state.mutationPending || state.closed || state.expanding) return;

      // Gom thay đổi trong MUTATION_MS rồi trích lại một lần
      // (throttle, không debounce: trang có quảng cáo/đồng hồ đổi liên tục
      // thì debounce sẽ không bao giờ chạy)
      state.mutationPending = true;
      await U.sleep(MUTATION_MS);
      state.mutationPending = false;

      if (!state.expanding) appendNew();
    };

    // MutationObserver không nhìn xuyên shadow root / iframe: theo dõi từng cái
    const observer = new MutationObserver(onMutate);

    const watch = node => {
      if (!node || state.watched.has(node)) return;

      state.watched.add(node);
      observer.observe(node, { childList: true, subtree: true });
    };

    const watchFrame = frame => {
      if (state.frames.has(frame)) return;

      state.frames.add(frame);
      listen(frame, 'load', onMutate);
    };

    const extractRoot = () => extract(state.root, { watch, watchFrame });

    const renderAppended = (blocks, text) => {
      resetTarget();
      U.createElement('div', { attributes: { class: 'new' }, text, parent: page });
      addBlocks(blocks);
    };

    // Nối các dòng chưa có vào cuối; label ghi nguồn (vd "tab: Giá")
    const appendNew = (label = '') => {
      if (state.closed || !state.root?.isConnected) return 0;

      const fresh = extractRoot().filter(block => {
        // Nội dung mới nối phẳng ở cuối, không dựng lại khung
        if (block.struct) return false;

        const key = blockKey(block);
        if (state.seen.has(key)) return false;
        state.seen.add(key);
        return true;
      });

      if (!fresh.length) return 0;

      if (state.expanding) state.captured.push(...fresh);

      renderAppended(fresh, '+ ' + fresh.length + ' dòng mới' + (label ? ' · ' + label : ''));

      // Trang dài ra, có thể đổi phần tử cuộn: dò lại lần sau
      state.scroller = null;
      state.waiting = false;
      state.waitToken++;

      if (!state.expanding) more.textContent = MORE_IDLE;

      return fresh.length;
    };

    /* ---------- Mở rộng: accordion, toggle, "xem thêm", tab ---------- */

    const clickAndCapture = async (element, label) => {
      more.textContent = '… mở: ' + label;
      U.click(element);
      await U.sleep(EXPAND_STEP_MS);
      return appendNew(label);
    };

    // Bấm lần lượt (mỗi lần nghỉ EXPAND_STEP_MS), nội dung mới nối vào cuối.
    // Accordion chỉ mở một mục mỗi lúc vẫn lấy đủ vì nối sau từng lần bấm.
    const expandAll = async () => {
      if (state.expanding || state.closed) return;

      state.expanding = true;

      const root = state.root;
      let opened = 0;
      let added = 0;

      try {
        // <details>: mở thẳng, không cần bấm
        U.$$('details:not([open])', root).forEach(details => {
          details.open = true;
          opened++;
          state.restore.push(() => { details.open = false; });
        });

        added += appendNew('details');

        // Accordion / toggle: aria-expanded="false"
        for (const toggle of U.$$('[aria-expanded="false"]', root)) {
          if (state.closed) return;

          if (
            !toggle.isConnected ||
            toggle.getAttribute('aria-expanded') !== 'false' ||
            isMenuLike(toggle) ||
            isHidden(toggle)
          ) continue;

          added += await clickAndCapture(toggle, 'mở: ' + (controlLabel(toggle) || 'mục'));
          opened++;

          if (toggle.getAttribute('aria-expanded') === 'true') {
            state.restore.push(() => {
              if (toggle.isConnected && toggle.getAttribute('aria-expanded') === 'true') toggle.click();
            });
          }
        }

        // Nút "xem thêm" / "read more" (không phải link chuyển trang)
        const moreButtons = U.$$(
          'button, [role="button"], a:not([href]), a[href="#"], a[href^="javascript:"]',
          root
        );

        for (const button of moreButtons) {
          if (state.closed) return;

          if (
            !button.isConnected ||
            isHidden(button) ||
            isMenuLike(button) ||
            !EXPAND_TEXT.test(controlLabel(button))
          ) continue;

          added += await clickAndCapture(button, controlLabel(button));
          opened++;
        }

        // Config expand (site.expand): bấm thêm các phần tử này
        for (const selector of site.expand) {
          let targets = [];
          try {
            targets = U.$$(selector, root);
          } catch {}

          for (const button of targets) {
            if (state.closed) return;
            if (!button.isConnected || isHidden(button)) continue;

            added += await clickAndCapture(button, 'mở: ' + (controlLabel(button) || selector));
            opened++;
          }
        }

        // Tab: bấm từng tab để tab tải nội dung, xong trả về tab đang chọn
        for (const tablist of U.$$('[role="tablist"]', root)) {
          const tabs = U.$$('[role="tab"]', tablist).filter(tab => !isHidden(tab));
          const selected = tabs.find(tab => tab.getAttribute('aria-selected') === 'true');

          for (const tab of tabs) {
            if (state.closed) return;
            if (tab === selected) continue;

            added += await clickAndCapture(tab, 'tab: ' + (controlLabel(tab) || 'tab'));
            opened++;
          }

          if (selected) {
            U.click(selected);
            await U.sleep(EXPAND_STEP_MS);
          }
        }
      } finally {
        state.expanding = false;
        const captured = state.captured;
        state.captured = [];

        if (!state.closed) {
          let message = 'không thấy mục nào cần mở rộng';

          if (opened) {
            // Đọc lại cả trang: nội dung vừa mở về đúng chỗ của nó
            const top = app.scrollTop;
            mount();

            // Accordion chỉ mở một mục mỗi lúc: mục đã tự đóng lại không còn trên trang,
            // giữ phần đã đọc được lúc nó mở, nối ở cuối
            const lost = captured.filter(block => !state.seen.has(blockKey(block)));
            if (lost.length) {
              renderAppended(lost, '+ ' + lost.length + ' dòng của mục đã tự đóng lại');
              updateMeta();
            }

            app.scrollTop = top;
            message = 'đã mở ' + opened + ' mục và đọc lại trang' +
              (lost.length ? ' · ' + lost.length + ' dòng của mục tự đóng nối ở cuối' : '') +
              (added ? '' : ' (không có nội dung mới)');
          }

          more.textContent = message;
          afterAction();
        }
      }
    };

    /* ---------- Cuộn trang gốc theo lớp phủ ---------- */

    const pageScroller = () =>
      state.scroller?.isConnected
        ? state.scroller
        : (state.scroller = findPageScroller());

    // Đẩy trang gốc xuống đáy để kích infinite scroll; đã ở đáy thì
    // kéo lên một đoạn rồi xuống lại để IntersectionObserver bắt lại
    const waitMore = async () => {
      if (state.waiting || state.expanding) return;

      state.waiting = true;
      const token = ++state.waitToken;
      more.textContent = MORE_WAIT;

      const scroller = pageScroller();
      const bottom = scroller.scrollHeight - scroller.clientHeight;

      if (scroller.scrollTop >= bottom - 2) {
        scroller.scrollTop = Math.max(0, bottom - 600);
        await U.sleep(150);
      }

      scroller.scrollTop = scroller.scrollHeight;

      await U.sleep(WAIT_MORE_MS);

      if (token === state.waitToken && state.waiting) {
        state.waiting = false;
        more.textContent = MORE_NONE;
      }
    };

    // Cuộn theo tỉ lệ, chỉ đi xuống; gần cuối lớp phủ thì đẩy xuống đáy
    const syncScroll = () => {
      state.syncFrame = 0;

      if (state.closed) return;

      const max = app.scrollHeight - app.clientHeight;
      const nearEnd = max <= 0 || max - app.scrollTop < app.clientHeight;

      if (nearEnd) {
        waitMore();
        return;
      }

      const scroller = pageScroller();
      const pageMax = scroller.scrollHeight - scroller.clientHeight;
      const target = Math.round(pageMax * app.scrollTop / max);

      if (target > scroller.scrollTop) scroller.scrollTop = target;
    };

    const scheduleSync = () => {
      if (!state.syncFrame) state.syncFrame = requestAnimationFrame(syncScroll);
    };

    // wheel: lớp phủ ngắn hơn màn hình thì không có sự kiện scroll
    const onWheel = event => {
      if (event.deltaY > 0) scheduleSync();
    };

    /* ---------- Mở theo phạm vi ---------- */

    const resetWatching = () => {
      observer.disconnect();
      state.watched.clear();
      state.frames = new WeakSet();
      state.cleanups.forEach(cleanup => cleanup());
      state.cleanups = [];
      state.proxies = [];
    };

    // Trích lại toàn bộ theo trạng thái hiện tại của trang (phím r)
    const mount = () => {
      if (state.expanding) return;

      resetWatching();

      state.root = state.scope === 'article' ? article : body;
      state.seen = new Set();
      state.lines = 0;
      state.links = 0;
      state.waiting = false;
      state.waitToken++;

      page.replaceChildren();
      resetTarget();

      U.createElement('div', {
        attributes: { class: 'title' },
        text: document.title || location.hostname,
        parent: page,
      });

      U.createElement('div', { attributes: { class: 'url' }, text: location.href, parent: page });

      watch(state.root);
      addBlocks(extractRoot());

      more.textContent = MORE_IDLE;

      scopeButton.hidden = !article;
      scopeButton.textContent =
        '[f] ' + (state.scope === 'article' ? 'toàn trang' : 'bài viết');

      app.scrollTop = 0;
    };

    const toggleScope = () => {
      if (!article || state.expanding) return;
      state.scope = state.scope === 'article' ? 'page' : 'article';
      mount();
    };

    // onSettings: lưu chung mọi trang + đổi màu lớp che
    const updateSettings = patch => {
      state.settings = Look.apply(app, Look.merge(state.settings, patch));
      tray.refreshLook();
      onSettings?.(state.settings);
    };

    const close = (reason = 'api') => {
      if (state.closed) return;
      state.closed = true;
      current = null;
      resetWatching();
      cancelAnimationFrame(state.syncFrame);
      window.removeEventListener('keydown', onKey, true);
      host.remove();

      // Đóng lại accordion / details đã mở bằng phím e
      state.restore.reverse().forEach(undo => {
        try {
          undo();
        } catch (error) {
          console.warn(error);
        }
      });

      [html.style.overflow, body.style.overflow] = prevOverflow;

      // Trả trang gốc về đúng chỗ lúc mở read mode
      savedScroll.forEach(({ element, top, left }) => {
        element.scrollTop = top;
        element.scrollLeft = left;
      });

      try {
        onClose(reason);
      } catch (error) {
        console.warn(error);
      }
    };

    const closeByUser = () => close('user');

    // Esc: đang mở bảng (giao diện / config) thì đóng bảng trước
    const onEscape = () => tray.closePanels() || closeByUser();

    // Phím của tray (t s / n p, actions) + phím read mode (read mode thắng khi trùng)
    const ACTIONS = {
      ...tray.keys,
      Escape: onEscape,
      j: () => app.scrollBy(0, 80),
      k: () => app.scrollBy(0, -80),
      g: () => app.scrollTo(0, 0),
      G: () => {
        app.scrollTo(0, app.scrollHeight);
        scheduleSync();
      },
      f: toggleScope,
      e: expandAll,
    };

    const typingTarget = event => {
      const target = event.composedPath()[0];

      return target?.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? '')
        ? target
        : null;
    };

    // Chặn phím tắt của trang chỉ với các phím read mode dùng
    function onKey(event) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      // Đang gõ trong ô: để phím đi vào ô, chỉ Esc để bỏ focus
      const typing = typingTarget(event);

      if (typing) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          typing.blur();
          app.focus({ preventScroll: true });
        }

        return;
      }

      const action = ACTIONS[event.key];
      if (!action) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      action();
    }

    app.addEventListener('scroll', scheduleSync, { passive: true });
    app.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKey, true);

    current = close;

    mount();

    // Khoá cuộn tay trang gốc sau khi mở xong (mở lỗi thì trang không bị khoá).
    // overflow:hidden vẫn cho cuộn bằng code nên syncScroll vẫn chạy.
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';

    // Focus lớp phủ để Space / mũi tên / PageDown cuộn nó, không cuộn trang gốc
    app.focus({ preventScroll: true });

    return true;
  } catch (error) {
    console.error('[readmode]', error);
    current?.('api');
    current = null;
    document.getElementById(HOST_ID)?.remove();
    return false;
  }
  };

  const close = () => {
    current?.('api');
  };

  const isOpen = () => !!current;

  return Object.freeze({ open, close, isOpen });
})();

