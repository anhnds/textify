# Textify extension

Extension (Chrome/Edge, MV3) đọc web dạng chữ, gộp từ hai extension cũ (script-crawler + readmode):

- **YouTube**: lớp phủ Textify — trang danh sách video dạng chữ, trang chi tiết có playlist + bản chép lời.
- **Mọi trang khác**: read mode — trang chỉ còn chữ, link và ô nhập.

Có **chế độ giữ theo tab**: bật một lần, sang trang khác trong tab (click link, back/forward, tải lại,
SPA đổi URL) vẫn ở lớp phủ. Hai lớp phủ dùng chung thanh đầu trang kiểu `$ read … [t] giao diện [esc] thoát`
và chung một bộ theme / font / cỡ chữ.

## Cài

1. `chrome://extensions` → bật **Developer mode**
2. **Load unpacked** → chọn thư mục gốc của repo này (có `manifest.json`)
3. (tuỳ chọn) ghim icon; đổi phím tắt ở `chrome://extensions/shortcuts`

## Dùng chung

| Thao tác | Kết quả |
|---|---|
| Bấm icon / `Alt+Shift+T` (hoặc `Alt+Shift+R`) | Bật/tắt cho tab hiện tại (badge `ON`) |
| Đang bật, click link / back / forward / tải lại | Trang mới tự mở lớp phủ |
| Mở link sang tab mới từ tab đang bật | Tab mới cũng bật |
| `[t] giao diện` / phím `t` | Bảng chọn theme (13 theme: Dracula, Nord, Tokyo Night, Catppuccin, One Dark, Monokai, Gruvbox, GitHub, Solarized, Giấy…), font, cỡ chữ |
| `Esc` / `[esc] thoát` | Đóng bảng giao diện / bỏ focus ô đang gõ / đóng **và tắt** chế độ cho tab |

- Giao diện là **một config chung** trong `chrome.storage.local` (key `look`) cho mọi trang và mọi tab
  (YouTube lẫn read mode), đọc mỗi lần tải trang. Đổi ở tab nào thì lưu ngay; tab khác đang mở áp config
  mới khi tải lại / sang trang. Lớp che lúc tải trang lấy màu nền theme đang chọn. Không đọc `localStorage`
  của trang (cài đặt cũ của script-crawler trên youtube.com bị bỏ qua).
- Font: chỉ dùng font **cài trên máy**; font chưa cài ghi "chưa cài" và trình duyệt dùng font dự phòng.
  Chọn font không phải mono (Sans, Inter, Serif…) thì read mode đọc kiểu reader: cột hẹp, bỏ dấu `#` của tiêu đề.

## YouTube

- **Chi tiết** (`/watch`): bên trái playlist, bên phải panel bản chép lời (bật/tắt bằng `[c] chép lời`
  hoặc phím `c`; **mặc định tắt**, nhớ theo tab bằng `sessionStorage`). Tắt thì không lấy bản chép lời và
  playlist chiếm hết chiều ngang.
- **Danh sách** (mọi trang YouTube khác: trang chủ, kết quả tìm kiếm, kênh, playlist, đăng ký…): danh sách
  video dạng chữ (tiêu đề, kênh, lượt xem, thời lượng; nhãn `[Shorts]` `[Playlist]` `[Kênh]`). Cuộn xuống
  tự tải thêm.

| Thao tác | Kết quả |
|---|---|
| Click video (playlist hoặc danh sách) | Chuyển trang trong lớp phủ |
| Cmd/Ctrl+click | Mở tab mới, tab mới cũng bật |
| `← lùi` / `⌂ trang chủ` | Quay lại / trang chủ YouTube |
| Thanh search ở đáy, phím `/` để focus, `Enter` để tìm | Tìm trên YouTube, kết quả hiện ở trang danh sách |
| `[c] chép lời` / phím `c` | Hiện / ẩn panel bản chép lời (bật lần đầu thì lấy bản chép lời) |
| Thanh **đang phát** (đáy trang, trên ô search) | `▶/⏸` hoặc phím `k`: phát/dừng; `⏮ ⏭` hoặc `SHIFT+p`/`SHIFT+n`: bài trước/tiếp (khi có playlist); `j`/`l`: lùi/tới 10s; click thanh tiến độ: tua tới đó; `m`: tắt/bật tiếng (🔇) |
| Thanh đang phát, chỉ ở trang danh sách (khi YouTube bật miniplayer) | click tiêu đề / `⤢ Mở`: về trang video; `✕`: tắt miniplayer |

