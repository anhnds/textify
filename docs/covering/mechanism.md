# Cơ chế

## Vì sao chuyển trang thì chớp

Lớp phủ là một phần **của document**. Click link sang trang mới (tải trang thật, không phải SPA):

```
t=0      click link trong lớp phủ của trang A
         └─ trang A + lớp phủ vẫn trên màn hình trong lúc chờ phản hồi
t≈commit trang B bắt đầu nhận HTML; document A bị huỷ -> lớp phủ A mất theo
t≈+30ms  trình duyệt vẽ khung đầu tiên của B  ◄── (1) trang B lộ ra / (2) nền trống
t≈DCL    content script mới dựng được lớp phủ cho B (cần document.body, cần nội dung)
```

- **(1) Trang gốc lộ ra**: content script chạy ở `document_idle`, sau khi B đã vẽ.
- **(2) Khung trống**: dù đã che B từ `document_start` (B không lộ), vẫn thấy nền trống cùng màu từ
  khung đầu (~30ms) tới lúc lớp phủ B dựng xong (sau `DOMContentLoaded`). Trang càng chậm càng rõ.

Không thể giữ lớp phủ A sống qua lần chuyển trang. Chỉ có thể **không để B vẽ gì** cho tới khi lớp phủ
B sẵn sàng.

## Paint holding

Khi chuyển trang, Chrome **giữ khung hình cuối của trang cũ** trên màn hình cho tới khi trang mới
vẽ khung đầu tiên (*paint holding*). Đo được: Chrome nhả ở **first paint** (kể cả khi khung đó chỉ có
nền màu), **không** chờ first contentful paint — xem [experiments.md](experiments.md#2-body-opacity-0).

=> Nếu trang B không vẽ khung nào cho tới khi lớp phủ B mở, màn hình chuyển thẳng từ lớp phủ A sang
lớp phủ B.

## Chặn vẽ: `<link rel="expect" blocking="render">`

[Render-blocking](https://html.spec.whatwg.org/multipage/dom.html#render-blocking-mechanism):
trong lúc document còn phần tử render-blocking, trình duyệt **không cập nhật rendering** (không vẽ,
không chạy `requestAnimationFrame`).

`<link rel="expect" href="#id" blocking="render">` (Chrome 124+) chặn vẽ cho tới khi parser gặp phần tử
mang `id` đó **hoặc parse xong HTML**. Ta trỏ vào một id không tồn tại (`#__readmode_never`):

- chặn tới khi **ta tự gỡ** link (sau khi lớp phủ mở), hoặc
- trình duyệt **tự nhả khi parse xong** — không bao giờ chặn mãi, kể cả khi extension lỗi.

Điều kiện: chỉ thêm được phần tử render-blocking khi `document.body` còn `null`
("document allows adding render-blocking elements") → phải chèn **ngay ở `document_start`**.
Link script-inserted, gắn vào `<html>` (lúc đó chưa có `<head>`) vẫn có hiệu lực (đã đo).

## Luồng hoàn chỉnh

```
document_start (content script)
 ├─ hold()                     chèn <link rel=expect blocking=render>     ── B bị chặn vẽ
 ├─ hỏi background: tab này bật?  (~5ms; service worker ngủ: ~50–100ms)
 │   ├─ không bật  -> release()                                           ── B vẽ bình thường
 │   └─ bật        -> cover(theme)  chèn <style> che trang
 │                    await DOMContentLoaded (+ chờ nội dung nếu là SPA)
 │                    Overlay.open()   đồng bộ, không thêm nhịp async
 │                    release()                                          ── khung đầu = lớp phủ
 └─ lưới an toàn: 10s chưa mở được -> uncover()
```

Tại sao **hỏi background** được mà không chớp: trong lúc chờ câu trả lời, trang đang bị chặn vẽ.
Nhờ vậy cờ giữ **theo tab** (`chrome.storage.session`, key `tab:<id>`), không cần cờ đồng bộ
(sessionStorage theo origin, CSS đăng ký toàn cục — xem [experiments.md](experiments.md)).

## Lớp che (`cover()`)

Vẫn cần, vì chặn vẽ có thể **tự nhả trước** lúc lớp phủ mở (parse xong nhưng read mode còn chờ trang
SPA có nội dung, tối đa 2.5s):

```css
html { background: <màu nền lớp phủ> !important; overflow: hidden !important; }
body { opacity: 0 !important; }            /* chỉ khi lớp phủ KHÔNG nằm trong body */
html::before { content: ""; position: fixed; inset: 0; z-index: 2147483646;
               display: block; background: <màu nền lớp phủ> !important; }
```

- Màu che **bằng màu nền lớp phủ** → lúc lớp phủ hiện lên không đổi màu.
- `z-index` thấp hơn lớp phủ (`2147483647`) một bậc.
- `body { opacity: 0 }` không làm read mode mất nội dung: `checkVisibility()` và `innerText` mặc định
  không xét `opacity` (khác `visibility: hidden` — `innerText` bỏ chữ bị ẩn).

## Giới hạn

- Trong lúc chặn vẽ, màn hình hiện khung cũ **đứng yên**, không báo đang tải.
- Chrome có giới hạn thời gian paint holding: đo trên cửa sổ thật ([`real-test.js`](tools/real-test.js)) là
  **~4 s** kể từ lúc click / gõ URL; trang mà phần thân đến chậm hơn thì sau đó thấy **khung trống** (nền
  theme) tới lúc lớp phủ mở. Trang chậm ở byte đầu (TTFB) thì không sao: Chrome giữ trang cũ tới khi có
  phản hồi.
- **Tải lại** (`Cmd+R`) không có paint holding: khung trống suốt thời gian tải.
- **Trang nhanh** (~100 ms): trên cửa sổ thật ~1/3 số lần click lộ **1–2 khung** (16–33 ms) trang gốc trước
  khi lớp phủ mở (7/20 lần). Headless không thấy lỗi này.
- **Mọi trang** khớp `matches` của content script bị chặn vẽ vài ms đầu (kể cả tab không bật), lâu hơn
  khi service worker đang ngủ.
- SPA đổi URL (pushState) không có document mới → không chặn vẽ được; chỉ che lại ngay trong cùng nhịp
  (xem [integration.md](integration.md#spa)).
- Không chạy ở `chrome://`, Chrome Web Store, trình xem PDF.
