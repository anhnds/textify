/* Look — theme / font / cỡ chữ DÙNG CHUNG cho hai lớp phủ (YouTube: youtube.js, trang khác: readmode.js).
 * Gồm: danh sách theme + font, chuẩn hoá cài đặt, gắn biến CSS, bảng chọn (nút [t] giao diện).
 *
 *   Look.normalize(settings)            -> { theme, font, size } hợp lệ
 *   Look.merge(settings, patch)         -> normalize({ ...settings, ...patch })
 *   Look.bg(settings)                   -> màu nền theme (lớp che chống chớp dùng màu này)
 *   Look.apply(element, settings)       -> --bg --fg --muted --border --surface --accent --link
 *                                          --warn --font --size, color-scheme, data-prose
 *   Look.css(scope)                     -> CSS của bảng chọn (scope: tiền tố selector, '' trong shadow root)
 *   Look.panel({ parent, get, onChange }) -> { panel, refresh(), show(bool), isOpen() }
 * Lưu cài đặt: content.js (chrome.storage.local, một config chung mọi trang).
 */
(() => {
  'use strict';

  if (globalThis.Look) return;

  // bg, fg, muted (chữ phụ), border, surface (nền nút / khối code), accent (tiêu đề, nút đang chọn), link
  const THEMES = {
    default:     { name: 'Mặc định',         bg: '#000000', fg: '#eeeeee', muted: '#8a8a8a', border: '#333333', surface: '#1c1c1c', accent: '#3fb950', link: '#58a6ff' },
    githubDark:  { name: 'GitHub Dark',      bg: '#0d1117', fg: '#c9d1d9', muted: '#8b949e', border: '#30363d', surface: '#161b22', accent: '#7ee787', link: '#58a6ff' },
    dracula:     { name: 'Dracula',          bg: '#282a36', fg: '#f8f8f2', muted: '#8b93c4', border: '#44475a', surface: '#343746', accent: '#bd93f9', link: '#8be9fd' },
    nord:        { name: 'Nord',             bg: '#2e3440', fg: '#d8dee9', muted: '#8892a6', border: '#3b4252', surface: '#3b4252', accent: '#88c0d0', link: '#81a1c1' },
    tokyoNight:  { name: 'Tokyo Night',      bg: '#1a1b26', fg: '#c0caf5', muted: '#737aa2', border: '#292e42', surface: '#24283b', accent: '#7aa2f7', link: '#7dcfff' },
    catppuccin:  { name: 'Catppuccin Mocha', bg: '#1e1e2e', fg: '#cdd6f4', muted: '#8a8fa8', border: '#313244', surface: '#313244', accent: '#cba6f7', link: '#89b4fa' },
    oneDark:     { name: 'One Dark',         bg: '#282c34', fg: '#abb2bf', muted: '#7f848e', border: '#3e4451', surface: '#2f343f', accent: '#61afef', link: '#56b6c2' },
    monokai:     { name: 'Monokai',          bg: '#272822', fg: '#f8f8f2', muted: '#90908a', border: '#3e3d32', surface: '#3e3d32', accent: '#a6e22e', link: '#66d9ef' },
    gruvbox:     { name: 'Gruvbox Dark',     bg: '#282828', fg: '#ebdbb2', muted: '#a89984', border: '#3c3836', surface: '#3c3836', accent: '#fabd2f', link: '#83a598' },
    solarDark:   { name: 'Solarized Dark',   bg: '#002b36', fg: '#93a1a1', muted: '#657b83', border: '#073642', surface: '#073642', accent: '#b58900', link: '#268bd2' },
    solarLight:  { name: 'Solarized Light',  bg: '#fdf6e3', fg: '#586e75', muted: '#93a1a1', border: '#eee8d5', surface: '#eee8d5', accent: '#268bd2', link: '#6c71c4' },
    githubLight: { name: 'GitHub Light',     bg: '#ffffff', fg: '#1f2328', muted: '#656d76', border: '#d0d7de', surface: '#f6f8fa', accent: '#0969da', link: '#0969da' },
    paper:       { name: 'Giấy (reader)',    bg: '#f7f4ed', fg: '#1f1f1f', muted: '#8a857b', border: '#d8d2c4', surface: '#efeae0', accent: '#111111', link: '#1a5fb4' },
  };

  // Font cài trên máy (trang có thể chặn tải font ngoài): chưa cài thì trình duyệt dùng font dự phòng.
  // Font không phải monospace -> data-prose: readmode đọc kiểu reader (cột hẹp, bỏ dấu # của tiêu đề).
  const FONTS = {
    system:    { name: 'Mono hệ thống',   family: 'ui-monospace, Menlo, Consolas, monospace' },
    sfMono:    { name: 'SF Mono',         family: '"SF Mono", SFMono-Regular, ui-monospace, monospace', probe: 'SF Mono' },
    jetbrains: { name: 'JetBrains Mono',  family: '"JetBrains Mono", ui-monospace, monospace', probe: 'JetBrains Mono' },
    fira:      { name: 'Fira Code',       family: '"Fira Code", ui-monospace, monospace', probe: 'Fira Code' },
    cascadia:  { name: 'Cascadia Code',   family: '"Cascadia Code", ui-monospace, monospace', probe: 'Cascadia Code' },
    source:    { name: 'Source Code Pro', family: '"Source Code Pro", ui-monospace, monospace', probe: 'Source Code Pro' },
    plex:      { name: 'IBM Plex Mono',   family: '"IBM Plex Mono", ui-monospace, monospace', probe: 'IBM Plex Mono' },
    menlo:     { name: 'Menlo',           family: 'Menlo, monospace', probe: 'Menlo' },
    consolas:  { name: 'Consolas',        family: 'Consolas, monospace', probe: 'Consolas' },
    sans:      { name: 'Sans hệ thống',   family: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
    inter:     { name: 'Inter',           family: 'Inter, system-ui, sans-serif', probe: 'Inter' },
    roboto:    { name: 'Roboto',          family: 'Roboto, Arial, sans-serif', probe: 'Roboto' },
    serif:     { name: 'Serif (Charter / Georgia)', family: 'Charter, "Iowan Old Style", Georgia, "Times New Roman", serif' },
  };

  const SIZE_MIN = 12;
  const SIZE_MAX = 22;
  const DEFAULTS = Object.freeze({ theme: 'default', font: 'system', size: 14 });

  const normalize = (value = {}) => {
    const settings = { ...DEFAULTS, ...(value && typeof value === 'object' ? value : {}) };
    if (!THEMES[settings.theme]) settings.theme = DEFAULTS.theme;
    if (!FONTS[settings.font]) settings.font = DEFAULTS.font;
    settings.size = Math.min(SIZE_MAX, Math.max(SIZE_MIN, Number(settings.size) || DEFAULTS.size));
    return { theme: settings.theme, font: settings.font, size: settings.size };
  };

  const merge = (settings, patch) => normalize({ ...settings, ...patch });

  const bg = settings => THEMES[normalize(settings).theme].bg;

  const isLight = hex => {
    const n = parseInt(hex.slice(1), 16);
    return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 150;
  };

  const isMono = fontKey => /monospace/.test(FONTS[fontKey].family);

  const apply = (element, value) => {
    const settings = normalize(value);
    const theme = THEMES[settings.theme];
    const light = isLight(theme.bg);
    const style = element.style;
    ['bg', 'fg', 'muted', 'border', 'surface', 'accent', 'link'].forEach(key => style.setProperty('--' + key, theme[key]));
    style.setProperty('--warn', light ? '#b35900' : '#d29922');
    style.setProperty('--font', FONTS[settings.font].family);
    style.setProperty('--size', settings.size + 'px');
    style.colorScheme = light ? 'light' : 'dark';
    if (isMono(settings.font)) delete element.dataset.prose;
    else element.dataset.prose = '';
    return settings;
  };

  // Font có trên máy không: so độ rộng chữ với font dự phòng
  let probeContext = null;
  const hasFont = name => {
    try {
      probeContext = probeContext || document.createElement('canvas').getContext('2d');
      const sample = 'mmmmmmmmmmlli1WQ@#';
      return ['monospace', 'serif', 'sans-serif'].some(fallback => {
        probeContext.font = '32px ' + fallback;
        const base = probeContext.measureText(sample).width;
        probeContext.font = '32px "' + name + '", ' + fallback;
        return probeContext.measureText(sample).width !== base;
      });
    } catch {
      return true;
    }
  };

  const css = (scope = '') => {
    const S = (scope ? scope + ' ' : '') + '.sc-settings';
    return [
      S + '{position:absolute;top:100%;right:16px;z-index:3;width:400px;max-width:calc(100vw - 32px);max-height:calc(100vh - 120px);overflow:auto;margin-top:6px;padding:12px;box-sizing:border-box;background:var(--bg);color:var(--fg);border:1px solid var(--border);border-radius:6px;box-shadow:0 8px 24px rgba(0,0,0,.4);font:13px/1.4 ui-monospace,Menlo,Consolas,monospace;text-align:left;cursor:default}',
      S + '[hidden]{display:none !important}',
      S + ' *{box-sizing:border-box}',
      S + ' button{all:unset;box-sizing:border-box;cursor:pointer;padding:6px 10px;background:var(--surface);color:var(--fg);border:1px solid var(--border);border-radius:4px;font-size:13px;line-height:1.3}',
      S + ' button:hover{border-color:var(--muted)}',
      S + ' .sc-set-head{color:var(--muted);margin:4px 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.05em}',
      S + ' .sc-set-head:not(:first-child){margin-top:16px}',
      S + ' .sc-themes{display:grid;grid-template-columns:1fr 1fr;gap:6px}',
      S + ' .sc-theme{display:flex;align-items:center;gap:8px;padding:6px 8px}',
      S + ' .sc-swatch{width:30px;height:20px;flex:none;border-radius:3px;border:1px solid rgba(128,128,128,.4);display:flex;align-items:center;justify-content:space-evenly}',
      S + ' .sc-swatch i{width:6px;height:6px;border-radius:50%}',
      S + ' .sc-fonts{display:flex;flex-direction:column;gap:4px}',
      S + ' .sc-font{display:flex;justify-content:space-between;font-size:14px}',
      S + ' .sc-font small{color:var(--muted);font:11px ui-monospace,Menlo,monospace}',
      S + ' .sc-theme.is-active,' + S + ' .sc-font.is-active{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}',
      S + ' .sc-size{display:flex;align-items:center;gap:8px}',
      S + ' .sc-size span{min-width:44px;text-align:center}',
    ].join('\n');
  };

  const el = (tag, parent, { cls, text, title, style } = {}) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (text) element.textContent = text;
    if (title) element.title = title;
    if (style) Object.assign(element.style, style);
    parent.appendChild(element);
    return element;
  };

  const btn = (parent, text, options = {}) => {
    const element = el('button', parent, { text, ...options });
    element.type = 'button';
    return element;
  };

  // get(): cài đặt hiện tại · onChange(patch): người dùng chọn -> nơi gọi merge, áp, lưu rồi gọi refresh()
  const panel = ({ parent, get, onChange }) => {
    const root = el('div', parent, { cls: 'sc-settings' });
    root.hidden = true;

    el('div', root, { cls: 'sc-set-head', text: 'Theme' });
    const themeGrid = el('div', root, { cls: 'sc-themes' });
    const themeButtons = {};
    Object.entries(THEMES).forEach(([key, theme]) => {
      const item = btn(themeGrid, '', { cls: 'sc-theme', title: theme.name });
      const swatch = el('span', item, { cls: 'sc-swatch', style: { background: theme.bg } });
      [theme.fg, theme.accent, theme.link].forEach(color => el('i', swatch, { style: { background: color } }));
      el('span', item, { text: theme.name });
      item.onclick = () => onChange({ theme: key });
      themeButtons[key] = item;
    });

    el('div', root, { cls: 'sc-set-head', text: 'Font' });
    const fontList = el('div', root, { cls: 'sc-fonts' });
    const fontButtons = {};
    Object.entries(FONTS).forEach(([key, font]) => {
      const item = btn(fontList, '', { cls: 'sc-font' });
      el('span', item, { text: font.name, style: { fontFamily: font.family } });
      item.onclick = () => onChange({ font: key });
      fontButtons[key] = item;
    });

    el('div', root, { cls: 'sc-set-head', text: 'Cỡ chữ' });
    const sizeRow = el('div', root, { cls: 'sc-size' });
    btn(sizeRow, 'A−').onclick = () => onChange({ size: get().size - 1 });
    const sizeLabel = el('span', sizeRow);
    btn(sizeRow, 'A+').onclick = () => onChange({ size: get().size + 1 });
    btn(sizeRow, 'Mặc định').onclick = () => onChange({ ...DEFAULTS });

    const refresh = () => {
      const settings = normalize(get());
      Object.entries(themeButtons).forEach(([key, item]) => item.classList.toggle('is-active', key === settings.theme));
      Object.entries(fontButtons).forEach(([key, item]) => item.classList.toggle('is-active', key === settings.font));
      sizeLabel.textContent = settings.size + 'px';
    };

    // Dò font lần đầu mở bảng (canvas: không làm chậm lúc mở lớp phủ)
    let probed = false;
    const show = (visible = root.hidden) => {
      root.hidden = !visible;
      if (visible && !probed) {
        probed = true;
        Object.entries(FONTS).forEach(([key, font]) => {
          if (font.probe && !hasFont(font.probe)) el('small', fontButtons[key], { text: 'chưa cài' });
        });
      }
      if (visible) refresh();
      return visible;
    };

    refresh();
    return { panel: root, refresh, show, isOpen: () => !root.hidden };
  };

  globalThis.Look = Object.freeze({
    THEMES, FONTS, DEFAULTS, SIZE_MIN, SIZE_MAX,
    normalize, merge, bg, apply, css, panel,
  });
})();
