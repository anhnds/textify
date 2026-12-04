/* Page Cover — cơ chế chống chớp DÙNG CHUNG cho các extension có lớp phủ (xem docs/covering/).
 * Không phụ thuộc lớp phủ nào: extension khác dùng thì chép nguyên file.
 *
 *  1. document_start: chặn trình duyệt vẽ trang (<link rel=expect blocking=render>)
 *     -> Chrome giữ khung hình trang cũ.
 *  2. Hỏi background tab này có bật không (vài ms, vẫn đang chặn vẽ).
 *     Không bật: nhả ngay. Bật: che trang bằng màu nền lớp phủ.
 *  3. DOMContentLoaded (+ waitContent nếu lớp phủ cần nội dung trang): mở lớp phủ
 *     rồi mới nhả -> khung hình đầu tiên của trang mới đã là lớp phủ.
 *
 * Lớp phủ phải gắn vào <html> (không phải <body>): lớp che ẩn body bằng opacity.
 *
 * const pc = PageCover({
 *   id:          'readmode',                         // tiền tố id phần tử
 *   overlay:     { open(opts) -> bool, close(), isOpen() -> bool },
 *                                                    // opts = { theme, onClose(reason) }
 *   query:       async () => ({ enabled, theme }),   // hỏi background (lỗi -> undefined)
 *   background:  theme => màu CSS,                   // = màu nền lớp phủ
 *   onUserClose: () => void,                         // người dùng tự đóng -> tắt cờ tab
 *   applies:     () => bool,                         // trang này có dùng lớp phủ không
 *   waitContent: async () => void,                   // chờ thêm sau DOMContentLoaded
 * });
 * pc.sync() / pc.open(theme) / pc.close() / pc.reopen() / pc.cover(theme)
 */
(() => {
  'use strict';

  if (globalThis.PageCover) return;

  const SAFETY_MS = 10000;   // lỡ không mở được thì cũng không che mãi
  const root = document.documentElement;

  const domReady = () =>
    document.readyState !== 'loading'
      ? Promise.resolve()
      : new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));

  globalThis.PageCover = ({
    id,
    overlay,
    query,
    background,
    onUserClose = () => {},
    applies = () => true,
    waitContent = () => Promise.resolve(),
  }) => {
    const HOLD_ID = '__' + id + '_hold';
    const COVER_ID = '__' + id + '_cover';

    /* ---------- chặn vẽ ---------- */

    // link không có id nào khớp: chặn vẽ tới khi gỡ link, hoặc tự nhả khi parse xong
    // HTML (không bao giờ chặn mãi)
    const hold = () => {
      if (document.getElementById(HOLD_ID) || document.body) return;
      const link = document.createElement('link');
      link.id = HOLD_ID;
      link.rel = 'expect';
      link.href = '#__' + id + '_never';
      link.setAttribute('blocking', 'render');
      (document.head || root).appendChild(link);
    };

    const release = () => document.getElementById(HOLD_ID)?.remove();

    /* ---------- lớp che ---------- */

    let theme;

    // body opacity 0: phòng khi chặn vẽ tự nhả (parse xong) trước lúc lớp phủ mở
    const cover = (nextTheme = theme) => {
      theme = nextTheme;
      const bg = background(theme);
      let style = document.getElementById(COVER_ID);
      if (!style) {
        style = document.createElement('style');
        style.id = COVER_ID;
        (document.head || root).appendChild(style);
      }
      style.textContent =
        'html{background:' + bg + '!important;overflow:hidden!important}' +
        'body{opacity:0!important}' +
        'html::before{content:"";position:fixed;inset:0;z-index:2147483646;display:block;background:' + bg + '!important}';
    };

    const uncover = () => {
      release();
      document.getElementById(COVER_ID)?.remove();
    };

    hold();   // trước mọi await

    /* ---------- mở / đóng ---------- */

    let opening = false;

    // Mọi thứ cần đọc (cờ, theme) đã có trước: từ DOMContentLoaded tới overlay.open()
    // không chờ I/O nào (mỗi nhịp async là một cơ hội trình duyệt vẽ khung trống)
    const open = async nextTheme => {
      if (overlay.isOpen()) return true;
      if (!applies()) {
        uncover();
        return false;
      }
      if (opening) return true;
      opening = true;

      try {
        cover(nextTheme);
        await domReady();
        await waitContent();

        const ok = overlay.open({
          theme,
          onClose: reason => {
            uncover();
            if (reason === 'user') onUserClose();
          },
        });

        if (ok) release();
        else uncover();
        return ok;
      } finally {
        opening = false;
      }
    };

    const close = () => {
      overlay.close();
      uncover();
    };

    let enabled = false;   // lần hỏi gần nhất, để dùng đồng bộ (vd. lúc SPA bắt đầu chuyển trang)

    const ask = async () => {
      const state = await query();
      enabled = !!state?.enabled;
      return state;
    };

    // Đồng bộ với trạng thái tab: bật thì mở, tắt (hoặc không hỏi được) thì đóng
    const sync = async () => {
      const state = await ask();
      if (enabled) return open(state.theme);
      close();
      return false;
    };

    // SPA đã sang trang mới (không tải lại): đóng rồi che lại ngay trong cùng nhịp, mở lại
    const reopen = async () => {
      const state = await ask();
      if (!enabled) return false;
      overlay.close();          // onClose('api') gỡ che...
      cover(state.theme);       // ...che lại ngay, không lộ trang
      return open(state.theme);
    };

    // Back/forward lấy trang từ bfcache: content script không chạy lại
    window.addEventListener('pageshow', event => {
      if (event.persisted) sync();
    });

    setTimeout(() => {
      if (!overlay.isOpen()) uncover();
    }, SAFETY_MS);

    return {
      sync,
      open,
      close,
      reopen,
      cover,
      uncover,
      isEnabled: () => enabled,
      setEnabled: value => { enabled = !!value; },
    };
  };
})();
