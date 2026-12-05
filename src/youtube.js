/* Textify — lớp phủ YouTube.
 * Lớp phủ che trang YouTube, hai kiểu trang:
 *  - Chi tiết (/watch): bên trái playlist (click để chuyển video), bên phải panel bản chép
 *    lời — bật/tắt bằng nút trên header (lưu sessionStorage theo tab, mặc định tắt; tắt thì
 *    không lấy bản chép lời). Nút Copy nằm trong panel, chỉ hiện khi video có nút
 *    "Hiện bản chép lời". Không tự copy vào clipboard.
 *  - Danh sách (mọi trang khác: trang chủ, kết quả tìm kiếm, kênh, playlist...): danh sách
 *    video dạng chữ, click để mở; cuộn xuống tự tải thêm.
 * Cả hai: thanh "đang phát" (điều khiển trình phát YouTube bị che: watch -> trình phát chính,
 * trang khác -> miniplayer), thanh search YouTube ở đáy; đầu trang kiểu readmode, [t] giao diện mở bảng
 * theme / font / cỡ chữ (src/look.js — phải nạp trước file này). Thanh đầu luôn một dòng,
 * thu gọn như thanh của read mode (Tray.fit trong src/tray.js — cũng nạp trước).
 *
 * API: YouTubeView.open({ settings, onClose(reason), onSettings(settings) }) / close() / isOpen()
 *   settings: cài đặt giao diện (content.js đọc chrome.storage.local, lưu lại qua onSettings)
 *   reason: 'user' (Esc / [esc] thoát) | 'api'
 */
