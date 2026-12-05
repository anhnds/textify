# Textify: config tự suy từ SEO (C-auto)

Hướng mở rộng cho mô hình A + C + T ([`site-config.md`](site-config.md)): để **càng nhiều trang càng tốt** chuyển
sang read mode tốt mà **không cần config tay**, bằng cách đọc các tín hiệu SEO / semantic mà trang nào cũng cài sẵn
(để Google hiểu trang), thay vì chỉ đoán theo thẻ HTML, ARIA và tên class như hiện tại.

Mục tiêu:

- **Khử nhiễu**, tập trung vào nội dung.
- **Vẫn điều hướng được**: nhiễu không bị xoá mà được dời chỗ.
- **Nhập liệu kiểu TUI**: một ô input duy nhất, đổi mode khi cần nhiều loại nhập.
- **UI phức tạp** (tab, accordion, carousel…) được trải phẳng thành chữ đọc tuần tự.

> Trạng thái: **ý tưởng / căn cứ thiết kế**, chưa làm. Đã đo trên 35 trang thật và kiểm chứng nguồn (2026-12):
> [`auto-config/research.md`](auto-config/research.md). Những chỗ dưới đây đánh dấu **(đo)** đã sửa theo kết quả đó.
>
> Không cần server: mọi thứ chạy trong extension (content script + service worker), xem research.md § 0.

## 1. Lớp C-auto

Thứ tự ghép config hiện tại (`Sites.resolve`): `{} ← built-in ← user ← pages`. Thêm một tầng ở dưới cùng:

```
{} ← C-auto (detect.js, đọc tín hiệu SEO) ← built-in (sites.js) ← user (storage) ← pages[]
```

- `src/detect.js` (mới): `Detect.run(document)` trả về **config cùng schema** với `sites.js` (vẫn là dữ liệu, không
  có hàm), kèm `provenance`: mỗi trường lấy từ đâu và độ tin cậy (`cao` / `vừa` / `thấp`).
