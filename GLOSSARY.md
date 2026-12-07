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

**Độ tin cậy**:
Mức chắc chắn của một giá trị **C-auto**: `cao`, `vừa` hoặc `thấp`. `cao` và `vừa` được áp dụng ngay; `thấp` chỉ hiện như gợi ý.
_Avoid_: confidence, điểm

**Nhớ theo host**:
Textify giữ lại một giá trị **C-auto** chỉ thấy được ở vài trang của site (vd. cách search thấy ở trang chủ) để dùng cho mọi trang cùng host. Vẫn là C-auto: tự cập nhật khi thấy lại, tự quên khi trang chủ không còn.
_Avoid_: cache, lưu

**Ghim**:
Người dùng nhận một giá trị **C-auto** làm config của mình, để nó giữ nguyên dù trang đổi. Bỏ ghim thì giá trị quay về tự động.
_Avoid_: Chốt, Save, Lưu (Lưu là lưu config người dùng tự gõ)

**Thông tin trang** (PageInfo):
Những gì Textify biết về riêng trang đang mở: loại trang (bài hay danh sách), tiêu đề, tác giả, ngày, breadcrumb, nhóm item của trang danh sách. Khác với C là cách đọc cả site. Không lưu, đọc lại mỗi khi đổi trang; người dùng chỉ sửa được loại trang.
_Avoid_: metadata, page config

**Chỉ mục điều hướng**:
Danh sách link điều hướng của trang đang mở (menu, sidebar, footer, breadcrumb, trang trước / sau, bài liên quan), được dời ra khỏi nội dung để tìm bằng mode `>`. Gồm link nằm ngoài vùng đọc, cùng `nav` / `aside` / khối liên quan trong vùng đọc; không gồm link trong bài. Đọc lại mỗi khi đổi trang.
_Avoid_: menu, sitemap, hide

**Bộ site mục tiêu**:
Khoảng 20 site tin tức kỹ thuật tiếng Anh dùng để đo xem Textify có đạt hay không. Mỗi site đo hai trang: trang danh sách và một trang bài.
_Avoid_: corpus (khi nói về bộ 35 trang cũ, chỉ dùng để đo độ phủ)

**Site đạt**:
Một site trong **Bộ site mục tiêu** mà cả hai trang đều đúng ở mọi tiêu chí áp dụng được: vùng đọc và tiêu đề đúng, trang danh sách hiện danh sách, `/` search được, `n` sang trang sau. Đạt **tự động** khi không cần custom selector; built-in config vẫn tính là tự động.
_Avoid_: pass, xanh