(() => {
  'use strict';

  if (globalThis.YouTubeView) return;

  /* ===== toolkit subset ===== */

  const $ = (selector, root = document) =>
    root.querySelector(selector);

  const $$ = (selector, root = document) =>
    [...root.querySelectorAll(selector)];

  const isDisabled = element =>
    !element ||
    element.disabled ||
    element.getAttribute('aria-disabled') === 'true';

  const click = element => {
    if (!element || isDisabled(element)) return false;
    element.click();
    return true;
  };

  // Không bao giờ reject: trả kết quả nghiệp vụ để nơi gọi tự hiện thông báo,
  // không đẩy lỗi ra console.
  //   { ok: true, value } | { ok: false, reason: 'timeout' | 'aborted' | 'error', message? }
  const waitUntil = (predicate, { timeout = 10000, signal } = {}) =>
    new Promise(resolve => {
      const start = performance.now();
      const tick = now => {
        if (signal?.aborted) return resolve({ ok: false, reason: 'aborted' });
        let value;
        try {
          value = predicate();
        } catch (error) {
          return resolve({ ok: false, reason: 'error', message: String(error?.message || error) });
        }
        if (value) return resolve({ ok: true, value });
        if (now - start >= timeout) return resolve({ ok: false, reason: 'timeout' });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

  const copyText = async text => {
    try {
      await navigator.clipboard.writeText(String(text));
      return true;
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = String(text);
      textarea.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(textarea);
      textarea.select();
      const success = document.execCommand('copy');
      textarea.remove();
      return success;
    }
  };

  const createElement = (
    tag,
    { attributes = {}, styles = {}, text = '', parent = document.body } = {}
  ) => {
    const element = document.createElement(tag);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    Object.assign(element.style, styles);
    if (text) element.textContent = text;
    parent.appendChild(element);
    return element;
  };

  /* ===== config ===== */

  const COVER_ID = '__bm_cover';
  const TRANSCRIPT_SECTION = 'ytd-video-description-transcript-section-renderer';
  const BUTTON_SELECTOR = '#button-container #primary-button button';
  const TRANSCRIPT_LABEL = /transcript|chép lời/i;
  // Panel bản chép lời: YouTube có hai kiểu (đang chuyển dần sang kiểu mới, người dùng có thể
  // gặp kiểu nào cũng được) -> đọc từng đoạn theo selector, không dùng innerText (innerText của
  // panel mới lẫn ô "Search transcript" và mốc lặp hai lần "0:13" / "13 seconds").
  // Mỗi kiểu: panel chứa các tiêu đề chương (chapter) xen giữa các đoạn (segment), theo thứ tự.
  const TRANSCRIPT_PANELS = [
    {
      // kiểu mới (view-model). Panel hiện ra không có target-id; panel có
      // target-id="PAmodern_transcript_view" là bản ẩn chỉ có spinner.
      panel: 'ytd-engagement-panel-section-list-renderer:has(yt-section-list-renderer[data-target-id="PAmodern_transcript_view"])',
      chapter: 'yt-item-section-renderer #header h3.ytwTimelineChapterViewModelTitle',
      segment: 'transcript-segment-view-model',
      time: '.ytwTranscriptSegmentViewModelTimestamp',
      text: 'span.ytAttributedStringHost',
    },
    {
      // kiểu cũ
      panel: 'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"]',
      chapter: 'ytd-transcript-section-header-renderer',
      segment: 'ytd-transcript-segment-renderer',
      time: '.segment-timestamp',
      text: '.segment-text',
    },
  ];
  const PLAYLIST = 'ytd-playlist-panel-renderer#playlist';
  const PLAYLIST_ITEM = 'ytd-playlist-panel-video-renderer';

  // Trang danh sách: các kiểu ô video / playlist / kênh của YouTube (cũ + mới)
  const FEED_ITEM = [
    'ytd-rich-item-renderer',
    'ytd-video-renderer',
    'ytd-grid-video-renderer',
    'ytd-compact-video-renderer',
    'ytd-playlist-video-renderer',
    'ytd-playlist-renderer',
    'ytd-radio-renderer',
    'ytd-channel-renderer',
    'ytd-reel-item-renderer',
    'yt-lockup-view-model',
    'ytm-shorts-lockup-view-model',
  ].join(',');
  const FEED_LINK = /^\/(watch\?|shorts\/|playlist\?|@|channel\/)/;
  const FEED_MORE = 'ytd-continuation-item-renderer';

  // Miniplayer: rời /watch (về trang chủ...) mà video vẫn phát trong khung nhỏ của YouTube.
  // Selector theo DOM thật (miniplayer.html): đừng thêm selector theo aria-label — trình phát có
  // nhiều nút "Mở rộng" / "Đóng" khác (vd. ytp-expand-right-bottom-section-button).
  const MINI = {
    root: 'ytd-miniplayer',
    visible: 'ytdMiniplayerComponentVisible',
    title: ['ytd-miniplayer .ytdMiniplayerInfoBarTitle'],
    subtitle: ['ytd-miniplayer .ytdMiniplayerInfoBarSubtitle'],   // tên playlist (không có tên kênh)
    expand: 'ytd-miniplayer .ytp-miniplayer-expand-watch-page-button',
    close: 'ytd-miniplayer .ytp-miniplayer-close-button',
    prev: 'ytd-miniplayer .ytp-miniplayer-controls .ytp-prev-button',
    next: 'ytd-miniplayer .ytp-miniplayer-controls .ytp-next-button',
    player: '#movie_player video, video.html5-main-video',
  };
  // Trình phát chính ở trang /watch (bị lớp phủ che). Chỉ lấy nút trong .ytp-chrome-controls:
  // #movie_player còn chứa bộ nút của miniplayer (.ytp-miniplayer-controls) trùng class.
  const WATCH = {
    video: '#movie_player video.html5-main-video, #movie_player video',
    prev: '#movie_player .ytp-chrome-controls .ytp-prev-button',
    next: '#movie_player .ytp-chrome-controls .ytp-next-button',
    channel: 'ytd-watch-metadata ytd-channel-name a, ytd-watch-metadata #owner #channel-name a',
  };
  // Dùng cho cả hai trang (trình phát vẫn là #movie_player, chỉ bị chuyển vào ytd-miniplayer).
  // Quảng cáo: chỉ gắn nhãn [QC]. Không có nút bỏ qua: YouTube bỏ qua click do script tạo ra
  // (isTrusted = false) trên nút Skip, nên không bấm hộ được.
  const AD_SHOWING = '#movie_player.ad-showing';
  const MUTE = '#movie_player .ytp-mute-button';
  const SEEK_STEP = 10;   // giây, phím j / l
  const PLAYER_POLL = 500;

  const PAGE_TIMEOUT = 10000;   // chờ YouTube dựng xong trang video (lần tải đầu có thể chậm)
  const BUTTON_TIMEOUT = 6000;  // chờ nút "Hiện bản chép lời" xuất hiện
  const PANEL_TIMEOUT = 10000;  // chờ panel bản chép lời có nội dung
  const STABLE_MS = 400;        // nội dung đứng yên bao lâu thì coi là tải xong
  const FEED_DEBOUNCE = 300;    // gom các lần YouTube thêm ô video rồi mới vẽ lại danh sách

  /* ===== giao diện: theme / font / cỡ chữ ở src/look.js (Look) ===== */

  // Panel bản chép lời bật/tắt: theo tab (sessionStorage), mặc định tắt
  const TRANSCRIPT_KEY = 'textify.transcript';

  const loadTranscriptFlag = () => {
    try {
      return sessionStorage.getItem(TRANSCRIPT_KEY) === '1';
    } catch {
      return false;
    }
  };

  const saveTranscriptFlag = on => {
    try {
      sessionStorage.setItem(TRANSCRIPT_KEY, on ? '1' : '0');
    } catch {}
  };

  const C = '#' + COVER_ID;
  const CSS = [
    C + '{position:fixed;inset:0;z-index:2147483647;background:var(--bg);color:var(--fg);font-family:var(--font);font-size:var(--size);line-height:1.5;display:flex;flex-direction:column}',
    C + ' *{box-sizing:border-box;font-family:inherit}',
    C + ' [hidden]{display:none !important}',
    C + ' button{padding:6px 12px;font-size:13px;cursor:pointer;background:var(--surface);color:var(--fg);border:1px solid var(--border);border-radius:4px;line-height:1.3}',
    C + ' button:hover:not(:disabled){border-color:var(--muted)}',
    C + ' button:disabled{opacity:.5;cursor:default}',
    C + ' button.is-icon{padding:6px 9px}',
    C + ' a{color:inherit;text-decoration:none}',
    // đầu trang
    // đầu trang: giống thanh của readmode ($ read ... [t] giao diện [esc] thoát)
    C + ' .sc-head{display:flex;align-items:center;gap:6px 12px;padding:8px 16px;border-bottom:1px solid var(--border);position:relative;color:var(--muted);font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
    C + ' .sc-prompt{color:var(--accent);font-weight:bold}',
    C + ' .sc-title{flex:1;color:var(--fg)}',   // co / cắt "…": .tx-title của Tray.fitCss
    C + ' .sc-head > button{all:unset;cursor:pointer;color:var(--fg);padding:2px 8px;border:1px solid var(--border);border-radius:4px;font:inherit}',
    C + ' .sc-head > button:hover{border-color:var(--muted)}',
    // thân
    C + ' .sc-body{flex:1;display:flex;min-height:0}',
    C + ' .sc-detail{flex:1;display:flex;min-width:0}',
    C + ' .sc-list{width:360px;flex:none;overflow:auto;border-right:1px solid var(--border);padding:8px 0}',
    C + ' .sc-list-head{padding:4px 12px 8px;color:var(--muted);font-size:.86em}',
    C + ' .sc-item{display:flex;gap:8px;padding:6px 12px;color:var(--fg);opacity:.8;font-size:.93em;line-height:1.4}',
    C + ' .sc-item:hover{background:var(--surface);opacity:1}',
    C + ' .sc-item.is-current{background:color-mix(in srgb,var(--accent) 22%,var(--bg));opacity:1}',
    C + ' .sc-idx{width:26px;flex:none;text-align:right;color:var(--muted)}',
    C + ' .sc-name{flex:1;min-width:0}',
    C + ' .sc-dur{flex:none;color:var(--muted)}',
    C + ' .sc-detail.no-transcript .sc-list{flex:1;width:auto;border-right:0}',
    C + ' .sc-transcript{flex:1;min-width:0;display:flex;flex-direction:column}',
    C + ' .sc-tbar{display:flex;align-items:center;gap:8px;padding:8px 16px 8px 24px;border-bottom:1px solid var(--border);color:var(--muted);font-size:.86em}',
    C + ' .sc-tbar span{flex:1}',
    C + ' .sc-output{flex:1;min-width:0;overflow:auto;padding:16px 24px;white-space:pre-wrap;user-select:text;position:relative}',
    // bản chép lời dạng từng đoạn (đồng bộ với trình phát)
    C + ' .sc-output.is-segments{white-space:normal;padding:12px 16px}',
    C + ' .sc-seg{display:flex;gap:12px;padding:3px 8px;border-radius:4px;cursor:pointer}',
    C + ' .sc-seg:hover{background:var(--surface)}',
    C + ' .sc-seg.is-active{background:color-mix(in srgb,var(--accent) 22%,var(--bg))}',
    C + ' .sc-seg-time{flex:none;min-width:5ch;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}',
    C + ' .sc-seg-text{flex:1;min-width:0}',
    C + ' .sc-chap{margin:18px 8px 6px;color:var(--accent);font-weight:bold;cursor:pointer}',
    C + ' .sc-chap:first-child{margin-top:4px}',
    C + ' .sc-chap:hover{text-decoration:underline}',
    C + ' .sc-hint{display:none;flex:1;padding:16px 24px;color:var(--muted)}',
    C + ' .sc-list[hidden] ~ .sc-transcript[hidden] ~ .sc-hint{display:block}',
    C + ' .sc-head button.is-active{border-color:var(--accent);color:var(--accent)}',
    C + ' .is-status{color:var(--muted)}',
    // trang danh sách
    C + ' .sc-feed{flex:1;overflow:auto;padding:12px 0 24px}',
    C + ' .sc-feed-inner{max-width:960px;margin:0 auto;padding:0 16px}',
    C + ' .sc-feed-head{color:var(--muted);font-size:.86em;padding:4px 12px 10px}',
    C + ' .sc-row{display:flex;gap:12px;padding:8px 12px;border-radius:4px}',
    C + ' .sc-row:hover,' + C + ' .sc-row:focus{background:var(--surface);outline:none}',
    C + ' .sc-row-main{flex:1;min-width:0}',
    C + ' .sc-row-title{color:var(--fg)}',
    C + ' .sc-row:hover .sc-row-title{color:var(--accent)}',
    C + ' .sc-row-meta{color:var(--muted);font-size:.86em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    C + ' .sc-kind{color:var(--accent);margin-right:6px}',
    C + ' .sc-more{display:block;margin:12px auto 0}',
    C + ' .sc-feed-status{padding:12px;color:var(--muted)}',
    // thanh search ở đáy
    C + ' .sc-player{display:flex;align-items:center;gap:10px;padding:8px 16px;border-top:1px solid var(--border);background:var(--surface);position:relative}',
    C + ' .sc-player-info{flex:1;min-width:0;cursor:pointer}',
    C + ' .sc-player.is-watch .sc-player-info{cursor:default}',
    C + ' .sc-player-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    C + ' .sc-player:not(.is-watch) .sc-player-info:hover .sc-player-title{color:var(--accent)}',
    C + ' .sc-player-meta{color:var(--muted);font-size:.86em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    // thanh tiến độ: vùng bấm cao 10px (để tua), vạch hiện 2px ở mép trên
    C + ' .sc-player-track{position:absolute;left:0;right:0;top:-5px;height:10px;cursor:pointer}',
    C + ' .sc-player.is-ad .sc-player-track{cursor:default}',
    C + ' .sc-player-track::before{content:"";position:absolute;left:0;right:0;top:4px;height:2px;background:var(--border)}',
    C + ' .sc-player-track:hover::before{height:4px;top:3px}',
    C + ' .sc-player-bar{position:absolute;left:0;top:4px;height:2px;background:var(--accent);width:0}',
    C + ' .sc-player-track:hover .sc-player-bar{height:4px;top:3px}',
    C + ' .sc-player-tag{color:var(--accent);margin-right:6px}',
    C + ' .sc-foot{display:flex;gap:8px;padding:10px 16px;border-top:1px solid var(--border)}',
    C + ' .sc-search{flex:1;min-width:0;padding:7px 12px;font-size:.93em;background:var(--surface);color:var(--fg);border:1px solid var(--border);border-radius:4px;outline:none}',
    C + ' .sc-search:focus{border-color:var(--accent)}',
    C + ' .sc-search::placeholder{color:var(--muted)}',
  ].join('\n') + '\n' + Look.css(C) + '\n' + Tray.fitCss(C);   // bảng giao diện, thanh đầu một dòng

  /* ===== đọc trang YouTube ===== */

  const clean = value => (value || '').replace(/\s+/g, ' ').trim();

  const isWatchPage = () => location.pathname === '/watch';

  const videoIdOf = href => {
    try {
      return new URL(href, location.origin).searchParams.get('v');
    } catch {
      return null;
    }
  };

  const currentVideoId = () => videoIdOf(location.href);

  // URL có ?list= -> trang có playlist (biết trước khi YouTube vẽ panel playlist)
  const hasPlaylistParam = () => new URL(location.href).searchParams.has('list');

  const pageVideoId = () => $('ytd-watch-flexy')?.getAttribute('video-id');

  const videoTitle = () =>
    clean($('ytd-watch-metadata h1')?.textContent) ||
    document.title.replace(/ - YouTube$/, '');

  const labelOf = element =>
    clean((element.textContent || '') + ' ' + (element.getAttribute('aria-label') || ''));

  // Nút "Hiện bản chép lời": video không có bản chép lời thì không có nút này
  const findTranscriptButton = () => {
    const inSection = $$(TRANSCRIPT_SECTION)
      .filter(section => !section.hidden)
      .map(section => $('button', section))
      .find(button => button && !isDisabled(button));

    if (inSection) return inSection;

    return $$(BUTTON_SELECTOR)
      .find(button => !isDisabled(button) && TRANSCRIPT_LABEL.test(labelOf(button))) || null;
  };

  // "1:56:13" / "0:13" -> giây; sai định dạng -> null
  const parseTimestamp = value => {
    const parts = clean(value).split(':');
    if (parts.length < 2 || parts.length > 3 || !parts.every(part => /^\d+$/.test(part))) return null;
    return parts.reduce((total, part) => total * 60 + Number(part), 0);
  };

  // Các đoạn của một panel: [{ seconds, time, text, chapter }] theo thứ tự trên trang.
  // seconds: mốc bắt đầu (YouTube không cho mốc kết thúc -> lấy mốc của đoạn sau).
  const segmentsOf = (panel, kind) => {
    const segments = [];
    let chapter = '';
    for (const element of $$(kind.chapter + ',' + kind.segment, panel)) {
      if (element.matches(kind.chapter)) {
        chapter = clean(element.textContent);
        continue;
      }
      const time = clean($(kind.time, element)?.textContent);
      const text = clean($(kind.text, element)?.textContent);
      if (text) segments.push({ seconds: parseTimestamp(time), time, text, chapter });
    }
    return segments;
  };

  // { found: có panel không, segments } — panel đầu tiên (mới trước, cũ sau) có đoạn
  const readSegments = () => {
    let found = false;
    for (const kind of TRANSCRIPT_PANELS) {
      for (const panel of $$(kind.panel)) {
        found = true;
        const segments = segmentsOf(panel, kind);
        if (segments.length) return { found, segments };
      }
    }
    return { found, segments: [] };
  };

  // Chữ để hiện / copy: mỗi đoạn một dòng "0:13 câu…"; tiêu đề chương một dòng riêng,
  // có dòng trống phía trước
  const formatSegments = segments => {
    const lines = [];
    let chapter = '';
    for (const segment of segments) {
      if (segment.chapter && segment.chapter !== chapter) {
        chapter = segment.chapter;
        if (lines.length) lines.push('');
        lines.push(chapter);
      }
      lines.push(segment.time ? segment.time + ' ' + segment.text : segment.text);
    }
    return lines.join('\n');
  };

  // { found: có phần tử panel không, text }
  const readPanel = () => {
    const { found, segments } = readSegments();
    return { found, text: formatSegments(segments) };
  };

  // Trạng thái cuối cùng của panel khi hết giờ -> thông báo chính xác cho người dùng
  const PANEL_STATE_MESSAGE = {
    'no-panel': 'Đã bấm "Hiện bản chép lời" nhưng không thấy panel bản chép lời trên trang (selector không khớp).',
    empty: 'Panel bản chép lời đã mở nhưng vẫn trống — YouTube chưa tải xong nội dung.',
    stale: 'Panel vẫn đang hiện bản chép lời của video trước — YouTube chưa cập nhật cho video này.',
    changing: 'Bản chép lời vẫn đang tải dần, chưa ổn định.',
  };

  // Chờ panel có nội dung mới (khác bản của video trước) và đứng yên STABLE_MS.
  // Trả { ok, value } hoặc { ok: false, reason, state } (state: khoá của PANEL_STATE_MESSAGE)
  const waitTranscript = async (stale, signal) => {
    let last = '';
    let since = 0;
    let state = 'no-panel';

    const outcome = await waitUntil(() => {
      const { found, text } = readPanel();
      if (!found) { state = 'no-panel'; last = ''; return false; }
      if (!text) { state = 'empty'; last = ''; return false; }
      if (text === stale) { state = 'stale'; last = ''; return false; }

      const now = performance.now();
      if (text !== last) {
        state = 'changing';
        last = text;
        since = now;
        return false;
      }
      return now - since >= STABLE_MS ? text : false;
    }, { timeout: PANEL_TIMEOUT, signal });

    return outcome.ok ? outcome : { ...outcome, state };
  };

  const readPlaylist = () => {
    const panel = $$(PLAYLIST).find(element => $(PLAYLIST_ITEM, element));
    if (!panel) return null;

    const seen = new Set();
    const items = $$(PLAYLIST_ITEM, panel)
      .map(item => {
        const link = $('a#wc-endpoint', item);
        const href = link?.getAttribute('href');
        if (!href || seen.has(href)) return null;
        seen.add(href);

        const titleEl = $('#video-title', item);
        const url = new URL(href, location.origin);

        return {
          link,
          href: url.href,
          videoId: url.searchParams.get('v'),
          index: url.searchParams.get('index') || clean($('#index', item)?.textContent),
          title: clean(titleEl?.getAttribute('title') || titleEl?.textContent),
          duration: clean($('.ytBadgeShapeText', item)?.textContent),
        };
      })
      .filter(Boolean);

    const name = clean($('.title', panel)?.textContent || $('h3', panel)?.textContent);

    return items.length ? { name, items } : null;
  };

  /* ===== đọc trang danh sách (mọi trang không phải /watch) ===== */

  // YouTube giữ trang cũ trong ytd-page-manager nhưng ẩn đi ([hidden]): chỉ lấy phần đang hiện
  const isLive = element => !element.closest('[hidden]');

  const textOf = (root, selectors) => {
    for (const selector of selectors) {
      for (const element of $$(selector, root)) {
        const text = clean(element.getAttribute('title') || element.textContent);
        if (text) return text;
      }
    }
    return '';
  };

  const kindOf = path =>
    path.startsWith('/shorts/') ? 'Shorts'
      : path.startsWith('/playlist') ? 'Playlist'
        : path.startsWith('/@') || path.startsWith('/channel/') ? 'Kênh'
          : '';

  const DURATION = /^(\d+:)?\d+:\d\d$|^(LIVE|TRỰC TIẾP|SHORTS)$/i;

  const readFeedItem = item => {
    const titleEl = $('#video-title, a#video-title-link, h3, [class*="metadata"] [class*="title"], #title, #channel-title', item);
    const link =
      titleEl?.closest('a[href]') ||
      $('a#video-title, a#video-title-link, a#main-link, a[href*="/watch?"], a[href^="/shorts/"], a[href^="/playlist?"], a[href^="/@"]', item);
    const href = link?.getAttribute('href');
    if (!href || !FEED_LINK.test(href)) return null;

    const title = clean(titleEl?.getAttribute('title') || titleEl?.textContent) || clean(link.getAttribute('title'));
    if (!title) return null;

    const url = new URL(href, location.origin);

    const channel = textOf(item, ['ytd-channel-name #text', '#channel-name #text', '[class*="metadata"] a[href^="/@"]']);

    const meta = [];
    $$('#metadata-line span, .inline-metadata-item, [class*="metadata-row"] > span, [class*="metadata-text"], #video-count-text, #subscribers', item)
      .forEach(element => {
        const text = clean(element.textContent);
        if (text && /[\p{L}\p{N}]/u.test(text) && text !== title && text !== channel && !meta.includes(text) && !meta.some(m => m.includes(text))) meta.push(text);
      });

    const duration = $$('[class*="BadgeShapeText"], [class*="badge-shape"] [class*="text"], #time-status #text, ytd-thumbnail-overlay-time-status-renderer', item)
      .map(element => clean(element.textContent))
      .find(text => DURATION.test(text)) || '';

    return {
      link,
      href: url.href,
      path: url.pathname,
      videoId: url.searchParams.get('v') || (url.pathname.match(/^\/shorts\/([^/?]+)/) || [])[1] || null,
      kind: kindOf(url.pathname),
      title,
      meta: [channel, ...meta].filter(Boolean).slice(0, 4).join(' · '),
      duration,
    };
  };

  const readFeed = () => {
    const seen = new Set();
    const items = [];
    for (const element of $$(FEED_ITEM)) {
      if (!isLive(element)) continue;
      const item = readFeedItem(element);
      if (!item || seen.has(item.href)) continue;
      seen.add(item.href);
      items.push(item);
    }
    return items;
  };

  const pageTitle = () => {
    const title = document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '');
    return title && title !== 'YouTube' ? title : 'YouTube — Trang chủ';
  };

  const searchQuery = () => new URL(location.href).searchParams.get('search_query') || '';

  // YouTube tải thêm khi ô "continuation" lọt vào khung nhìn: cuộn trang gốc (đang ẩn) tới đó
  const loadMoreFeed = () => {
    const more = $$(FEED_MORE).find(isLive);
    if (!more) return false;
    more.scrollIntoView({ block: 'end' });
    return true;
  };

  /* ===== UI ===== */

  let ui = null;
  let options = {};
  let settings = Look.normalize();
  let controller = null;
  let result = '';
  let lastResult = '';
  let loadedVideoId = null;
  let transcriptOn = loadTranscriptFlag();
  let pageReadyFor = null;    // video đã dựng xong trang (playlist, tiêu đề)
  let transcriptFor = null;   // video đã (đang) lấy bản chép lời

  const button = (parent, text, attributes = {}) =>
    createElement('button', { parent, text, attributes: { type: 'button', ...attributes } });

  // nút thu gọn được: [t] giao diện -> [t] khi thanh hẹp (Tray.setLabel)
  const labelled = (parent, key, label, attributes = {}) => {
    const element = button(parent, '', attributes);
    Tray.setLabel(element, key, label);
    return element;
  };

  const buildUI = () => {
    $('#' + COVER_ID)?.remove();

    // gắn vào <html> (không phải <body>): extension che trang bằng body{opacity:0}
    const cover = createElement('div', { parent: document.documentElement, attributes: { id: COVER_ID } });
    createElement('style', { parent: cover, text: CSS });

    const head = createElement('div', { parent: cover, attributes: { class: 'sc-head' } });
    createElement('span', { parent: head, attributes: { class: 'sc-prompt' }, text: '$ ytb' });
    // data-fold: thứ tự gấp vào menu […] khi thanh quá hẹp (số nhỏ gấp trước); [esc] không gấp
    const backBtn = labelled(head, '←', 'lùi', { title: 'Quay lại trang trước', 'data-fold': '41' });
    const homeBtn = labelled(head, '⌂', 'trang chủ', { title: 'Trang chủ YouTube', 'data-fold': '40' });
    const title = createElement('div', { parent: head, attributes: { class: 'sc-title tx-title' } });
    const transcriptBtn = labelled(head, '[c]', 'chép lời', { title: 'Hiện / ẩn panel bản chép lời', hidden: '', 'data-fold': '50' });
    const settingsBtn = labelled(head, '[t]', 'giao diện', { title: 'Theme, font, cỡ chữ', 'data-fold': '60' });
    const closeBtn = labelled(head, '[esc]', 'thoát');
    const look = Look.panel({ parent: head, get: () => settings, onChange: patch => updateSettings(patch) });
    const fit = Tray.fit(head, { before: closeBtn });
    const more = fit.more;

    const body = createElement('div', { parent: cover, attributes: { class: 'sc-body' } });

    // trang chi tiết (/watch): playlist + bản chép lời
    const detail = createElement('div', { parent: body, attributes: { class: 'sc-detail' } });
    const list = createElement('div', { parent: detail, attributes: { class: 'sc-list', hidden: '' } });
    const transcript = createElement('div', { parent: detail, attributes: { class: 'sc-transcript' } });
    const tbar = createElement('div', { parent: transcript, attributes: { class: 'sc-tbar' } });
    createElement('span', { parent: tbar, text: 'Bản chép lời' });
    const followBtn = button(tbar, '↓ theo dõi', { title: 'Cuộn theo đoạn đang nói', hidden: '' });
    const copyBtn = button(tbar, '📋 Copy', { hidden: '' });
    const output = createElement('div', { parent: transcript, attributes: { class: 'sc-output' } });
    // Người dùng tự cuộn (bánh xe, vuốt, kéo thanh cuộn, phím) -> tạm ngừng theo đoạn đang nói.
    // Không dựa vào sự kiện scroll: chính lớp phủ cũng cuộn panel khi theo dõi.
    output.addEventListener('wheel', () => pauseFollow(), { passive: true });
    output.addEventListener('touchmove', () => pauseFollow(), { passive: true });
    output.addEventListener('pointerdown', event => { if (event.target === output) pauseFollow(); });
    // phím cuộn: xử lý trong onKey (phím bị chặn ở window, không tới được output)
    output.addEventListener('click', event => onSegmentClick(event));
    followBtn.onclick = () => resumeFollow();
    createElement('div', { parent: detail, attributes: { class: 'sc-hint' }, text: 'Panel bản chép lời đang ẩn — bấm [c] chép lời (hoặc phím c) để hiện.' });

    // trang danh sách (mọi trang khác)
    const feed = createElement('div', { parent: body, attributes: { class: 'sc-feed', hidden: '' } });
    const feedInner = createElement('div', { parent: feed, attributes: { class: 'sc-feed-inner' } });
    const feedHead = createElement('div', { parent: feedInner, attributes: { class: 'sc-feed-head' } });
    const rows = createElement('div', { parent: feedInner });
    const feedStatus = createElement('div', { parent: feedInner, attributes: { class: 'sc-feed-status' } });
    const moreBtn = button(feedInner, 'Tải thêm', { class: 'sc-more', hidden: '' });

    // thanh search ở đáy
    // thanh "đang phát": trình phát của YouTube bị lớp phủ che (trang watch: trình phát chính,
    // trang danh sách: miniplayer)
    const player = createElement('div', { parent: cover, attributes: { class: 'sc-player', hidden: '' } });
    const playerTrack = createElement('div', { parent: player, attributes: { class: 'sc-player-track', title: 'Click để tua' } });
    const playerBar = createElement('div', { parent: playerTrack, attributes: { class: 'sc-player-bar' } });
    const playerPrev = button(player, '⏮', { class: 'is-icon', title: 'Bài trước (SHIFT+p)', hidden: '' });
    const playerPlay = button(player, '⏸', { class: 'is-icon', title: 'Phát / dừng (phím k)' });
    const playerNext = button(player, '⏭', { class: 'is-icon', title: 'Bài tiếp (SHIFT+n)', hidden: '' });
    const playerInfo = createElement('div', { parent: player, attributes: { class: 'sc-player-info' } });
    const playerTitle = createElement('div', { parent: playerInfo, attributes: { class: 'sc-player-title' } });
    const playerMeta = createElement('div', { parent: playerInfo, attributes: { class: 'sc-player-meta' } });
    const playerExpand = button(player, '⤢ Mở', { title: 'Mở lại trang video' });
    const playerClose = button(player, '✕', { class: 'is-icon', title: 'Tắt miniplayer' });
    playerPlay.onclick = () => playerToggle();
    playerPrev.onclick = () => playerSkip(-1);
    playerNext.onclick = () => playerSkip(1);
    playerInfo.onclick = () => { if (!isWatchPage()) playerOpen(); };
    playerExpand.onclick = () => playerOpen();
    playerClose.onclick = () => playerCloseNow();
    playerTrack.onclick = event => {
      const rect = playerTrack.getBoundingClientRect();
      if (rect.width > 0) playerSeekRatio((event.clientX - rect.left) / rect.width);
    };

    const foot = createElement('div', { parent: cover, attributes: { class: 'sc-foot' } });
    const search = createElement('input', {
      parent: foot,
      attributes: { class: 'sc-search', type: 'search', placeholder: 'Tìm trên YouTube…  (phím /)', autocomplete: 'off', spellcheck: 'false' },
    });
    const searchBtn = button(foot, 'Tìm');

    backBtn.onclick = () => history.back();
    homeBtn.onclick = goHome;
    closeBtn.onclick = () => close('user');
    settingsBtn.onclick = () => toggleSettings();
    more.onclick = () => toggleMenu();
    transcriptBtn.onclick = () => toggleTranscript();
    copyBtn.onclick = async () => {
      if (!result) return;
      copyBtn.textContent = (await copyText(result)) ? '✓ Đã copy' : '✗ Copy lỗi';
    };
    searchBtn.onclick = () => runSearch(search.value);
    moreBtn.onclick = () => loadMore(true);
    feed.addEventListener('scroll', () => {
      if (feed.scrollHeight - feed.scrollTop - feed.clientHeight < 400) loadMore(false);
    }, { passive: true });

    // click ra ngoài bảng giao diện / menu […] thì đóng
    cover.addEventListener('pointerdown', event => {
      if (fit.menu.isOpen() && !fit.menu.panel.contains(event.target) && !more.contains(event.target)) toggleMenu(false);
      if (!look.isOpen()) return;
      if (look.panel.contains(event.target) || settingsBtn.contains(event.target)) return;
      toggleSettings(false);
    });

    return {
      cover, title, copyBtn, followBtn, list, output, transcript, transcriptBtn,
      detail, feed, feedHead, rows, feedStatus, moreBtn,
      search, settingsBtn, look, panel: look.panel, fit, more,
      player, playerBar, playerPlay, playerPrev, playerNext, playerInfo, playerTitle, playerMeta,
      playerExpand, playerClose,
    };
  };

  /* ===== theme / font (Look) ===== */

  const applySettings = () => {
    if (!ui) return;
    settings = Look.apply(ui.cover, settings);
    ui.look.refresh();
  };

  // onSettings: lưu chung cho mọi trang + đổi màu lớp che
  const updateSettings = patch => {
    settings = Look.merge(settings, patch);
    applySettings();
    options.onSettings?.(settings);
  };

  // Bảng giao diện và menu […] không mở cùng lúc
  const toggleSettings = show => {
    if (!ui) return;
    const visible = ui.look.show(show);
    if (visible) toggleMenu(false);
    ui.settingsBtn.classList.toggle('is-active', visible);
  };

  const toggleMenu = show => {
    if (!ui) return;
    const visible = ui.fit.menu.show(show);
    if (visible) toggleSettings(false);
  };

  const setStatus = message => {
    if (!ui) return;
    clearSegments();
    ui.output.className = 'sc-output is-status';
    ui.output.textContent = message;
  };

  const setResult = text => {
    if (!ui) return;
    ui.output.className = 'sc-output';
    ui.output.textContent = text;
    ui.output.scrollTop = 0;
  };

  const showCopy = (visible, enabled = false) => {
    if (!ui) return;
    ui.copyBtn.hidden = !visible;
    ui.copyBtn.disabled = !enabled;
    ui.copyBtn.textContent = '📋 Copy';
  };

  const renderPlaylist = () => {
    if (!ui) return;

    const playlist = readPlaylist();
    const list = ui.list;

    if (!playlist) {
      // URL có playlist mà YouTube chưa vẽ xong: giữ nguyên cột (không nhảy bố cục)
      if (hasPlaylistParam()) return showListPlaceholder();
      list.replaceChildren();
      list.hidden = true;
      return;
    }

    list.replaceChildren();
    list.hidden = false;

    const current = currentVideoId();

    createElement('div', {
      parent: list,
      attributes: { class: 'sc-list-head' },
      text: (playlist.name || 'Playlist') + ' · ' + playlist.items.length + ' video',
    });

    let currentRow = null;

    playlist.items.forEach(item => {
      const isCurrent = item.videoId === current;
      const row = createElement('a', {
        parent: list,
        attributes: {
          class: 'sc-item' + (isCurrent ? ' is-current' : ''),
          href: item.href,
          title: item.title,
        },
      });
      createElement('span', { parent: row, attributes: { class: 'sc-idx' }, text: isCurrent ? '▶' : item.index });
      createElement('span', { parent: row, attributes: { class: 'sc-name' }, text: item.title });
      createElement('span', { parent: row, attributes: { class: 'sc-dur' }, text: item.duration });

      row.onclick = event => {
        // Cmd/Ctrl/Shift/chuột giữa: để trình duyệt mở tab mới như link thường
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (isCurrent) return;

        setStatus('Đang chuyển video...');
        showCopy(false);

        // Click link gốc của YouTube để chuyển trang kiểu SPA (không tải lại)
        if (!(item.link?.isConnected && click(item.link))) location.href = item.href;
      };

      if (isCurrent) currentRow = row;
    });

    currentRow?.scrollIntoView({ block: 'center' });
  };

  // Giữ chỗ cột playlist ngay từ đầu để nội dung không bị đẩy sang khi playlist hiện ra
  const showListPlaceholder = () => {
    if (!ui || ui.list.childElementCount) return;
    ui.list.hidden = false;
    createElement('div', { parent: ui.list, attributes: { class: 'sc-list-head' }, text: 'Đang tải playlist...' });
  };

  /* ===== luồng chính ===== */

  // Lỗi nghiệp vụ -> một dòng trong nội dung chính, không ra console
  const describeFailure = (outcome, step) =>
    outcome.reason === 'error'
      ? 'Lỗi khi ' + step + ': ' + outcome.message
      : 'Hết thời gian chờ khi ' + step + '.';

  const load = async () => {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    const stopped = () => signal.aborted || !ui;

    result = '';
    loadedVideoId = currentVideoId();
    pageReadyFor = null;
    transcriptFor = null;

    showCopy(false);
    setStatus('Đang tải video...');
    if (hasPlaylistParam()) showListPlaceholder();

    // 1. Chờ YouTube cập nhật trang sang video này (+ playlist nếu có). Lớp phủ có thể
    //    mở từ lúc trang mới có <body> nên chờ lâu hơn; quá giờ vẫn đi tiếp.
    await waitUntil(
      () => pageVideoId() === loadedVideoId && (!hasPlaylistParam() || readPlaylist()),
      { timeout: PAGE_TIMEOUT, signal }
    );
    if (stopped()) return;

    ui.title.textContent = videoTitle();
    lastWatch = {
      videoId: loadedVideoId,
      href: location.href,
      title: videoTitle(),
      channel: clean($(WATCH.channel)?.textContent),
    };
    renderPlaylist();
    pageReadyFor = loadedVideoId;

    // 2-3. Bản chép lời: chỉ khi panel đang bật (bật sau thì toggleTranscript() lấy)
    if (transcriptOn) await loadTranscript(signal);
  };

  const loadTranscript = async signal => {
    const stopped = () => signal.aborted || !ui;
    const stale = lastResult;   // panel YouTube có thể còn bản của video trước
    transcriptFor = loadedVideoId;
    result = '';
    showCopy(false);

    // 2. Nút "Hiện bản chép lời": không có = video không có bản chép lời
    setStatus('Đang tìm nút hiện bản chép lời...');
    const button = await waitUntil(findTranscriptButton, { timeout: BUTTON_TIMEOUT, signal });
    if (stopped()) return;

    if (!button.ok) {
      lastResult = '';
      setStatus(
        button.reason === 'timeout'
          ? 'Video này không có bản chép lời (không thấy nút "Hiện bản chép lời" sau ' + BUTTON_TIMEOUT / 1000 + 's).'
          : describeFailure(button, 'tìm nút bản chép lời')
      );
      return;
    }

    // 3. Mở panel và chờ nội dung
    showCopy(true, false);
    click(button.value);
    setStatus('Đang mở bản chép lời...');

    const transcript = await waitTranscript(stale, signal);
    if (stopped()) return;

    if (!transcript.ok) {
      setStatus(
        transcript.reason === 'timeout'
          ? 'Hết ' + PANEL_TIMEOUT / 1000 + 's chờ bản chép lời. ' + PANEL_STATE_MESSAGE[transcript.state]
          : describeFailure(transcript, 'đọc bản chép lời')
      );
      return;
    }

    result = transcript.value;
    lastResult = result;
    const { segments } = readSegments();
    if (segments.length) showSegments(segments);
    else setResult(result);
    showCopy(true, true);
  };

  /* ===== bật / tắt panel bản chép lời ===== */

  const applyTranscriptView = () => {
    if (!ui) return;
    ui.transcript.hidden = !transcriptOn;
    ui.detail.classList.toggle('no-transcript', !transcriptOn);
    ui.transcriptBtn.classList.toggle('is-active', transcriptOn);
    ui.transcriptBtn.setAttribute('aria-pressed', String(transcriptOn));
  };

  const toggleTranscript = (on = !transcriptOn) => {
    if (!ui) return;
    transcriptOn = on;
    saveTranscriptFlag(on);
    applyTranscriptView();

    // bật khi trang video đã dựng xong mà chưa lấy bản chép lời -> lấy ngay
    // (trang còn đang tải thì load() tự lấy khi xong)
    if (on && isWatchPage() && controller && pageReadyFor === loadedVideoId && transcriptFor !== loadedVideoId) {
      loadTranscript(controller.signal);
    }
    if (on) resumeFollow();
  };

  /* ===== bản chép lời đồng bộ với trình phát =====
   * Panel hiện từng đoạn (mốc + câu) và tiêu đề chương. Đoạn đang nói tự tính từ
   * video.currentTime (không đọc class "đang nói" của YouTube: chỉ panel kiểu mới có), cập nhật
   * trong vòng poll của thanh player. Click đoạn / chương -> tua (trừ khi đang bôi đen chữ).
   * Tự cuộn theo đoạn đang nói; người dùng tự cuộn thì ngừng, [↓ theo dõi] để theo lại. */

  let segments = [];        // đoạn đang hiện trong panel: [{ seconds, time, text, chapter }]
  let segmentRows = [];     // phần tử của từng đoạn, cùng chỉ số với segments
  let activeSegment = -1;
  let following = true;

  const clearSegments = () => {
    segments = [];
    segmentRows = [];
    activeSegment = -1;
    if (ui) ui.followBtn.hidden = true;
  };

  const showSegments = list => {
    if (!ui) return;
    clearSegments();
    segments = list;
    following = true;

    const output = ui.output;
    output.className = 'sc-output is-segments';
    output.replaceChildren();
    let chapter = '';
    list.forEach((segment, index) => {
      if (segment.chapter && segment.chapter !== chapter) {
        chapter = segment.chapter;
        createElement('div', { parent: output, attributes: { class: 'sc-chap', 'data-seg': String(index) }, text: chapter });
      }
      const row = createElement('div', { parent: output, attributes: { class: 'sc-seg', 'data-seg': String(index) } });
      createElement('span', { parent: row, attributes: { class: 'sc-seg-time' }, text: segment.time });
      createElement('span', { parent: row, attributes: { class: 'sc-seg-text' }, text: segment.text });
      segmentRows.push(row);
    });
    output.scrollTop = 0;
    syncTranscript();
  };

  // Đoạn cuối cùng có mốc <= t (mốc tăng dần; đoạn không parse được mốc thì bỏ qua)
  const segmentAt = t => {
    let found = -1;
    for (let index = 0; index < segments.length; index++) {
      const { seconds } = segments[index];
      if (seconds == null) continue;
      if (seconds > t) break;
      found = index;
    }
    return found;
  };

  // Cuộn panel để đoạn đang nói nằm khoảng 1/3 từ trên xuống
  const scrollToActive = () => {
    const row = segmentRows[activeSegment];
    if (!ui || !row) return;
    ui.output.scrollTop = Math.max(0, row.offsetTop - ui.output.clientHeight / 3);
  };

  // Gọi từ updatePlayer (mỗi PLAYER_POLL) với source của thanh player
  const syncTranscript = (source = playerSource()) => {
    if (!ui || !segments.length || !transcriptOn || !source?.watch) return;
    if (isAdShowing()) return;   // currentTime lúc này là của quảng cáo: giữ nguyên đoạn cũ

    const index = segmentAt(source.video.currentTime);
    if (index === activeSegment) return;
    segmentRows[activeSegment]?.classList.remove('is-active');
    activeSegment = index;
    segmentRows[index]?.classList.add('is-active');
    if (following) scrollToActive();
  };

  const pauseFollow = () => {
    if (!ui || !following || !segments.length) return;
    following = false;
    ui.followBtn.hidden = false;
  };

  const resumeFollow = () => {
    following = true;
    if (!ui) return;
    ui.followBtn.hidden = true;
    scrollToActive();
  };

  // Click đoạn -> tua tới mốc của đoạn; click tiêu đề chương -> tua tới đoạn đầu chương.
  // Đang bôi đen chữ (để copy một phần) thì không tua.
  const onSegmentClick = event => {
    const target = event.target.closest?.('[data-seg]');
    if (!target || !ui?.output.contains(target)) return;
    if (String(window.getSelection?.() || '').trim()) return;
    const segment = segments[Number(target.dataset.seg)];
    if (segment?.seconds == null) return;
    playerSeekTo(segment.seconds);
    resumeFollow();
  };

  /* ===== điều hướng ===== */

  // Click link gốc của YouTube để chuyển trang kiểu SPA; không có thì tải trang
  const navigate = (href, link) => {
    if (link?.isConnected && click(link)) return;
    location.href = href;
  };

  const goHome = () => navigate('/', $$('ytd-topbar-logo-renderer a#logo, a#logo').find(isLive));

  // Dùng ô search của YouTube (SPA). YouTube không chuyển trang thì tải thẳng trang kết quả.
  const runSearch = value => {
    const query = clean(value);
    if (!query) return;

    const href = '/results?search_query=' + encodeURIComponent(query).replace(/%20/g, '+');
    const input = $$('input[name="search_query"]').find(isLive);
    const form = input?.closest('form');

    setFeedStatus('Đang tìm "' + query + '"...');

    if (!form?.requestSubmit) {
      location.href = href;
      return;
    }

    input.value = query;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    form.requestSubmit();

    setTimeout(() => {
      if (ui && searchQuery() !== query) location.href = href;
    }, 2500);
  };

  /* ===== trang danh sách ===== */

  let feedObserver = null;
  let feedTimer = 0;
  let feedSignature = null;
  let feedSince = 0;
  let moreAt = 0;

  const setFeedStatus = message => {
    if (!ui) return;
    ui.feedStatus.textContent = message;
    ui.feedStatus.hidden = !message;
  };

  const renderFeedRow = (item, index) => {
    const row = createElement('a', {
      parent: ui.rows,
      attributes: { class: 'sc-row', href: item.href, title: item.title },
    });
    createElement('span', { parent: row, attributes: { class: 'sc-idx' }, text: String(index + 1) });
    const main = createElement('span', { parent: row, attributes: { class: 'sc-row-main' } });
    const title = createElement('div', { parent: main, attributes: { class: 'sc-row-title' } });
    if (item.kind) createElement('span', { parent: title, attributes: { class: 'sc-kind' }, text: '[' + item.kind + ']' });
    title.append(item.title);
    if (item.meta) createElement('div', { parent: main, attributes: { class: 'sc-row-meta' }, text: item.meta });
    createElement('span', { parent: row, attributes: { class: 'sc-dur' }, text: item.duration });

    row.onclick = event => {
      // Cmd/Ctrl/Shift/chuột giữa: để trình duyệt mở tab mới như link thường
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      setFeedStatus('Đang mở "' + item.title + '"...');

      // Shorts: mở bằng trình phát thường để có trang chi tiết + bản chép lời
      if (item.kind === 'Shorts' && item.videoId) {
        location.href = '/watch?v=' + item.videoId;
        return;
      }
      navigate(item.href, item.link);
    };
  };

  const renderFeed = () => {
    feedTimer = 0;
    if (!ui || isWatchPage()) return;

    ui.title.textContent = pageTitle();

    const items = readFeed();
    const signature = location.href + '\n' + items.map(item => item.href).join('\n');
    const hasMore = $$(FEED_MORE).some(isLive);
    ui.moreBtn.hidden = !hasMore;

    if (signature !== feedSignature) {
      const samePage = feedSignature?.startsWith(location.href + '\n');
      const scrollTop = ui.feed.scrollTop;
      feedSignature = signature;

      ui.rows.replaceChildren();
      items.forEach(renderFeedRow);
      ui.feedHead.textContent = items.length ? items.length + ' mục' + (hasMore ? ' (cuộn xuống để tải thêm)' : '') : '';
      ui.feed.scrollTop = samePage ? scrollTop : 0;
    }

    if (items.length) setFeedStatus('');
    else if (performance.now() - feedSince < PAGE_TIMEOUT) setFeedStatus('Đang tải trang...');
    else setFeedStatus('Không thấy video nào trên trang này.');
  };

  const scheduleFeed = () => {
    if (!feedTimer) feedTimer = setTimeout(renderFeed, FEED_DEBOUNCE);
  };

  // YouTube vẽ trang danh sách dần dần (và tải thêm khi cuộn): theo dõi DOM, vẽ lại khi đổi
  const startFeed = () => {
    feedSince = performance.now();
    feedSignature = null;
    ui.rows.replaceChildren();
    ui.feedHead.textContent = '';
    renderFeed();

    if (!feedObserver) {
      feedObserver = new MutationObserver(scheduleFeed);
      feedObserver.observe(document.body || document.documentElement, { childList: true, subtree: true });
    }
    setTimeout(scheduleFeed, PAGE_TIMEOUT);   // hết giờ chờ: cập nhật thông báo trống
  };

  const stopFeed = () => {
    feedObserver?.disconnect();
    feedObserver = null;
    clearTimeout(feedTimer);
    feedTimer = 0;
  };

  const loadMore = force => {
    const now = performance.now();
    if (!force && now - moreAt < 1000) return;
    moreAt = now;
    if (loadMoreFeed()) setFeedStatus('Đang tải thêm...');
  };

  /* ===== thanh "đang phát" (player) =====
   * Trình phát của YouTube bị lớp phủ che nên thanh này thay nó. playerSource() đọc theo trang:
   *  - /watch: trình phát chính (#movie_player). Luôn hiện khi video đã tải. ⏮ ⏭ chỉ khi có playlist.
   *  - trang khác: miniplayer (ytd-miniplayer), chỉ khi YouTube bật miniplayer / đang phát.
   * Mọi thứ khác (cập nhật thanh, nút, phím) chỉ đọc từ source, không rẽ nhánh theo trang. */

  let lastWatch = null;   // video xem gần nhất ở trang chi tiết: tiêu đề dự phòng + link mở lại
  let playerTimer = 0;

  // Video đang ở miniplayer: YouTube chuyển trình phát vào ytd-miniplayer và đánh dấu ytd-app
  const miniplayerVideo = () => {
    if (isWatchPage()) return null;
    const root = $(MINI.root);
    const active =
      !!$('ytd-app')?.hasAttribute('miniplayer-is-active') ||
      !!root?.classList.contains(MINI.visible);
    const inMini = root && $('video', root);
    const video = inMini || (active ? $(MINI.player) : null);
    if (!video || !(video.currentSrc || video.src) || !(video.duration > 0)) return null;
    // chưa chắc YouTube có đánh dấu không: video trong ytd-miniplayer mà đang phát cũng tính
    if (!active && (video.paused || video.ended)) return null;
    return video;
  };

  const watchVideo = () => {
    if (!isWatchPage()) return null;
    const video = $(WATCH.video);
    return video && video.duration > 0 ? video : null;
  };

  // Tên playlist + vị trí bài đang phát: "Tên (3/25)"
  const playlistLabel = playlist => {
    const current = currentVideoId();
    const position = playlist.items.findIndex(item => item.videoId === current) + 1;
    const name = playlist.name || 'Playlist';
    return position ? name + ' (' + position + '/' + playlist.items.length + ')' : name;
  };

  // { video, watch, title, channel, subtitle, prev, next } | null
  const playerSource = () => {
    const watch = watchVideo();
    if (watch) {
      const playlist = readPlaylist();
      return {
        video: watch,
        watch: true,
        title: videoTitle() || 'Video đang phát',
        channel: clean($(WATCH.channel)?.textContent),
        subtitle: playlist ? playlistLabel(playlist) : '',
        prev: playlist ? WATCH.prev : null,
        next: playlist ? WATCH.next : null,
      };
    }

    const video = miniplayerVideo();
    if (!video) return null;
    const title = textOf(document, MINI.title) || lastWatch?.title || 'Video đang phát';
    return {
      video,
      watch: false,
      title,
      channel: title === lastWatch?.title ? lastWatch.channel : '',
      subtitle: textOf(document, MINI.subtitle),
      prev: MINI.prev,
      next: MINI.next,
    };
  };

  const isAdShowing = () => !!$(AD_SHOWING);

  const formatTime = seconds => {
    const total = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor(total / 60) % 60;
    const sec = String(total % 60).padStart(2, '0');
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + sec : m + ':' + sec;
  };

  const updatePlayer = () => {
    if (!ui) return;
    const source = playerSource();
    ui.player.hidden = !source;
    if (!source) return;

    const { video } = source;
    const ad = isAdShowing();
    ui.player.classList.toggle('is-watch', source.watch);
    ui.player.classList.toggle('is-ad', ad);

    ui.playerTitle.replaceChildren();
    if (ad) createElement('span', { parent: ui.playerTitle, attributes: { class: 'sc-player-tag' }, text: '[QC]' });
    ui.playerTitle.append((video.paused ? '⏸ ' : '▶ ') + source.title);
    ui.playerMeta.textContent = [
      formatTime(video.currentTime) + ' / ' + formatTime(video.duration) + (video.muted ? ' 🔇' : ''),
      source.channel,
      source.subtitle,
    ].filter(Boolean).join(' · ');
    ui.playerPlay.textContent = video.paused ? '▶' : '⏸';
    ui.playerInfo.title = source.watch ? '' : 'Mở lại trang video';

    // ⏮ ⏭: chỉ khi YouTube có (playlist / danh sách kết hợp); nút ⏭ hiện tiêu đề bài tiếp
    const prev = source.prev && playerButton(source.prev);
    const next = source.next && playerButton(source.next);
    ui.playerPrev.hidden = !prev;
    ui.playerNext.hidden = !next;
    ui.playerNext.title = 'Bài tiếp (SHIFT+n)' + (next?.dataset.tooltipText ? ': ' + next.dataset.tooltipText : '');

    ui.playerExpand.hidden = ui.playerClose.hidden = source.watch;
    ui.playerBar.style.width = (100 * video.currentTime / video.duration).toFixed(2) + '%';
    syncTranscript(source);
  };

  const startPlayer = () => {
    stopPlayer();
    updatePlayer();
    playerTimer = setInterval(updatePlayer, PLAYER_POLL);
  };

  const stopPlayer = () => {
    clearInterval(playerTimer);
    playerTimer = 0;
    if (ui) ui.player.hidden = true;
  };

  // Nút điều khiển của YouTube (ẩn bằng display:none khi không rê chuột, vẫn click được)
  const playerButton = selector => $$(selector).find(element => !isDisabled(element) && (element.tagName !== 'A' || element.hasAttribute('href'))) || null;

  // -1: bài trước, 1: bài tiếp
  const playerSkip = direction => {
    const source = playerSource();
    const selector = source && (direction < 0 ? source.prev : source.next);
    const target = selector && playerButton(selector);
    if (target) click(target);
  };

  const playerToggle = () => {
    const video = playerSource()?.video;
    if (!video) return;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
    updatePlayer();
  };

  // Tua: không tua trong lúc quảng cáo
  const playerSeekTo = seconds => {
    const video = playerSource()?.video;
    if (!video || isAdShowing()) return;
    video.currentTime = Math.min(Math.max(0, seconds), video.duration);
    updatePlayer();
  };

  const playerSeekBy = seconds => {
    const video = playerSource()?.video;
    if (video) playerSeekTo(video.currentTime + seconds);
  };

  const playerSeekRatio = ratio => {
    const video = playerSource()?.video;
    if (video) playerSeekTo(Math.min(Math.max(0, ratio), 1) * video.duration);
  };

  // Tắt/bật tiếng: bấm nút của YouTube để trình phát nhớ đúng trạng thái; không có nút thì đổi trực tiếp
  const playerMute = () => {
    const video = playerSource()?.video;
    if (!video) return;
    if (!click($(MUTE))) video.muted = !video.muted;
    updatePlayer();
  };

  // Mở lại trang video: nút "mở rộng" của YouTube giữ nguyên vị trí đang phát
  const playerOpen = () => {
    const expand = playerButton(MINI.expand);
    if (expand) return click(expand);
    if (lastWatch) navigate(lastWatch.href);
  };

  const playerCloseNow = () => {
    const closeButton = playerButton(MINI.close);
    if (closeButton) click(closeButton);
    else miniplayerVideo()?.pause();
    if (ui) ui.player.hidden = true;
  };

  /* ===== chuyển giữa trang chi tiết / danh sách ===== */

  const route = () => {
    if (!ui) return;

    const detail = isWatchPage();
    ui.detail.hidden = !detail;
    ui.feed.hidden = detail;
    ui.transcriptBtn.hidden = !detail;
    if (document.activeElement !== ui.search) ui.search.value = searchQuery();
    startPlayer();   // thanh "đang phát" ở cả hai trang (playerSource() tự chọn nguồn)

    if (detail) {
      stopFeed();
      if (currentVideoId() === loadedVideoId) return renderPlaylist();
      return load();
    }

    controller?.abort();
    controller = null;
    loadedVideoId = null;
    pageReadyFor = null;
    transcriptFor = null;
    result = '';
    showCopy(false);
    startFeed();
  };

  const onNavigateStart = () => {
    if (ui && !isWatchPage()) setFeedStatus('Đang chuyển trang...');
  };

  // Chặn phím tắt của YouTube (space, k, j, f...) khi đang che trang; Cmd/Ctrl+C vẫn copy được.
  // Sự kiện bị chặn ở window (capture) nên phím của ô search xử lý luôn ở đây.
  const onKey = event => {
    event.stopImmediatePropagation();
    if (!ui) return;

    const inSearch = event.target === ui.search;

    if (event.key === 'Escape') {
      event.preventDefault();
      if (!ui.panel.hidden) toggleSettings(false);
      else if (ui.fit.menu.isOpen()) toggleMenu(false);
      else if (inSearch) ui.search.blur();
      else close('user');
    } else if (inSearch && event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      runSearch(ui.search.value);
    } else if (inSearch || event.metaKey || event.ctrlKey || event.altKey) {
      // phím trong ô search / tổ hợp phím: để trình duyệt xử lý
    } else if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(event.key)) {
      // phím cuộn: trình duyệt tự cuộn; panel chép lời ngừng tự theo đoạn đang nói
      if (isWatchPage()) pauseFollow();
    } else if (event.key === '/') {
      event.preventDefault();
      ui.search.focus();
      ui.search.select();
    } else if (event.shiftKey && (event.key === 'N' || event.key === 'P') && !ui.player.hidden) {
      event.preventDefault();
      playerSkip(event.key === 'N' ? 1 : -1);
    } else if ((event.key === 'k' || event.key === 'K') && !ui.player.hidden) {
      event.preventDefault();
      playerToggle();
    } else if ((event.key === 'j' || event.key === 'l') && !ui.player.hidden) {
      event.preventDefault();
      playerSeekBy(event.key === 'j' ? -SEEK_STEP : SEEK_STEP);
    } else if ((event.key === 'm' || event.key === 'M') && !ui.player.hidden) {
      event.preventDefault();
      playerMute();
    } else if (event.key === 't' || event.key === 'T') {
      event.preventDefault();
      toggleSettings();
    } else if ((event.key === 'c' || event.key === 'C') && isWatchPage()) {
      event.preventDefault();
      toggleTranscript();
    }
  };

  const open = (opts = {}) => {
    close('reopen');

    options = opts;
    settings = Look.normalize(opts.settings);
    transcriptOn = loadTranscriptFlag();
    ui = buildUI();
    applyTranscriptView();
    ui.title.textContent = document.title.replace(/ - YouTube$/, '') || 'YouTube';
    applySettings();

    window.addEventListener('keydown', onKey, true);
    document.addEventListener('yt-navigate-start', onNavigateStart);
    document.addEventListener('yt-navigate-finish', route);

    route();
    return true;
  };

  const close = (reason = 'api') => {
    if (!ui) return;

    controller?.abort();
    controller = null;
    stopFeed();
    stopPlayer();
    ui.fit.destroy();
    ui.cover.remove();
    ui = null;
    loadedVideoId = null;

    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('yt-navigate-start', onNavigateStart);
    document.removeEventListener('yt-navigate-finish', route);

    const onClose = options.onClose;
    options = {};
    if (reason !== 'reopen') onClose?.(reason);
  };

  globalThis.YouTubeView = {
    open,
    close: () => close('api'),
    isOpen: () => !!ui,
  };
})();