- Thanh **đang phát** hiện ở trang chi tiết (`/watch`) khi video đã tải, kể cả lúc đang dừng; ở trang danh sách khi
  YouTube bật miniplayer. Đang quảng cáo thì tiêu đề có nhãn `[QC]` (không tua được; không có nút bỏ qua — YouTube
  chỉ nhận click thật trên nút Skip).

- Nút **📋 Copy** nằm trong panel bản chép lời, chỉ hiện khi video có nút "Hiện bản chép lời". Không tự copy
  vào clipboard, chỉ copy khi bấm nút.
- Bản chép lời (hiện và copy) mỗi đoạn một dòng `0:13 câu…`; video có chương thì tên chương là một dòng riêng,
  có dòng trống phía trước. Đọc được cả panel chép lời kiểu mới và kiểu cũ của YouTube.
- Panel chép lời **đồng bộ với video**: tô nền đoạn đang nói và tự cuộn theo; click một đoạn (hoặc tên chương)
  để tua tới đó — đang bôi đen chữ thì không tua. Tự cuộn panel (chuột, phím) thì ngừng theo; bấm `↓ theo dõi`
  để theo lại. Đang quảng cáo thì giữ nguyên đoạn cũ.
- Shorts mở bằng trình phát thường (`/watch?v=`) để có trang chi tiết.

## Trang khác (read mode)

Phím: `j/k` cuộn · `g/G` đầu/cuối · `f` bài viết/toàn trang · `e` mở rộng · `t` giao diện · `s` config.
Trang có config thêm: `n/p` trang sau/trước · `/` ô search ở đáy · phím của từng `actions`.

### Config theo trang (`[s]`)

Mỗi trang có thể khai báo selector thay vì viết code (chi tiết schema:
[`docs/site-config.md`](docs/site-config.md)):

```json
{
  "id": "hn",
  "scope": "#hnmain",
  "hide": [".votearrow"],
  "expand": ["a.togg"],
  "ready": ".athing",
  "nav": { "home": "/", "next": "a.morelink" },
  "search": { "input": "input[name=q]", "url": "https://hn.algolia.com/?q={q}" },
  "actions": [{ "key": "x", "label": "mới", "click": "a[href=newest]" }],
  "pages": [{ "path": "^/item", "scope": ".comment-tree" }]
}
```

- Config đi kèm: `src/sites.js` (`BUILTIN`: YouTube, Hacker News, Wikipedia).
- Config của bạn: bấm `[s] config` (phím `s`) → sửa JSON → **Lưu**: lưu vào `chrome.storage.local`
  (khoá `sites`, theo host), lớp phủ mở lại ngay. Gộp theo trường với built-in; `null` = tắt trường đó.
  Bảng hiện lỗi (selector hỏng, trường lạ) và số phần tử khớp của từng selector trên trang hiện tại.
  **Copy cho sites.js** chép config đã gộp để dán vào `BUILTIN`.

- **`[e] mở rộng`**: bấm lần lượt mọi thứ đang thu gọn trên trang gốc (`<details>`, accordion
  `aria-expanded="false"`, nút "xem thêm / read more", từng tab trong nhóm tab) rồi **đọc lại cả trang**
  để nội dung vừa mở nằm đúng chỗ. Accordion chỉ mở một mục mỗi lúc thì phần của các mục đã tự đóng lại
  được nối ở cuối. Thoát thì đóng lại những gì đã mở.
- Trang SPA đổi URL (pushState, popstate): đọc lại cho trang mới (đổi `#hash` thì không).
- Trang tự thêm nội dung (cuộn tải thêm…): tự nối vào cuối.

Bố cục trong lớp phủ theo quy ước phổ biến của web, không riêng trang nào:

