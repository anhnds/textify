# Các cách đã thử

Kịch bản đo chung ([testing.md](testing.md)): trang A có lớp phủ → click link sang trang B (nền **đỏ**,
HTML trả về rải rác trong 1.2s). Quay từng khung hình (CDP screencast), phân loại: *lớp phủ có chữ* /
*nền trống* / *trắng* / *đỏ (B lộ)*. Cùng origin (cổng 4101 → 4101) và khác origin (4101 → 4102).

## 0. Mở lớp phủ ở `document_idle` (ban đầu)

B vẽ, rồi lớp phủ mới đè lên → **B lộ** tới lúc content script chạy. Đo `readmode-extension` ở
commit `c0a87f3` bằng chính [`tools/flash-test.js`](tools/flash-test.js) (đối chứng cho công cụ đo):

| | Khung |
|---|---|
| +0ms | trắng |
| +33ms | lớp phủ A |
| +50ms | **đỏ — trang B lộ** |
| +1217ms | lớp phủ B |

`first-paint` của B @56ms.

## 1. Cờ `sessionStorage` + JS chèn `<style>` lúc `document_start`

`script-crawler` bản đầu (`early.js`): đọc cờ đồng bộ trong `sessionStorage`, có thì chèn style phủ đen.

- `sessionStorage` **theo origin** → link sang tên miền khác mất cờ → B lộ.
- Màu che (đen) khác nền lớp phủ → thấy đổi màu.
- Vẫn có **khung trống** từ first paint tới lúc lớp phủ mở.

Người dùng: "vẫn chớp, tuy ngắn hơn".

## 2. CSS đăng ký toàn cục (`registerContentScripts`)

Bật cờ → background đăng ký `cover-<theme>.css` cho `<all_urls>`, `runAt: document_start`. Chrome chèn
CSS trước khi bất kỳ JS nào chạy.

| | Khung |
|---|---|
| 0ms | lớp phủ A |
| ~70ms | **nền trống** |
| ~1200ms | lớp phủ B |

- 0 khung đỏ (B không lộ), kể cả khác origin.
- Còn **khung trống ~1.1s** (= thời gian chờ `DOMContentLoaded`). Đây là cái người dùng vẫn thấy là chớp.
- CSS đăng ký **toàn cục** → cờ thành toàn cục, mọi tab bị che. Bỏ.

## 2b. `body { opacity: 0 }`

Giả thuyết: B không có *first contentful paint* thì Chrome giữ khung cũ.

```
paint entries on B: first-paint@20, first-contentful-paint@1216
```

FCP dời đúng tới lúc read mode mở, **nhưng khung trống vẫn ở ~50ms** → Chrome nhả paint holding ở
**first paint**, không chờ FCP. Không đủ một mình; giữ lại làm lưới an toàn trong `cover()`.

## 3. Chặn vẽ: `<link rel="expect" blocking="render">` (đang dùng)

Lần 1: chỉ chặn khi đọc được CSS custom property `--cover-test: on` từ CSS đăng ký → log cho thấy
`covered at start = false` (CSS đăng ký chưa áp lúc JS `document_start` chạy) → không chặn gì.

Lần 2: chặn **vô điều kiện**, nhả khi biết cờ:

```
[cover-test] 0ms   render hold
[cover-test] 4ms   sync shouldCover = true
[cover-test] 1197ms DOMContentLoaded
[cover-test] 1202ms ReadMode.open true
paint entries on B: first-paint@1264, first-contentful-paint@1264
```

| | Khung |
|---|---|
| 0ms | lớp phủ A |
| ~1250ms | lớp phủ B |

**Không còn khung trống**, cùng và khác origin.

## 4. Cờ theo tab

Có chặn vẽ thì content script có thời gian hỏi background → cờ về lại `chrome.storage.session` theo tab,
che bằng `<style>` chèn bằng JS. Đo lại: vẫn 0 khung trống; tab không bật first-paint ~50–60ms.

| Extension | Trang đích first-paint (tab bật) | Tab khác |
|---|---|---|
| cover-test (thử nghiệm, đã gỡ) | 1256ms / 1260ms | 52ms |
| readmode-extension | 1260ms / 1244ms | 60ms |
| script-crawler-extension (trang `/watch` giả, HTTPS) | 1232ms | 52ms |

## 5. Gom về một module chung

Người dùng: readmode không chớp, **script-crawler trên YouTube vẫn nháy**. Nguyên nhân gốc: hai content
script là hai bản chép đã lệch nhau — crawler gắn lớp phủ vào `<body>` nên **không có `body{opacity:0}`**
(chỉ còn `html::before`), và có lúc mở ở thời điểm khác readmode.

Sửa: [`src/page-cover.js`](../../src/page-cover.js) dùng chung (chép vào `src/` của từng extension),
lớp phủ crawler chuyển sang `<html>` → cả hai cùng lớp che, cùng thời điểm mở (`DOMContentLoaded`).

| | Trang đích first-paint (tab bật) | đỏ / trống | Tab khác |
|---|---|---|---|
| readmode, khác / cùng origin | 1256 / 1260ms | 0 / 0 | 48–68ms |
| script-crawler, `/watch` giả | 1216ms | 0 / 0 | 48ms |

Riêng crawler (phần không thuộc cơ chế che): giữ chỗ cột playlist khi URL có `?list=` (không nhảy bố cục),
và che từ `yt-navigate-start` khi từ trang YouTube khác vào `/watch` bằng SPA.

## Chưa thử

- **Dựng sẵn khung lớp phủ trong CSS che** (thanh tiêu đề giả + "đang tải…"): làm khung trống trông
  như đang tải thay vì chớp. Dùng nếu cửa sổ Chrome thật vẫn hiện khung trống khi trang rất chậm.
- **Mở lớp phủ sớm hơn `DOMContentLoaded`** (khi có `<body>`, hoặc khi phần đầu HTML đã đủ chữ): rút ngắn
  thời gian chặn vẽ với trang tải chậm. Nếu làm thì làm trong `src/page-cover.js` cho cả hai.
- **Không chuyển trang thật** (fetch + trích + vẽ trong lớp phủ hiện tại): tuyệt đối không chớp nhưng
  URL không đổi khi khác origin, back/reload sai, trang cần JS ra trống.
