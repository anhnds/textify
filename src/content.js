/* Textify — content script (document_start)
 * Config theo trang (src/sites.js, docs/textify/site-config.md): built-in + config người dùng
 * (chrome.storage.local "sites", sửa bằng bảng [s]) -> site. site.tray chọn lớp phủ:
 *  - 'youtube': YouTubeView (src/youtube.js) — /watch là trang chi tiết, còn lại là trang danh sách.
 *  - 'default': ReadMode (src/readmode.js) — đọc trang dạng chữ, thanh đầu / đáy vẽ từ site (src/tray.js).
 * Chống chớp: cơ chế chung PageCover (src/page-cover.js, xem docs/covering/).
 * Giao diện (theme / font / cỡ chữ): Look (src/look.js), một config trong chrome.storage.local cho mọi
 * trang / tab; đọc lúc tải trang (tab khác đang mở thì áp khi tải lại).
 * SPA:
 *  - YouTube: lớp phủ tự vẽ lại khi chuyển trang, không đóng. Lớp phủ chưa mở mà YouTube chuyển
 *    trang: che từ yt-navigate-start, mở ở yt-navigate-finish.
 *  - Trang khác: URL đổi (pushState / popstate) -> đóng, che, mở lại.
 */
(() => {
  'use strict';

  if (globalThis.__textifyContent) return;
  globalThis.__textifyContent = true;

  const SETTINGS_KEY = 'look';
  const SITES_KEY = 'sites';

  // Config trang: built-in ngay (đồng bộ), gộp config người dùng khi đọc xong storage
  let userSites = {};
  let site = Sites.resolve(location.href);

  const isYouTube = () => site.tray === 'youtube';
  const overlayFor = () => (isYouTube() ? YouTubeView : ReadMode);
  let active = null;   // lớp phủ đang mở (đóng đúng cái đã mở dù site đổi)

  // Readmode: chờ trang SPA vẽ nội dung trước khi trích (tối đa READY_MS)
  const READY_MS = 2500;
  const READY_TEXT = 200;

  const send = message => {
    try {
      return chrome.runtime.sendMessage(message).catch(() => undefined);
    } catch {
      return Promise.resolve(undefined);   // extension vừa reload
    }
  };

  // MỘT config cho mọi trang, mọi tab: chrome.storage.local, đọc mỗi lần tải trang.
  // Không đọc localStorage của trang (mỗi site một bản -> YouTube một màu, trang khác một màu).
  // Đọc luôn config trang người dùng (cùng một lần get) và giải lại site theo URL hiện tại
  const getSettings = async () => {
    try {
      const stored = await chrome.storage.local.get([SETTINGS_KEY, SITES_KEY]);
      userSites = stored[SITES_KEY] && typeof stored[SITES_KEY] === 'object' ? stored[SITES_KEY] : {};
      site = Sites.resolve(location.href, userSites);
      return Look.normalize(stored[SETTINGS_KEY]);
    } catch {
      site = Sites.resolve(location.href, userSites);
      return Look.normalize();
    }
  };

  // Bảng [s]: lưu / xoá config người dùng của trang này rồi mở lại lớp phủ với config mới
  const saveSite = async config => {
    const key = site.userKey || site.key;
    const next = { ...userSites };
    if (config) next[key] = config;
    else delete next[key];
    try {
      await chrome.storage.local.set({ [SITES_KEY]: next });
    } catch {
      return;   // extension vừa reload
    }
    userSites = next;
    pc.reopen();
  };

  const saveSettings = settings => {
    try {
      chrome.storage.local.set({ [SETTINGS_KEY]: settings }).catch(() => undefined);
    } catch {}
  };

  const waitContent = () => new Promise(resolve => {
    if (isYouTube()) return resolve();   // YouTubeView tự chờ YouTube dựng trang

    // site.ready: chờ selector đó; không có thì chờ trang có chữ
    const ready = site.ready
      ? () => !!Sites.find(site.ready)
      : () => (document.body?.innerText || '').trim().length >= READY_TEXT;

    if (ready()) return resolve();

    const timer = setTimeout(done, READY_MS);
    const observer = new MutationObserver(() => ready() && done());

    function done() {
      clearTimeout(timer);
      observer.disconnect();
      resolve();
    }

    observer.observe(document.documentElement, { childList: true, subtree: true });
  });

  let pc;

  // Đổi giao diện: màu lớp che theo theme mới, lưu chung cho mọi trang
  const onSettings = settings => {
    pc.cover(settings);
    saveSettings(settings);
  };

  // PageCover gọi cài đặt là "theme": hỏi background lúc document_start, lớp che dùng màu nền của nó
  pc = PageCover({
    id: 'textify',
    overlay: {
      open: ({ theme, onClose }) => {
        active = overlayFor();
        return active.open({ settings: theme, site, onClose, onSettings, onSite: saveSite });
      },
      close: () => active?.close(),
      isOpen: () => !!active?.isOpen(),
    },
    // cờ tab + cài đặt (+ config trang) đọc song song
    query: async () => {
      const [state, settings] = await Promise.all([send({ type: 'textify:query' }), getSettings()]);
      return state && { enabled: state.enabled, theme: settings };
    },
    background: settings => Look.bg(settings),
    onUserClose: () => send({ type: 'textify:set', enabled: false }),
    waitContent,
  });

  /* ---------- SPA đổi URL (trang không phải YouTube) ---------- */

  const pageKey = url => {
    const u = new URL(url);
    return u.origin + u.pathname + u.search;   // đổi #hash không tính là trang mới
  };

  let lastUrl = location.href;

  const onUrlChange = () => {
    if (isYouTube()) return;
    if (pageKey(location.href) === pageKey(lastUrl)) return;
    lastUrl = location.href;
    pc.reopen();
  };

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    switch (message?.type) {
      case 'textify:ping':
        reply({ ok: true });
        return false;

      case 'textify:open':
        pc.setEnabled(true);
        getSettings().then(pc.open).then(ok => reply({ ok }));
        return true;

      case 'textify:close':
        pc.setEnabled(false);
        pc.close();
        reply({ ok: true });
        return false;

      case 'textify:navigated':
        onUrlChange();
        return false;

      default:
        return false;
    }
  });

  // YouTube (yt-navigate-* chỉ có trên YouTube): tab đang bật mà lớp phủ chưa mở thì che ngay khi
  // YouTube bắt đầu chuyển trang, mở khi xong
  document.addEventListener('yt-navigate-start', () => {
    if (isYouTube() && pc.isEnabled() && !active?.isOpen()) pc.cover();
  });

  document.addEventListener('yt-navigate-finish', () => {
    if (isYouTube() && !active?.isOpen()) pc.sync();
  });

  window.addEventListener('popstate', onUrlChange);

  // Trang mới tải trong tab đang bật -> mở luôn
  pc.sync();
})();