- Built-in và config người dùng chỉ còn **sửa chỗ auto đoán sai**, không phải khai báo lại từ đầu.
- Bảng `[s]` hiện nguồn của từng trường, vd. `search.url ← JSON-LD SearchAction (cao)`, và nút **Ghim**: chép giá
  trị auto sang config người dùng (để cố định khi trang thay đổi). Chi tiết (độ tin cậy, nhớ theo host, bảng
  "Config đang dùng"): [Độ tin cậy, nhớ theo host, nút Chốt](https://github.com/anhnds/textify/issues/6).
- Chạy lại detect mỗi lần SPA đổi URL (cùng chỗ `Sites.resolve` đang được gọi lại).

### 1.1 Bảng tín hiệu → trường config

Trong mỗi ô, tín hiệu xếp theo thứ tự ưu tiên giảm dần.

| Trường | Tín hiệu |
|---|---|
| `search.url` | JSON-LD `WebSite.potentialAction` (`SearchAction`, `urlTemplate` dạng `…{search_term_string}`) → ra thẳng URL search · `<link rel="search" type="application/opensearchdescription+xml">` (OpenSearch: fetch XML, lấy `Url[template]`, `{searchTerms}`). **(đo)** Google bỏ sitelinks search box từ 11/2024, markup vẫn còn ở 28% trang chủ nhưng thường **chỉ ở trang chủ** → nhớ theo host |
| `search.input` | `form[role=search] input`, `input[type=search]`, `input[name=q\|s\|query\|keyword\|search]` |
| `scope` | `[itemprop=articleBody]` / JSON-LD `articleBody` (đối chiếu với chữ trong DOM) · đích của link "Skip to content" (`a[href^="#"]` đầu trang, chữ "skip / bỏ qua") · `main`, `[role=main]` · một `article` duy nhất · khối cha của `h1` có mật độ chữ cao nhất (kiểu Readability) |
| `nav.next` / `nav.prev` | `link[rel=next/prev]` · `a[rel=next/prev]` · `nav[aria-label*=pagination i]`, `.pagination` · mẫu URL `?page=N`, `/page/N`. **(đo)** `rel=next` có thể là trang sau, bài sau hoặc chương sau → nhãn lấy chữ của link |
| `nav.home` | JSON-LD `WebSite.url` · link logo trong `header` trỏ về `/` · `link[rel=home]` |
| `id` | `og:site_name`, JSON-LD `WebSite.name` / `Organization.name` (rút gọn) |
| `breadcrumb` *(mới)* | JSON-LD `BreadcrumbList` · `nav[aria-label*=breadcrumb i]` · microdata `itemtype*=BreadcrumbList` |
| `title` *(mới)* | `h1` duy nhất · `og:title` · JSON-LD `headline` |
| `meta` *(mới)* | tác giả: `rel=author`, `meta[name=author]`, JSON-LD `author` · ngày: `<time datetime>`, `article:published_time` / `modified_time`, `datePublished` / `dateModified` |
| `hide` | `header`, `footer`, `nav`, `aside` nằm ngoài `main` · `[role=banner\|contentinfo\|complementary]` · `[data-nosnippet]` có chữ, trừ `img` / `figure` (**(đo)** thấy cả trên cookie banner, quảng cáo lẫn ảnh trong bài) · khối toàn link `rel=sponsored` (quảng cáo) · `role=dialog` / `aria-modal` ngoài `main` (cookie, popup) |
| `list` | JSON-LD `ItemList` (`itemListElement[].url / name`) · `Product` / `Offer` lặp lại · nhóm anh em lặp cùng cấu trúc (heading + link) ≥ 3 |
| `feed` *(mới)* | `link[rel=alternate][type*=rss\|atom]`: nguồn sạch cho trang danh sách của blog / báo |
| ~~`source`~~ | ~~`link[rel=amphtml]`~~ **(đo)** bỏ: 0/33 trang trong bộ đo, < 1% toàn web (Web Almanac 2025) |
| `lang` | `html[lang]`; `link[rel=alternate][hreflang]` → action đổi ngôn ngữ |
| `type` *(mới)* | `og:type`, JSON-LD `@type`, cấu trúc DOM (mục 1.2) |

Tín hiệu bổ sung dùng khi trích: `img[alt]` → `[ảnh: alt]`; `canonical` để nhận ra hai URL là cùng một trang.

### 1.2 Loại trang → preset (base nhân bản)

Thay vì một renderer cho mọi trang, mỗi loại có một preset (renderer + tray mặc định):

| `type` | Nhận ra bằng | Hiển thị |
|---|---|---|
| `article` | `Article`, `NewsArticle`, `BlogPosting`, `og:type=article` | Read mode hiện tại + TOC từ `h1`–`h6`; `[[` `]]` nhảy heading; meta tác giả / ngày dưới tiêu đề |
| `list` | `ItemList`, `CollectionPage`, `SearchResultsPage`, nhóm item lặp | Renderer `list` (bước 5 trong `site-config.md`) |
| `product` | `Product` + `Offer` | Tên, giá, còn hàng (từ `Offer`), mô tả, thông số dạng bảng |
| `faq` / `qa` | `FAQPage`, `QAPage` | Câu hỏi = heading, trả lời trải phẳng; QA: câu trả lời được chấp nhận lên đầu |
| `recipe` / `howto` | `Recipe`, `HowTo` | Nguyên liệu dạng list, các bước đánh số |
| `video` | `VideoObject` | Tiêu đề, mô tả, `transcript` nếu có |
| `app` | ít chữ, nhiều control, không có `main` / `article` (Gmail, Figma…) | **Không cố chuyển**: báo "trang dạng app", gợi ý thoát |

## 2. Khử nhiễu nhưng vẫn điều hướng

Nguyên tắc: **nhiễu không bị xoá, chỉ bị dời chỗ**.

- **Chỉ mục điều hướng**: mọi link điều hướng (menu đầu trang, sidebar, breadcrumb, footer, liên quan, phân trang)
  gom vào một danh sách, tìm bằng mode `>` của ô input (mục 3). Mặc định không hiện trong nội dung.
- **`[f]` ba mức**: `nội dung` → `nội dung + điều hướng gọn` (breadcrumb, TOC, phân trang thành một dòng) →
  `toàn trang`.
- **Liên quan / đọc tiếp** đặt ở cuối bài.
- **Link hint** (kiểu Vimium): phím `F` gắn nhãn chữ cho link trong nội dung, gõ nhãn để mở.

## 3. Một ô input, đổi mode (TUI)

Thanh đáy chỉ có **một ô**. Gõ tiền tố khi ô trống để đổi mode, nhãn bên trái cho biết mode đang dùng.
`Tab` xoay vòng mode, `Esc` về mode mặc định (lần nữa: bỏ focus).

| Tiền tố | Mode | Ví dụ |
|---|---|---|
| `/` | Search trên site (`search` từ config / SearchAction) | `/ search › rust async` |
| `?` | Tìm trong trang: lọc + highlight dòng khớp, `n` / `N` nhảy | `? find › timeout` |
| `>` | Đi tới: fuzzy trong chỉ mục điều hướng | `> go › pricing` |
| `#` | Nhảy heading (TOC) | `# toc › install` |
| `:` | Lệnh | `:theme nord`, `:next`, `:config` |
| `@` | Điền form của trang | `@ form [2/4] Mật khẩu ›` |

Mode mặc định theo loại trang: `list` → lọc; trang có search → search; còn lại → `?`.

### 3.1 Nhiều input: mode `@` (wizard)

Form nhiều ô (đăng nhập, bộ lọc, liên hệ) trở thành **wizard từng ô**, ô input chỉ hiện một trường mỗi lúc:

```
@ form đăng nhập [1/3] Email      › anh@…        Tab: ô sau · Shift+Tab: ô trước · Enter ở ô cuối: gửi
@ form đăng nhập [3/3] Ghi nhớ?   › y/n
@ form bộ lọc   [2/5] Danh mục    › (fuzzy chọn trong các <option>)
```

- Dùng lại cơ chế có sẵn của `readmode.js`: `controlId` (mã `[#3]` trong nội dung) và ô nhập proxy. Click `[#3]`
  hoặc gõ `@3` → ô input chuyển sang đúng control đó.
- Nhãn: `label[for]` → `aria-label` → `placeholder` → `name`.
- Kiểu control: text / password (che) / checkbox, radio (`y/n`, chọn) / select (fuzzy trong `option`).
- Ghi vào form gốc bằng `U.fill`, gửi bằng `form.requestSubmit()` để validation của trang vẫn chạy.

## 4. Tab và UI phức tạp: trải phẳng

Đọc tuần tự là thuận nhất cho trình đọc chữ; Google cũng index nội dung trong tab ẩn nên nó **thường có sẵn trong DOM**.

| UI gốc | Trong Textify |
|---|---|
| Tab (`role=tablist`) | Trải lần lượt `── Mô tả ──`, `── Thông số ──`; phím `1`…`9` nhảy tới tab. Tab tải lười → dùng `[e]` hiện có |
| Accordion / FAQ | Câu hỏi = heading, nội dung mở sẵn |
| Carousel / slider | Danh sách; bỏ slide nhân bản (`.slick-cloned`, `aria-hidden`) |
| Mega menu / dropdown | Không hiện; vào chỉ mục `>` |
| Modal, cookie banner, popup đăng ký | Bỏ |
| Embed (video, tweet, map) | Một dòng `[video: tiêu đề] ↗` |
| Bình luận | Nhóm, mặc định thu gọn, phím bật / tắt |
| Bảng lớn | Bảng ASCII như hiện tại; grid kiểu app → loại `app` |

## 5. Lộ trình

1. **`detect.js` đợt 1** **(đo, sửa)**: `type` (og:type + @type), `id`, `title`, `search.input` (DOM),
   `rel=next/prev`, breadcrumb, `meta`, `scope` (articleBody → khối nhỏ nhất chứa `h1`). SearchAction /
   OpenSearch nhớ theo host. Bản thử: [`auto-config/tools/detect.js`](auto-config/tools/detect.js), trung vị 6 ms.
2. **`[s]` hiện nguồn auto + nút Ghim**.
3. **Ô input nhiều mode**: `/` `?` `#` `:` trước; `>` khi có chỉ mục điều hướng.
4. **Loại trang + preset**, gộp với renderer `list`.
5. **Mode `@`** (form wizard) và trải phẳng tab / carousel.

## 6. Rủi ro

- **JSON-LD cũ / sai**: SPA thường không cập nhật JSON-LD sau `pushState`; có site nhồi JSON-LD không khớp nội dung.
  → Chạy lại detect khi đổi URL; đối chiếu với DOM (vd. `articleBody` phải khớp chữ trên trang, `headline` ≈ `h1`);
  lệch thì hạ độ tin cậy, rơi về heuristic.
- **OpenSearch cần fetch XML**: làm ở background; cache theo host.
- **Đoán sai tệ hơn không đoán**: trường độ tin cậy thấp chỉ gợi ý trong `[s]`, không tự áp dụng.
- **Hiệu năng**: detect chạy ở `DOMContentLoaded` trước khi nhả lớp che; giữ dưới vài ms (chỉ `querySelector`,
  `JSON.parse` các `script[type="application/ld+json"]`).

## Phụ lục: JSON-LD là gì

JSON-LD (*JSON for Linked Data*) là cách trang web mô tả **"trang này là gì"** bằng một khối JSON nằm trong HTML,
theo từ vựng chung của [schema.org](https://schema.org). Người dùng không thấy; máy (Google, Bing, mạng xã hội,
trợ lý AI) đọc để hiểu trang, hiện rich result (sao đánh giá, giá, FAQ, breadcrumb, ô search trong kết quả Google…).
Vì có lợi cho SEO nên rất nhiều site (báo, blog WordPress / Yoast, shop, docs) đều có.

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "NewsArticle",
  "headline": "Tiêu đề bài",
  "datePublished": "2026-12-01T08:00:00+07:00",
  "author": { "@type": "Person", "name": "Tác giả" },
  "articleBody": "Toàn bộ nội dung bài…"
}
</script>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "WebSite",
  "url": "https://example.com/",
  "potentialAction": {
    "@type": "SearchAction",
    "target": "https://example.com/search?q={search_term_string}",
    "query-input": "required name=search_term_string"
  }
}
</script>
```

- `@type` cho biết loại: `Article`, `Product`, `FAQPage`, `BreadcrumbList`, `WebSite`…
- Một trang có thể có nhiều khối, hoặc một khối với `@graph: [...]` chứa nhiều đối tượng.
- Hai cách khác cùng mục đích: **microdata** (thuộc tính `itemscope` / `itemprop` gắn thẳng vào thẻ HTML) và
  **RDFa**. Detect nên đọc cả JSON-LD lẫn microdata.
