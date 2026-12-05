# C-auto: overview để grill

Tóm tắt một trang cho buổi grill (`/grilling`). Chi tiết: [`../auto-config.md`](../auto-config.md) (thiết kế),
[`research.md`](research.md) (đo 35 trang + nguồn, 2026-12-04), [`../site-config.md`](../site-config.md) (mô hình A + C + T).

## Bối cảnh

Textify (extension Chrome MV3, chỉ JS trong trình duyệt, **không server**) hiện trang web dạng chữ. Mỗi trang =
**A** (read mode) + **C** (config dữ liệu: `scope`, `hide`, `search`, `nav`…) + **T** (thanh đầu / đáy). Đã có:
`sites.js` (built-in + config người dùng qua bảng `[s]`), `tray.js`, read mode đọc `scope` / `hide` / `expand`.

**Đề xuất C-auto**: thêm tầng `detect.js` dưới cùng, tự suy C từ tín hiệu SEO / semantic để đa số trang không cần
config tay:

```
{} ← C-auto (detect.js) ← built-in (sites.js) ← user (storage) ← pages[]
```

Kèm theo (cùng doc): ô input một dòng nhiều mode (`/ ? > # : @`), khử nhiễu bằng cách dời (chỉ mục điều hướng),
trải phẳng tab / accordion, preset theo loại trang.

## Đo được gì (research.md)

| Câu hỏi | Trả lời |
|---|---|
| Tín hiệu SEO có cải thiện `scope`? | **Ít.** `findArticle` hiện tại: 22/33 trang; detect: 23/33. HTML ngữ nghĩa + "khối nhỏ nhất chứa `h1`" làm phần lớn việc. `articleBody` hiếm (2/33) nhưng chính xác nhất |
| Vậy C-auto đáng ở đâu? | `type` (og:type + @type: 21/33), `id` (og:site_name 25/33), search (22/33, chủ yếu từ DOM), `nav.next` (8/33), breadcrumb (11/33), `title`, `meta` |
| SearchAction? | 3/33. Google bỏ sitelinks search box 11/2024; plugin thường chỉ xuất ở trang chủ → phải nhớ theo host |
| AMP? | 0/33, < 1% web → **đã bỏ** khỏi thiết kế |
| `data-nosnippet`? | 10/33 nhưng có cả ảnh trong bài → chỉ ẩn phần tử có chữ, không phải ảnh |
| `rel=next`? | 3 nghĩa: trang sau / bài sau / chương sau |
| JSON-LD tin được? | `headline` = `h1` ở báo / blog; Wikipedia lệch hẳn. FAQPage còn sót sau khi Google bỏ → nhận sai loại |
| Hiệu năng? | trung vị 6 ms, tối đa 71 ms (trang 156k ký tự) → cần bỏ `innerText` |

## Quyết định đang đề xuất (cần grill)

1. **Làm C-auto không, hay chỉ sửa `findArticle`?** Với `scope`, cải thiện heuristic hiện tại (khối nhỏ nhất chứa
   `h1`, `itemprop=articleBody`, sửa mật độ link) đạt gần hết lợi ích mà không cần tầng mới. Tầng mới chỉ đáng nếu
   các trường *ngoài* `scope` (type, search, nav, breadcrumb, meta) thật sự được dùng trong UI.
2. **C-auto là "config" hay là "dữ liệu trang"?** `title`, `breadcrumb`, `meta`, `type` là *thông tin về trang
   hiện tại*, không phải *cách đọc site*. Có nên tách: `Detect` trả `PageInfo` (theo trang) và chỉ phần ổn định
   (`search`, `nav` selector, `id`) mới gộp vào chuỗi config?
3. **Độ tin cậy `thấp` có tự áp dụng không?** Doc nói không (chỉ gợi ý trong `[s]`). Nhưng "khối quanh `h1`" là
   `thấp` mà lại là nguồn duy nhất cứu Viblo / CafeF.
   → Đã quyết ở [Độ tin cậy, nhớ theo host, nút Chốt](https://github.com/anhnds/textify/issues/6): `cao` + `vừa` tự áp dụng, `thấp` chỉ gợi ý.
4. **Nhớ theo host** (`search.url` thấy ở trang chủ dùng cho cả site): lưu ở đâu, hết hạn khi nào, có lẫn với
   config người dùng không? Khác gì nút **Chốt**?
   → Đã quyết ở [Độ tin cậy, nhớ theo host, nút Chốt](https://github.com/anhnds/textify/issues/6); nút đổi tên thành **Ghim**.
5. **Preset theo loại trang**: làm những loại nào trước? `article` + `list` chắc chắn; `product`, `recipe`, `faq`,
   `video` có đáng không khi `faq` / `howto` đã bị Google bỏ?
6. **Ô input nhiều mode** (`/ ? > # : @`) có thuộc C-auto không, hay là thay đổi T độc lập, làm trước / sau?
7. **Thứ tự lộ trình**: detect đợt 1 → `[s]` hiện nguồn + Ghim → input nhiều mode → preset → form wizard. Có nên
   đưa renderer `list` (site-config bước 5) lên trước vì nhiều trang VN đo được là `list`?
8. **Đo chất lượng thế nào?** Hiện chưa có "đáp án đúng" cho `scope`; chỉ so với `findArticle`. Có cần bộ trang
   có nhãn tay (golden) và chạy `probe.js` như test hồi quy?

## Thuật ngữ (ứng viên cho GLOSSARY)

- **C-auto**: config suy tự động từ tín hiệu trang, tầng thấp nhất trong chuỗi gộp.
- **provenance**: nguồn + độ tin cậy (`cao` / `vừa` / `thấp`) của từng trường auto.
- **Ghim** (trước gọi là Chốt): chép giá trị auto sang config người dùng.
- **tín hiệu**: thứ đọc được trên trang (JSON-LD, microdata, meta OG, ARIA, thẻ ngữ nghĩa, rel link).
- **preset**: renderer + tray mặc định theo `type`.
