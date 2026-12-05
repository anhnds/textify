# Đo chớp

[`tools/flash-test.js`](tools/flash-test.js) chạy Chromium có cài extension, bật cờ cho một tab, click
link trong lớp phủ sang trang đích (nền đỏ, tải chậm 1.2s), quay từng khung hình và in dòng thời gian.

## Cài (một lần, ngoài repo)

```sh
mkdir -p /tmp/flash-test && cd /tmp/flash-test
npm init -y >/dev/null && npm i playwright pngjs
npx playwright install chromium     # hoặc truyền CHROME=<đường dẫn Chrome for Testing>
```

## Chạy

```sh
cd /tmp/flash-test
node <repo>/docs/covering/tools/flash-test.js <repo> cross
node <repo>/docs/covering/tools/flash-test.js <repo> same
```

Biến môi trường:

| Biến | Mặc định | |
|---|---|---|
| `OVERLAY` | `#readmode-extension` | selector lớp phủ (shadow host) chứa link để click |
| `COVER_RGB` | `0,0,0` | màu nền che, để nhận ra "nền trống" |
| `CHROME` | Chromium của Playwright | đường dẫn trình duyệt |

## Đọc kết quả

```
  +0ms lớp phủ có chữ
  +1250ms lớp phủ có chữ          <- chỉ có dòng này: không chớp
same | frames: 2 | overlay on B: true | đỏ: 0 | trống: 0
paint on B: first-paint@1260, first-contentful-paint@1260
tab khác: overlay=false, first-paint@52
```

- **đỏ > 0** → trang đích lộ ra.
- **trống > 0** / có dòng `nền trống` → khung trống (chưa chặn vẽ được).
- `first-paint` của trang đích ≈ lúc lớp phủ mở → chặn vẽ có hiệu lực; ~30ms → không.
- `tab khác` phải `overlay=false` và first-paint vài chục ms (tab tạo bằng `chrome.tabs.create`, không
  có opener).

Cờ được bật bằng cách ghi `tab:<id>` vào `chrome.storage.session` — đúng định dạng của
Textify. Extension khác định dạng thì sửa hàm `enableTab()` trong script.

## Hạn chế

Headless: screencast là khung hình **renderer** sinh ra, không phải thứ compositor của cửa sổ thật hiển
thị. Script chứng minh trang đích không vẽ khung nào trước lúc lớp phủ mở; còn cửa sổ thật có giữ khung
cũ suốt thời gian đó hay không (giới hạn paint holding) phải xem bằng mắt.

## Cửa sổ thật

[`tools/real-test.js`](tools/real-test.js) mở Chromium **có giao diện**, quay vùng cửa sổ bằng `screencapture -v`
(thấy đúng thứ compositor hiển thị) và tách khung bằng [`tools/frames.swift`](tools/frames.swift). Trang thử do
[`tools/slow-server.js`](tools/slow-server.js) phục vụ: nền đỏ, trễ phần thân (`?d=`) hoặc trễ byte đầu
(`&mode=ttfb`). Cách chạy ở đầu file; cần quyền Screen Recording, không đụng màn hình lúc chạy.
`REPEAT=10` lặp trang nhanh để đo tần suất lộ khung. Chrome bản thường (137+) không nhận `--load-extension`,
nên dùng Chrome for Testing.
