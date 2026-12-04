# Áp vào một extension

Cơ chế nằm trong **một file**: [`src/page-cover.js`](../../src/page-cover.js), không phụ thuộc lớp phủ
nào — extension khác muốn dùng thì chép nguyên file vào `src/` của nó. Phần riêng của mỗi extension (lớp phủ
nào, màu che, trang nào dùng, SPA của site) viết ở content script.

## Manifest

Content script chạy ở `document_start`, `page-cover.js` đứng đầu (thêm vào `scripting.executeScript` ở
background luôn):

```json
"content_scripts": [{
  "matches": ["<all_urls>"],
  "js": ["src/page-cover.js", "src/overlay.js", "src/content.js"],
  "run_at": "document_start",
  "all_frames": false
}]
```

Core lớp phủ chỉ được **định nghĩa** API lúc nạp, không chạm DOM cho tới khi `open()`, và phải **gắn lớp phủ
vào `<html>`** (lớp che ẩn `body` bằng `opacity: 0`).

## Mẫu content script

```js
const pc = PageCover({                      // gọi NGAY khi content script chạy: chặn vẽ trong đó
  id: 'x',
  overlay: {
    open: ({ theme, onClose }) => Overlay.open({ theme, onClose }),
    close: () => Overlay.close(),
    isOpen: () => Overlay.isOpen(),
  },
  query: () => send({ type: 'x:query' }),   // -> { enabled, theme }
  background: theme => BG[theme],           // = nền lớp phủ
  onUserClose: () => send({ type: 'x:set', enabled: false }),
  applies: () => true,                      // tuỳ chọn: trang nào dùng lớp phủ
  waitContent: async () => {},              // tuỳ chọn: chờ nội dung sau DOMContentLoaded
});

// message từ background: x:open -> pc.setEnabled(true); pc.open(theme)
//                         x:close -> pc.setEnabled(false); pc.close()
// SPA đã đổi URL -> pc.reopen()     SPA sắp đổi URL -> pc.isEnabled() && pc.cover()
pc.sync();
```

Bản đầy đủ: [`src/content.js`](../../src/content.js)
(một PageCover, chọn lớp phủ ReadMode / YouTubeView theo trang).

## Background

Cờ theo tab, như `src/background.js`:

- `chrome.storage.session`, key `tab:<id>` — sống qua lúc service worker dừng, mất khi đóng trình duyệt.
- `query` trả `{ enabled }` cho `sender.tab.id`; `set` khi người dùng thoát.
- `tabs.onCreated`: tab có `openerTabId` đang bật → bật (Cmd+click, `target=_blank`).
- `tabs.onRemoved`: xoá key.
- Bấm icon trên tab mở trước khi cài: `ping` không trả lời → `scripting.executeScript` chèn script.

## Checklist

- [ ] Dùng `PageCover` từ bản chép của `src/page-cover.js`, không tự viết lại.
- [ ] `run_at: "document_start"`, `PageCover(...)` gọi trước mọi `await`.
- [ ] Màu che = màu nền lớp phủ, theo theme hiện tại; đổi theme thì `cover()` lại.
- [ ] Lớp phủ gắn vào `<html>`, không phải `<body>` (lớp che có `body{opacity:0}`).
- [ ] `z-index` che < `z-index` lớp phủ.
- [ ] Cờ và theme đọc **song song, trước** `DOMContentLoaded`; từ `DOMContentLoaded` tới `Overlay.open()`
      không có `await` nào phải chờ I/O (mỗi nhịp async là một cơ hội trình duyệt vẽ khung trống).
- [ ] SPA chuyển vào trang cần lớp phủ: che từ sự kiện *bắt đầu* chuyển trang (YouTube: `yt-navigate-start`),
      không đợi sự kiện *xong*.
- [ ] `release()` chỉ sau khi `Overlay.open()` trả về thành công; thất bại → `uncover()`.
- [ ] Không bật / không hỏi được background → `uncover()` ngay.
- [ ] Lưới an toàn: hết giờ mà chưa mở → `uncover()`.
- [ ] `onClose` của lớp phủ → `uncover()`; lý do `'user'` → báo background tắt cờ tab.
- [ ] bfcache: `pageshow` với `event.persisted` → `sync()` (content script không chạy lại).

## Các bẫy đã gặp

### Không đọc được CSS đăng ký lúc `document_start`
CSS đăng ký bằng `chrome.scripting.registerContentScripts` **chưa áp** khi JS content script chạy ở
`document_start` → không dùng CSS custom property làm cờ đồng bộ được. Vì vậy `hold()` chặn vô điều kiện
rồi nhả khi đã biết cờ.

### SPA
pushState không tạo document mới → không chặn vẽ được. Khi trích lại cho URL mới:

`pc.reopen()`: `overlay.close()` (onClose gỡ che) rồi `cover()` lại **ngay trong cùng nhịp** (không await
giữa hai lệnh), rồi mở lại.

Lớp phủ YouTube không tự đóng khi chuyển video (core tự tải lại trong lớp phủ), nên không cần.

### Hai extension tự viết cơ chế riêng → lệch hành vi
Bản trước, mỗi extension chép mẫu rồi sửa riêng: crawler gắn lớp phủ vào `<body>` nên bỏ `body{opacity:0}`,
rồi lại đổi thời điểm mở. Kết quả: readmode không chớp, crawler còn nháy. Vì vậy gom về `src/page-cover.js`.

### Cờ toàn cục đăng ký CSS cho mọi trang
Bản thử đầu (`registerContentScripts` + `persistAcrossSessions: true`) che **mọi tab** và **sống qua lần mở
lại trình duyệt**. Extension nào từng dùng cách này phải gỡ trong `runtime.onInstalled`:

```js
chrome.scripting.unregisterContentScripts({ ids: ['cover'] }).catch(() => {});
```

### Test với Playwright `context.newPage()`
Tab mở bằng `newPage()` có `openerTabId` trỏ về tab đang mở → **thừa hưởng cờ**. Muốn kiểm tra tab không
liên quan, tạo tab bằng `chrome.tabs.create()` trong service worker.
