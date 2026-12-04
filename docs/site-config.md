# Textify: config theo trang (A + C + T)

Nghiên cứu cách tách Textify thành 3 phần để mỗi trang chỉ cần **khai báo** (selector) thay vì viết code:

```
trang bất kỳ = A (read mode base) + C<trang> + T<mặc định>
YouTube      = A + C<youtube> + T<youtube>
```

- **A — base**: trích DOM → dòng chữ, ô nhập proxy, cuộn tải thêm, `[e] mở rộng`, theme (`Look`). Đã có: `readmode.js`.
- **C — config**: dữ liệu thuần (JSON được), mô tả trang này khác trang chung ở đâu: vùng đọc, ô search,
  nút submit, trang sau/trước, danh sách item… Không chứa code.
- **T — tray**: khung điều khiển quanh nội dung: thanh đầu (`$ read host … [t] [esc]`), thanh đáy (search),
  phím tắt. `T<mặc định>` vẽ từ C; `T<youtube>` là code riêng (chép lời, miniplayer).

## 1. Hiện trạng: những gì đang "cứng"

| Chỗ | Đang làm gì | Thuộc phần |
|---|---|---|
| [`content.js:22`](../src/content.js) | `isYouTube ? YouTubeView : ReadMode` — chọn theo hostname | chọn C/T |
| [`content.js` `waitContent`](../src/content.js) | chờ `body.innerText ≥ 200` ký tự, tối đa 2,5s | C: `ready` |
| [`readmode.js` `findArticle`](../src/readmode.js) | đoán `article` / `main` | C: `scope` |
| [`readmode.js` `EXPAND_TEXT`](../src/readmode.js) | regex chữ "xem thêm / read more" | C: `expand` |
| [`readmode.js` thanh `.bar`](../src/readmode.js) | `$ read`, host, `[f]`, `[e]`, `[t]`, `[esc]` | T |
| [`readmode.js` `ACTIONS`](../src/readmode.js) | phím `j k g G f e t Esc` | T + C: `keys` |
| [`youtube.js` `FEED_ITEM`, `FEED_MORE`, `readFeedItem`](../src/youtube.js) | selector ô video + cách đọc tiêu đề/kênh/thời lượng | **C** (đã là dữ liệu, chỉ đang nằm trong code) |
| [`youtube.js` `runSearch`, `goHome`, thanh `.sc-foot`](../src/youtube.js) | ô search ở đáy, Enter → submit form của YouTube | C: `search`, `nav.home` + T |
| [`youtube.js` chép lời, playlist, `MINI`](../src/youtube.js) | logic riêng YouTube, nhiều bước chờ | T<youtube> (code) |

Nhận xét chính: **phần "trang danh sách" của YouTube thực chất là một kiểu hiển thị chung** (item → tiêu đề,
link, meta; cuộn → bấm "tải thêm"). Nếu đưa nó vào A như một chế độ `list` điều khiển bằng C, thì Hacker News,
Reddit, trang kết quả tìm kiếm, danh sách sản phẩm… đều dùng được, và phần code riêng của YouTube co lại còn
`/watch` + miniplayer.

## 2. Schema C

Mọi trường đều tuỳ chọn. Config rỗng `{}` = hành vi hiện tại (đoán hoàn toàn).

```js
{
  id: 'hn',                                   // tên ngắn, hiện trên thanh đầu: "$ read hn"
  match: ['news.ycombinator.com'],            // host (khớp cả subdomain); hoặc { host, path: '^/item' }

  // --- đọc (A dùng) ---
  ready: '.athing',                           // có selector này là trang đã sẵn sàng (thay ngưỡng 200 ký tự)
  scope: '#hnmain',                           // vùng "bài viết" cho phím f (thay findArticle)
  hide: ['.votearrow', 'img[src*="s.gif"]'],  // bỏ khi trích
  expand: ['a.togg[n]'],                      // phím e bấm thêm những cái này (ngoài details / aria-expanded)

  // --- điều hướng (T dùng) ---
  nav: {
    home: '/',                                // URL hoặc selector link
    next: 'a.morelink',                       // trang sau  -> nút [n], phím n
    prev: null,
  },
  search: {                                   // có thì T vẽ ô search ở đáy, phím / để focus
    input: 'input[name="q"]',                 // ô search của trang: điền rồi submit (giữ SPA)
    submit: 'form[action*="search"] button',  // không có: Enter / form.requestSubmit()
    url: 'https://hn.algolia.com/?q={q}',     // dự phòng khi không có input (hoặc chỉ dùng url)
  },
  actions: [                                  // nút thêm trên thanh đầu, bấm = click phần tử gốc
    { key: 'r', label: 'làm mới', click: 'a[href="news"]' },
  ],

  // --- chế độ danh sách (A có thêm renderer "list") ---
  list: {
    item: 'tr.athing',
    title: '.titleline > a',                  // chữ của tiêu đề
    link: '.titleline > a',                   // href (mặc định = title)
    meta: ['+ tr .score', '+ tr .hnuser', '+ tr .age'],   // "+ " = lấy ở phần tử anh em kế tiếp
    more: 'a.morelink',                       // cuộn tới cuối thì bấm (hoặc nav.next)
  },
  pages: [                                    // ghi đè theo đường dẫn, gộp nông vào config cha
    { path: '^/item', list: null, scope: '.comment-tree' },
  ],

  tray: 'default',                            // 'default' | 'youtube' (T bằng code)
}
```