| Trên trang gốc | Trong read mode |
|---|---|
| `role=alert/note/status`, class `alert`/`warning`/`callout`/`notice`…, hộp viền mở đầu bằng "Lưu ý:" / "Warning:"… | Khung màu cảnh báo, nhãn `! lưu ý` / `! cảnh báo` |
| `nav`, `aside`, header/footer của trang, sidebar, related, comments, toc, share, ads | Khung nét đứt, nhãn `điều hướng` / `phụ` / `liên quan`… |
| `blockquote`, khối chỉ có viền trái | Thanh dọc bên trái (lồng nhiều cấp) |
| `hr`, viền trên/dưới, các `article` liền nhau | Đường kẻ ngang |
| Khối có viền 4 cạnh khác | Khung thường |
| Khoảng trống giữa các dòng | Xuống dòng (sát) / đoạn mới / cách quãng — đo trên trang gốc |

## Chống chớp khi tải trang

`src/content.js` chạy lúc `document_start`: chặn trình duyệt vẽ trang (`<link rel=expect blocking=render>`),
hỏi background tab này có bật không, bật thì phủ màu nền theme và mở lớp phủ lúc `DOMContentLoaded`
(read mode chờ thêm tới khi trang có chữ, tối đa 2,5s) rồi mới nhả — khung hình đầu tiên đã là lớp phủ.
Tab không bật: nhả sau vài ms. Cơ chế: `src/page-cover.js`. Chi tiết: [`docs/covering/`](docs/covering/).

## Cấu trúc

- `src/page-cover.js` — chống chớp (`PageCover`)
- `src/look.js` — theme / font / cỡ chữ + bảng chọn, dùng chung hai lớp phủ (`Look`)
- `src/sites.js` — config theo trang: built-in, khớp host / path, gộp với config người dùng, kiểm tra (`Sites`)
- `src/tray.js` — thanh đầu / đáy vẽ từ config: điều hướng, search, actions, bảng `[s]` và `[t]` (`Tray`)
- `src/youtube.js` — lớp phủ YouTube (`YouTubeView.open/close/isOpen`)
- `src/readmode.js` — lớp phủ read mode (`ReadMode.open/close/isOpen`)
- `src/content.js` — chọn lớp phủ theo trang, nối với background, SPA (YouTube: `yt-navigate-*`; trang khác: pushState/popstate), bfcache
- `src/background.js` — trạng thái bật theo tab (`chrome.storage.session`), icon, phím tắt,
  `webNavigation.onHistoryStateUpdated`, tab mới thừa hưởng từ tab gốc

## Test

`tools/site-test.js` chạy Chromium có cài extension trên vài trang mẫu (server cục bộ), kiểm tra config trang
(scope, hide, expand, ready, nav, search, actions, bảng `[s]`):

```sh
mkdir -p /tmp/textify-test && cd /tmp/textify-test && npm init -y >/dev/null && npm i playwright
npx playwright install chromium
node <repo>/tools/site-test.js <repo> "$(node -e "console.log(require('playwright').chromium.executablePath())")"
```

Đo chớp khi chuyển trang: [`docs/covering/testing.md`](docs/covering/testing.md).

## Hướng phát triển

Config theo trang (read mode base + config + tray): [`docs/site-config.md`](docs/site-config.md).
Config tự suy từ SEO (JSON-LD, `rel=next`, breadcrumb…), ô input nhiều mode, trải phẳng UI phức tạp:
[`docs/auto-config.md`](docs/auto-config.md).

## Giới hạn

- Không chạy trên `chrome://`, Chrome Web Store, trình xem PDF (badge hiện `×`).
- Trạng thái theo tab mất khi đóng trình duyệt (cố ý: dùng `storage.session`).
- YouTube: selector bám theo DOM hiện tại (`ytd-rich-item-renderer`, `yt-lockup-view-model`, miniplayer…);
  YouTube đổi giao diện thì cần sửa trong `src/youtube.js`.
- Gỡ hai extension cũ (Read Mode, Script Crawler) trước khi cài, để không chồng hai lớp phủ.
