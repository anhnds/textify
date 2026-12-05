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
Phần C Textify tự đọc từ những ghi chú trang để sẵn cho máy tìm kiếm (tên site, ô search, trang sau…), ưu tiên thấp nhất khi ghép config. Chỉ gồm điều đúng cho cả site; không gồm **Thông tin trang** và không gồm vùng đọc.
_Avoid_: auto-config (khi nói về dữ liệu), heuristic

**Thông tin trang** (PageInfo):
Những gì Textify biết về riêng trang đang mở: loại trang (bài hay danh sách), tiêu đề, tác giả, ngày, breadcrumb. Khác với C là cách đọc cả site. Không lưu, đọc lại mỗi khi đổi trang; người dùng chỉ sửa được loại trang.
_Avoid_: metadata, page config
