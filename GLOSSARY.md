# Textify

Extension trình duyệt hiện trang web dạng chữ, theo phong cách TUI. Mục tiêu: chuyển được càng nhiều dạng web càng tốt.

## Language

**Lớp phủ** (overlay):
Giao diện dạng chữ của Textify, che lên trang gốc trong tab đang bật.
_Avoid_: popup, view

**A** (base):
Phần hiển thị dùng chung: trích trang gốc thành dòng chữ, link và ô nhập.
_Avoid_: engine, core

**C** (site config):
Dữ liệu thuần mô tả một trang khác trang chung ở đâu (vùng đọc, ô search, trang sau…). Không chứa code.
_Avoid_: rule, plugin

**T** (tray):
Khung điều khiển quanh nội dung: thanh đầu, thanh đáy, phím tắt.
_Avoid_: toolbar, chrome

**Custom selector**:
Selector người dùng đưa cho một phần tử của trang gốc (ô search, nút submit, link trang sau…) mà Textify không tự nhận ra, để Textify gắn phần tử đó vào UI của mình.
_Avoid_: override, rule

**C-auto**:
Phần C tự suy từ tín hiệu SEO / semantic của trang, tầng thấp nhất khi ghép config.
_Avoid_: auto-config (khi nói về dữ liệu), heuristic
