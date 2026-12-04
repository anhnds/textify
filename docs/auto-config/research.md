# C-auto: đo trên trang thật + kiểm chứng nguồn

Nghiên cứu tiếp cho [`../auto-config.md`](../auto-config.md): các tín hiệu SEO trong bảng § 1.1 **có thật sự có**
trên trang, **có đúng** không, và hiện trạng (2026) của từng tín hiệu theo nguồn gốc (Google Search Central, Web
Almanac, tài liệu Yoast / Rank Math / Chromium).

Ngày đo: 2026-12-04. Công cụ: [`tools/detect.js`](tools/detect.js) (bản thử `Detect.run`, cùng hình dạng API dự
kiến cho `src/detect.js`) và [`tools/probe.js`](tools/probe.js) (Playwright, chạy detect trên
[`tools/corpus.json`](tools/corpus.json)).

## 0. Có cần server không? Không

Toàn bộ C-auto chạy **trong trình duyệt**, trong extension:

- `detect.js` là content script: chỉ `querySelector` + `JSON.parse` các khối JSON-LD trên trang đang mở.
- Chữ "background" trong `auto-config.md` là **service worker của extension** (`src/background.js`), chạy trong
  Chrome, không phải máy chủ. Chỉ cần nó khi fetch file khác origin (OpenSearch XML đặt ở CDN): extension có
  `host_permissions: <all_urls>` nên service worker fetch không bị CORS. File XML cùng origin (thường gặp) thì
  content script fetch thẳng được (từ Chrome 85 fetch của content script mang origin của trang).
  ([Chromium: content script fetches](https://www.chromium.org/Home/chromium-security/extension-content-script-fetches/))
- Cache theo host: `chrome.storage.local`, không cần backend.
- Playwright / `probe.js` chỉ là công cụ đo lúc phát triển (như `docs/covering/tools/flash-test.js`), không đóng
  gói vào extension.

## 1. Kết quả đo (33 trang tải được / 35)

Bộ trang: báo VN (VnExpress, Tuổi Trẻ, Dân Trí, Thanh Niên, VietNamNet, GenK, Znews, Kenh14, CafeF), báo / blog
EN (Guardian, The Verge, CSS-Tricks, Smashing, WordPress News, Yoast), cộng đồng (dev.to, Viblo, HN, Reddit, Voz,
Stack Overflow), docs (MDN, Python, React), Wikipedia EN / VI, GitHub, Allrecipes, Tiki, IKEA, YouTube.
Trang báo / blog: mở trang chủ rồi đi theo link bài đầu tiên.

> Hạn chế: Stack Overflow, Reddit, Voz, CNN trả trang chặn bot cho Chromium headless (đếm vào 33 nhưng gần
> như rỗng). Trong extension thật trang chạy trong trình duyệt của người dùng nên không bị chặn; số dưới đây vì
> vậy **thấp hơn** thực tế ở các trang đó. AP News, Ars Technica: không tìm được link bài.

| Tín hiệu | Có / 33 | Ghi chú |
|---|---|---|
| JSON-LD (≥ 1 khối) | 21 | 1 trang có khối JSON hỏng (parse lỗi) |
| `og:type` | 27 | `article` đúng ở mọi trang bài, kể cả trang không có JSON-LD (Smashing, CSS-Tricks, WP News) |
| `og:site_name` | 25 | đủ dùng cho `id` |
| `html[lang]` | 32 | |
| `rel=canonical` | 28 | |
| `main` / `role=main` | 25 | |
| Skip link | 16 | đích dùng được: 12 (GitHub: đích là mốc rỗng `#start-of-content`; Smashing: trỏ vào `h1`) |
| `itemprop=articleBody` | 2 | Thanh Niên, GenK (cùng CMS): **khớp đúng thân bài**, bỏ sapo / chia sẻ |
| JSON-LD `articleBody` | 1 | |
| JSON-LD `SearchAction` | 3 | Tiki, Yoast (trang bài + trang list) |
| OpenSearch `link[rel=search]` | 8 | MDN, Python docs, Wikipedia, GitHub, YouTube, dev.to, CSS-Tricks |
| Ô search trong DOM | 19 | `form[role=search]` / `input[type=search]` / `name=q|s|…` |
| → có search (bất kỳ nguồn) | 22 | |
| `rel=next` | 8 | ba nghĩa khác nhau, xem § 3 |
| `BreadcrumbList` JSON-LD | 11 | DOM breadcrumb: 9 |
| `data-nosnippet` | 10 | **không chỉ là râu ria**, xem § 3 |
| RSS / Atom | 13 | |
| `link[rel=amphtml]` | **0** | |
| `role=tablist` | 2 | |
| dialog / `aria-modal` | 7 | phần lớn là cookie banner |

### 1.1 Scope: tín hiệu SEO thêm được bao nhiêu?

So với `findArticle` hiện tại (`readmode.js`: một `article` > 300 ký tự, không thì `main`):

| | Số trang có scope |
|---|---|
| `findArticle` hiện tại | 22 |
| `Detect` (chuỗi ở § 4) | 23 |

- **Cùng phần tử**: 11 trang (Guardian, Smashing, React, Wikipedia, GitHub, Allrecipes, IKEA…). Trang viết HTML
  ngữ nghĩa tốt thì `article` / `main` đã đủ.
- **Detect hẹp hơn, đúng hơn**: Thanh Niên, GenK (`itemprop=articleBody` bỏ được sapo, nút chia sẻ, tin liên
  quan); Kenh14, dev.to (khối nhỏ nhất chứa `h1`).
- **Detect có, hiện tại không**: Viblo, CafeF (không có `main` / `article`; khối quanh `h1` tìm được).
- **Không ai đúng**: Dân Trí (`main` có mật độ link > 1, do thẻ `a` bọc cả khối: công thức mật độ link phải chỉ
  đếm `a` ngoài cùng), YouTube (đã có config riêng).

Kết luận: **với `scope`, HTML ngữ nghĩa + heuristic `h1` làm phần lớn việc; tín hiệu SEO (`articleBody`) hiếm
nhưng khi có thì chính xác nhất.** Giá trị lớn của C-auto nằm ở các trường khác: `type`, `id`, `search`, `nav`,
`breadcrumb`, `title`, `meta`.

### 1.2 `headline` (JSON-LD) so với `h1`

Trùng 100% từ ở mọi trang báo / blog có cả hai. **Wikipedia lệch** (0% và 13%): JSON-LD `headline` của
Wikipedia là câu mô tả, không phải tên bài. Xác nhận quy tắc ở `auto-config.md` § 6: lệch thì hạ độ tin cậy;
`title` lấy `h1` duy nhất trước.

### 1.3 `type`

21/33 trang ra loại. `og:type=article` bù cho trang không có JSON-LD. Sai đáng chú ý: một trang khoá học của
Yoast có `FAQPage` lồng trong `ItemPage` → bị nhận là `faq`. Cần ưu tiên `mainEntity` / `@type` của `WebPage`
và chỉ coi `FAQPage` là loại trang khi nó là đối tượng chính.

### 1.4 Hiệu năng

`Detect.run` trung vị **6,4 ms**, tối đa **71 ms** (Wikipedia tiếng Việt, 156k ký tự). Phần tốn là `innerText`
(buộc layout) trên các khối lớn khi tính độ dài / mật độ link. Mục tiêu "vài ms" ở § 6 cần: dùng `textContent`
thay `innerText` khi đo, dừng sớm khi đã có ứng viên độ tin cậy `cao`, và giới hạn số khối xét.

## 2. Hiện trạng tín hiệu (nguồn gốc)

Số từ [Web Almanac 2025 SEO](https://almanac.httparchive.org/en/2025/seo) /
[Accessibility](https://almanac.httparchive.org/en/2025/accessibility) trừ khi ghi khác.

| Tín hiệu | Hiện trạng | Nguồn |
|---|---|---|
| JSON-LD | 43% trang chủ, 37–39% trang trong (2022: 34%). Microdata 16–19% | Almanac 2025 |
| Loại phổ biến (trang chủ) | WebSite 36%, SearchAction 28%, Organization 26%, WebPage 25%, BreadcrumbList 21% | Almanac 2025 |
| `SearchAction` | Google **bỏ sitelinks search box** từ 2024-11-21, nhưng cho phép giữ markup. Vẫn 28% trang chủ, 16–17% trang trong. Yoast / Rank Math vẫn xuất (Rank Math chỉ ở trang chủ) | [Google 2024-10](https://developers.google.com/search/blog/2024/10/sitelinks-search-box), [Rank Math](https://rankmath.com/kb/sitelinks-searchbox-schema/) |
| OpenSearch | Không có số liệu chính thức. WordPress core không xuất. Chrome thêm engine ở trạng thái "inactive" | [MDN](https://developer.mozilla.org/en-US/docs/Web/XML/Guides/OpenSearch) |
| `rel=next/prev` | Google không dùng (2019); Bing vẫn dùng. Yoast, Rank Math vẫn xuất ở archive phân trang. WP core bỏ link bài kề từ 5.6 (2020) | [Yoast](https://yoast.com/google-doesnt-use-rel-prev-next-for-pagination/), [WP changeset 48966](https://core.trac.wordpress.org/changeset/48966) |
| `data-nosnippet` | Không có số liệu; hiếm. Bing hỗ trợ từ 10/2025 | [Google](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag), [Bing](https://blogs.bing.com/webmaster/October-2025/Bing-Introduces-Support-for-the-data-nosnippet-HTML-Attribute) |
| AMP | 0,3–0,9% trang, "fringe", không tăng | Almanac 2025 |
| `articleBody` | Yoast **không** xuất `articleBody` (chỉ `wordCount`, `articleSection`) | [Yoast Article piece](https://developer.yoast.com/features/schema/pieces/article/) |
| `BreadcrumbList` | 27–28% trang trong. Google bỏ breadcrumb trên mobile (2025-01), desktop còn; chưa thấy site gỡ | [Google 2025-01](https://developers.google.com/search/blog/2025/01/simplifying-breadcrumbs) |
| FAQPage / HowTo | HowTo rich result bỏ 2023; FAQ giới hạn 2023, **ngừng hẳn 2026-05-07**. Site vẫn xuất (FAQPage 0,6%) | [Google 2023-08](https://developers.google.com/search/blog/2023/08/howto-faq-changes), [cập nhật](https://developers.google.com/search/updates) |
| Loại khác bị Google bỏ 2025 | ClaimReview, course info, estimated salary, learning video, vehicle listing, special announcement, practice problem | [Google 2025-06](https://developers.google.com/search/blog/2025/06/simplifying-search-results) |
| `<main>` / `role=main` | 40,7% / 17,8%; một trong hai: 47,3% | Almanac 2025 a11y |
| Skip link | ~24–26% trang | Almanac 2025 a11y |
| `html[lang]` hợp lệ | ~86% | Almanac 2025 |
| `canonical` | 67–68% | Almanac 2025 |
| `og:type` / `og:site_name` | 56% / 49% (2024, mobile) | [Almanac 2024 Markup](https://almanac.httparchive.org/en/2024/markup) |

Hệ quả chung: **tín hiệu Google ngừng dùng cho hiển thị thì không biến mất ngay** (plugin vẫn xuất), nhưng sẽ
dần cũ / sai vì không ai kiểm tra nữa. Dùng làm gợi ý có đối chiếu, không tin tuyệt đối.

SPA (chưa có nguồn trực tiếp): Next.js khuyên đặt JSON-LD bằng `<script>` trong `page.js` (đổi theo trang); đặt
trong `layout.js` thì giữ nguyên qua các trang con → cũ. Quy tắc: đọc lại sau mỗi lần đổi URL và kiểm tra
`url` / `@id` của khối khớp `location.href` trước khi tin.

## 3. Phát hiện cần sửa trong thiết kế

1. **AMP: bỏ.** 0/33 trong bộ đo, < 1% toàn web. Bỏ trường `source` và lệnh `:amp` khỏi lộ trình.
2. **`data-nosnippet` không phải "râu ria" thuần.** Thấy trên: cookie banner (The Verge, Yoast, IKEA), quảng
   cáo (VnExpress), footer in (Wikipedia), nhưng cũng **ảnh trong bài** (`img.lightbox-content` ở Kenh14,
   Thanh Niên). Quy tắc: chỉ ẩn phần tử `data-nosnippet` **có chữ, không phải `img` / `figure` / `picture`**;
   độ tin cậy `vừa`.
3. **`rel=next` có ba nghĩa**: phân trang danh sách (`link[rel=next]` ở IKEA, Yoast, VnExpress; `a[rel=next]`
   "More" ở HN), **bài sau** (`a[rel=next]` trong bài WordPress), **chương sau** (Python docs). Cả ba đều hợp với
   phím `n`; nhãn trên thanh đầu nên lấy chữ của chính link (`Next WordPress 6.5 Beta 1`, `More`) thay vì cố
   định "trang sau".
4. **Search: DOM trước, SEO sau.** Ô search trong DOM có ở 19/33, SearchAction chỉ 3/33 (Rank Math chỉ xuất ở
   trang chủ). Vì vậy: lấy `search.input` từ DOM; `search.url` từ SearchAction / OpenSearch thì **nhớ theo host**
   (thấy một lần ở trang chủ là dùng được cho mọi trang của site).
5. **Skip link**: bỏ đích rỗng / quá ngắn (< 200 ký tự), không leo lên cha (GitHub: cha của mốc là cả trang).
6. **Chọn scope**: ứng viên `cao` (`articleBody`) trước; còn lại chọn **khối nhỏ nhất có chứa `h1`** trong các
   ứng viên đủ chữ, ít link. Guardian: skip link trỏ vào thân bài nhưng bỏ mất `h1` / sapo → `article` tốt hơn.
7. **Mật độ link**: chỉ đếm thẻ `a` ngoài cùng; `a` bọc cả khối (Dân Trí) làm mật độ > 1.
8. **`type` từ FAQPage / HowTo**: chỉ khi là đối tượng chính của trang (đã bị Google bỏ nên dễ là markup cũ).

## 4. Chuỗi suy luận đã đo (bản thử `tools/detect.js`)

```
scope   itemprop=articleBody (cao) · JSON-LD articleBody khớp DOM > 80% (cao)
        · skip link (đích ≥ 200 ký tự) · main / role=main duy nhất · article duy nhất > 300 ký tự
        · khối quanh h1 (leo lên tới khi chữ ngoài link ≥ 800)
        → lọc: > 200 ký tự, mật độ link < 0,5 → cao trước, rồi khối nhỏ nhất chứa h1
search  url: SearchAction (cao) · OpenSearch (cao, cần fetch)   input: role=search · type=search · name=q|s|…
nav     next/prev: link[rel] · a[rel]   home: WebSite.url · header a[href=/]
title   h1 duy nhất (cao) · og:title · headline
type    JSON-LD / microdata @type · og:type=article · app (ít chữ, nhiều control)
```

## 5. Lộ trình đề xuất (sửa § 5 của auto-config.md)

1. **`detect.js` đợt 1**: `type` (og:type + @type), `id` (og:site_name), `title` (h1 / headline có đối chiếu),
   `search.input` (DOM), `nav.next/prev` (rel), `breadcrumb`, `meta`, `scope` theo § 4. Bỏ AMP.
2. **Nhớ theo host** (`chrome.storage.local`): `search.url` từ SearchAction / OpenSearch, `id`.
3. **`[s]` hiện nguồn + Chốt** như cũ.
4. Các bước còn lại giữ nguyên.

## 6. Chạy lại phép đo

```sh
mkdir -p /tmp/textify-probe && cd /tmp/textify-probe
npm init -y >/dev/null && npm i playwright && npx playwright install chromium
NODE_PATH=$PWD/node_modules node <repo>/docs/auto-config/tools/probe.js \
  <repo>/docs/auto-config/tools/corpus.json out.json
```

Mỗi dòng in: tên, `type`, các `@type` JSON-LD, nguồn của `scope`, nguồn của search, thời gian detect.
`out.json` có đủ `config`, `provenance`, `signals` (ứng viên scope, độ dài, mật độ link, có chứa `h1` không) và
so sánh với `findArticle` hiện tại (`baseline`).