Quy tắc chọn renderer: trang khớp `list` (và có ≥ 1 item) → hiện danh sách; không thì đọc như read mode.
`[f]` chuyển qua lại danh sách ↔ toàn trang, như hiện tại chuyển bài viết ↔ toàn trang.

### Ví dụ YouTube theo schema này

```js
{
  id: 'ytb',
  match: ['youtube.com'],
  tray: 'youtube',
  nav: { home: 'ytd-topbar-logo-renderer a#logo' },
  search: { input: 'input[name="search_query"]', url: '/results?search_query={q}' },
  list: {
    item: 'ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model, …',   // = FEED_ITEM
    title: '#video-title, a#video-title-link, h3',
    link: 'a[href^="/watch"], a[href^="/shorts/"], a[href^="/playlist"]',
    meta: ['ytd-channel-name #text', '#metadata-line span'],
    badge: '#time-status #text, [class*="BadgeShapeText"]',    // thời lượng, hiện bên phải
    more: 'ytd-continuation-item-renderer',
  },
  pages: [{ path: '^/watch$', list: null }],   // /watch: T<youtube> tự vẽ playlist + chép lời
}
```

Phần không đưa được vào C (vẫn là code trong `T<youtube>`): mở panel chép lời (bấm nút, chờ panel, kiểm tra
bản cũ), playlist bên trái `/watch`, thanh "đang phát" (miniplayer), nghe `yt-navigate-*`. Đó đúng là
"YouTube khó" như dự đoán: phần đó là **quy trình nhiều bước có chờ**, không phải selector.

## 3. Ghép config: lấy ở đâu, ưu tiên thế nào

```
DEFAULT ({})  ←  built-in (src/sites.js)  ←  của người dùng (chrome.storage.local "sites")  ←  pages[] khớp path
```

- `src/sites.js`: mảng config đi kèm extension (YouTube, vài trang hay dùng). Sửa = sửa file, reload extension.
- `chrome.storage.local.sites`: `{ [host]: config }` người dùng tự thêm / ghi đè, **không cần reload**:
  đọc song song với `look` lúc `document_start` (đã có sẵn chỗ trong `query()` của `content.js`).
- Gộp từng trường (field-level): user chỉ ghi `{ search: {...} }` thì phần còn lại vẫn lấy từ built-in.
  Giá trị `null` = tắt trường đó.
- `content.js` giải config một lần (`Sites.resolve(location)`), truyền vào `Overlay.open({ settings, site })`,
  và chọn `T` theo `site.tray` thay vì `isYouTube`. SPA đổi URL thì giải lại (vì `pages[]` theo path).

## 4. "Đổi C nhanh": 3 mức

1. **Sửa file** `src/sites.js`: cho config dùng lâu dài, commit vào repo.
2. **Bảng config trong lớp phủ** (phím `s`, cạnh `[t] giao diện`): textarea JSON của config trang hiện tại
   (đã gộp), sửa → `Lưu` ghi vào `storage.local.sites[host]` → lớp phủ mở lại ngay với config mới. Có nút
   `Xoá ghi đè` (về built-in) và `Copy` (để dán vào `sites.js`).
3. **Chọn bằng chuột (picker)**: trong bảng config, bấm `chọn` cạnh một trường (search.input, list.item, nav.next…)
   → lớp phủ tạm ẩn, rê chuột lên trang gốc thấy khung viền + selector + số phần tử khớp, click để nhận.
   - Selector sinh theo thứ tự ổn định: `#id` → `[data-testid]` / `[name]` / `[aria-label]` → tag + class
     ít đổi (bỏ class có số / hash kiểu `css-1x2y3`) → thêm cha gần nhất cho tới khi đủ đặc trưng.
   - Trường "một phần tử" (search.input, nav.next): selector phải khớp đúng 1.
   - Trường "nhiều phần tử" (list.item): click một item → tổng quát hoá (bỏ `:nth-child`, giữ class chung với
     anh em) cho tới khi khớp ≥ 3 phần tử giống nhau; hiện số khớp để người dùng nhận / chọn lại.
   - Trường con của list (title, link, meta): chọn bên trong một item → selector **tương đối** với item.

