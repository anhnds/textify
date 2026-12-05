# Covering — che trang không chớp

Kỹ thuật dùng chung cho các extension có **lớp phủ giữ theo tab** (bật một lần, sang trang mới
trong tab vẫn ở lớp phủ): làm sao để lúc chuyển trang, người dùng **không thấy trang gốc lộ ra**
và **không thấy khung trống** giữa lớp phủ cũ và lớp phủ mới.

Đang dùng ở:

[`src/content.js`](../../src/content.js) của Textify, hai lớp phủ:

| Lớp phủ | Gắn vào | Màu che |
|---|---|---|
| Read mode (trang không phải YouTube) | `<html>` (shadow host `#readmode-extension`) | nền theme đang chọn (`Look`, mặc định đen) |
| Textify (YouTube) | `<html>` (`#__bm_cover`) | nền theme đang chọn |

Cả hai dùng **chung một file** [`src/page-cover.js`](../../src/page-cover.js) — xem [integration.md](integration.md).

## Tóm tắt một dòng

Lúc `document_start` chèn `<link rel="expect" blocking="render">` để **trình duyệt không vẽ trang mới**
(Chrome tiếp tục hiện khung hình trang cũ), hỏi background tab có bật không, rồi mở lớp phủ ngay lúc
`DOMContentLoaded` và mới gỡ link — **khung hình đầu tiên của trang mới đã là lớp phủ**.

## Tài liệu

| File | Nội dung |
|---|---|
| [mechanism.md](mechanism.md) | Dòng thời gian một lần chuyển trang, vì sao có chớp, cơ chế chặn vẽ |
| [integration.md](integration.md) | Áp vào một extension: mẫu code, checklist, các bẫy đã gặp |
| [experiments.md](experiments.md) | Các cách đã thử, số đo, vì sao bỏ |
| [testing.md](testing.md) | Đo chớp bằng Playwright ([`tools/flash-test.js`](tools/flash-test.js)) |

## Kết quả

Trang đích tải 1.2s, click link trong lớp phủ:

| | first-paint trang đích | Khung trống | Trang gốc lộ |
|---|---|---|---|
| Không làm gì (chỉ mở ở `document_idle`) | ~30ms | — | **có** (~1.2s) |
| Che bằng CSS/JS lúc `document_start` | ~30ms | **có** (~1.2s nền trống) | không |
| **Che + chặn vẽ** (hiện tại) | ~1250ms (= lúc lớp phủ mở) | **không** | không |
| Tab không bật | ~50ms (bình thường) | — | — |

Đo trên Chromium headless. Trên cửa sổ thật (2026-12): trang nhanh lộ 1–2 khung trang gốc ~1/3 số lần,
trang chậm hơn ~4 s hoặc tải lại thì thấy khung trống — xem [mechanism.md § Giới hạn](mechanism.md#giới-hạn).