Mức 2 làm trước (rẻ, ít rủi ro, dùng ngay); mức 3 thêm sau khi schema ổn định.

## 5. T: tray mặc định vẽ từ C

Tách thanh đầu đang lặp ở hai nơi (`readmode.js` `.bar` và `youtube.js` `.sc-head`, CSS gần như giống nhau)
thành một module `tray.js`, cùng kiểu với `look.js`:

```js
const tray = Tray.mount({
  parent, site,                      // site: config đã giải
  prompt: '$ read',                  // '$ ' + (site.id || 'read')
  buttons: [...],                    // nút riêng của renderer: [f] phạm vi, [e] mở rộng, [c] chép lời...
  onAction: name => ...,             // 'back' | 'home' | 'next' | 'prev' | 'search' | action.key
});
// -> { head, foot, slot, keys: { [key]: fn }, setTitle(), setMeta() }
```

| Vùng | T<mặc định> | T<youtube> |
|---|---|---|
| Đầu trái | `$ read host` (+ `← lùi` `⌂` nếu có `nav.home`) | `$ ytb ← lùi ⌂ trang chủ` |
| Đầu phải | nút renderer + `actions[]` + `[n]/[p]` nếu có `nav` + `[s] config` `[t]` `[esc]` | `[c] chép lời` `[t]` `[esc]` |
| Đáy | ô search nếu có `search` | ô search + thanh "đang phát" |
| Phím | `j k g G f e t s / n p` + `actions[].key` | thêm `c`, `k`, `Shift+N/P` |

`T<youtube>` = `T<mặc định>` + slot riêng (miniplayer) + vài phím. Như vậy YouTube cũng dùng chung thanh đầu
và search, chỉ giữ code cho phần thật sự riêng.

## 6. Lộ trình đề xuất

Mỗi bước tự chạy được, không phá hành vi hiện tại. **Đã làm: bước 1–4** (`src/sites.js`, `src/tray.js`, read mode
đọc `scope` / `hide` / `expand`, `content.js` đọc `ready` và chọn lớp phủ theo `site.tray`). YouTube vẫn dùng thanh
đầu / đáy riêng trong `youtube.js`; chuyển sang `Tray` cùng lúc với bước 5.

1. **`sites.js` + resolve**: `Sites.resolve(location)` (match host/path, gộp built-in + storage). `content.js`
   chọn overlay theo `site.tray`. Chưa đổi hành vi nào.
2. **A đọc C**: `ready` (trong `waitContent`), `scope` (thay `findArticle` nếu có), `hide`, `expand`.
   Toàn là chỗ đã có hàm riêng, sửa nhỏ.
3. **`tray.js`**: tách thanh đầu dùng chung; thêm `nav` (`[n]` `[p]` `⌂`), `search` ở đáy, `actions`.
4. **Bảng config `[s]`** (JSON, lưu `storage.local.sites`): từ đây đổi C không cần sửa code.
5. **Renderer `list` trong A**: viết lại phần danh sách của `youtube.js` theo `site.list`, rồi cho YouTube
   dùng nó (bỏ `readFeed` / `renderFeed` riêng). `youtube.js` còn `/watch` + miniplayer.
6. **Picker** chọn selector bằng chuột.

## 7. Rủi ro / cần quyết

> Hướng tiếp: suy C tự động từ tín hiệu SEO để đa số trang không cần config tay — [`auto-config.md`](auto-config.md).


- **Selector gãy** khi trang đổi giao diện: hiện `config: 0 khớp` trên thanh đầu khi selector không ra gì,
  và tự rơi về đoán (A thuần) thay vì trang trắng.
- **Config người dùng là dữ liệu, không phải code**: không cho `eval` / hàm trong JSON. Cần biến đổi
  (vd. bỏ tiền tố "(12) " khỏi title) thì thêm trường khai báo (`strip: '^\\(\\d+\\)\\s*'`), không thêm JS.
- **Đồng bộ giữa máy**: `storage.local` chỉ một máy. Muốn mang theo thì `storage.sync` (giới hạn 8 KB / mục,
  100 KB tổng: đủ cho vài chục trang) hoặc nút export/import JSON.
- **Cần chọn**: renderer `list` (bước 5) có nên làm không, hay chỉ cần C cho read mode + tray (bước 1–4)?
  Bước 5 là phần lớn nhất nhưng là thứ giúp "trang danh sách kiểu YouTube" dùng được cho trang khác.
