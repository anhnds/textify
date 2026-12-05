# C-auto: đo bộ site mục tiêu (tin kỹ thuật tiếng Anh)

Trả lời [#2 "Đo bộ site mục tiêu"](https://github.com/anhnds/textify/issues/2) (con của map #1): trên ~20 site tin
tức kỹ thuật tiếng Anh mà người dùng hay đọc, mỗi site có gì để Textify chuyển sang chữ **không cần custom
selector**? Tiếp nối [`research.md`](research.md) (35 trang, phần lớn tiếng Việt).

Ngày đo: 2026-12-05. Công cụ: [`tools/detect.js`](tools/detect.js) (không đổi), [`tools/extras.js`](tools/extras.js)
(mới: nền tảng, nhóm item lặp, bình luận, paywall, trang chặn bot), [`tools/probe.js`](tools/probe.js) (thêm chế độ
`pair`: đo cả trang list lẫn một trang bài, đo cuộn), bộ trang [`tools/corpus-target.json`](tools/corpus-target.json).
Chỉ báo cáo sự thật và hệ quả; không chốt quyết định sản phẩm.

## 0. Bộ trang và giới hạn của phép đo

21 site × 2 trang (trang chủ / list + một bài) = 42 trang, cộng `/archive` của một Substack.

| Nhóm | Site |
|---|---|
| Tổng hợp / cộng đồng | Hacker News, Lobsters, dev.to, Ars Technica, The Register |
| AI | Simon Willison, Hugging Face Blog, MIT Technology Review (AI), The Batch, Latent Space |
| Fullstack | InfoQ, The New Stack, GitHub Blog, The Pragmatic Engineer |
| Cloud / data | AWS News Blog, Google Cloud Blog, Data Engineering Weekly, Towards Data Science |
| MBA | Harvard Business Review, Stratechery, Lenny's Newsletter |

Giới hạn:

- **Ars Technica, InfoQ**: trả `405` + header `x-amzn-waf-action: captcha` cho cả Chromium headless, `curl` lẫn
  Chrome thật (có cửa sổ) chạy từ máy đo. Đó là hành động CAPTCHA của AWS WAF: thiếu token → `405 Method Not
  Allowed` + trang CAPTCHA
  ([AWS WAF docs](https://docs.aws.amazon.com/waf/latest/developerguide/waf-captcha-and-challenge-actions.html)).
  RSS (`/feed/`, `feed.infoq.com`) vẫn `200`. Hai site này đo lại trên **bản Wayback Machine** (`ars-wb`,
  `infoq-wb`): tín hiệu SEO / HTML là của site, nhưng thanh công cụ Wayback có thêm vào DOM và link bị viết lại.
- **Stratechery**: `403` "Confirm you are human" (Cloudflare) với Chromium headless; Chrome thật (`HEADFUL=1
  CHROME=…`, **giữ UA gốc**; UA giả lệch phiên bản vẫn bị chặn) thì vào được.
- Trong extension thật, trang chạy trong trình duyệt của người dùng nên không bị chặn kiểu headless; nhưng CAPTCHA
  của AWS WAF (Ars, InfoQ) vẫn có thể hiện ra với người dùng thật, Textify phải nhận ra trang chặn (xem § 6).
- Paywall: đo không đăng nhập. Bài trả phí của Substack, HBR, Stratechery chỉ có phần xem trước.

## 1. Bảng từng site

Ký hiệu: **L** = trang list, **B** = trang bài. `det` = `Detect.run`, `fA` = `findArticle` hiện tại. `—` = không có.

### 1.1 Nền tảng, SEO, search

| Site | Nền tảng | JSON-LD (B) | `og:type` L / B | Search | `rel=next` | RSS | Chặn |
|---|---|---|---|---|---|---|---|
| HN | tự làm (bảng HTML) | — | — / — | ô `name=q` (Algolia) | `a[rel=next]` "More" (L) | ✓ | |
| Lobsters | Rails (mã nguồn mở) | — | website / article | OpenSearch | `a[rel=next]` `/page/2` (L) | ✓ | |
| dev.to | Forem (Rails, mã nguồn mở) | Article | website / article | OpenSearch + `form[role=search]` | — | ✓ | |
| Ars Technica | WordPress | NewsArticle | website / article | SearchAction `/search/{q}/` | — | — (`/feed/` có) | AWS WAF CAPTCHA |
| The Register | tự làm | NewsArticle | website / article | `form[role=search]` | — | — | |
| Simon Willison | Django tự làm | — | — / article | `input[type=search]` (L) | — | ✓ | |
| HF Blog | tự làm | SocialMediaPosting | website / website | — | — | ✓ | |
| MIT TR | WordPress | NewsArticle, Breadcrumb | website / article | — (DOM) | — | — | |
| The Batch | Next.js | CollectionPage (L), NewsArticle (B) | — / article | — | `a[rel=next]` `/page/2` (L) | — | |
| Latent Space | **beehiiv** (không còn Substack) | Article | website / article | `form[role=search]` | — | ✓ | |
| InfoQ | tự làm | NewsArticle | — / website | — | — | — (`feed.infoq.com` có) | AWS WAF CAPTCHA |
| The New Stack | WordPress (Yoast) | NewsArticle, Breadcrumb | website / article | SearchAction `?s={q}` (L + B) | — | ✓ | |
| GitHub Blog | WordPress | BlogPosting, Breadcrumb | website / article | — | — | ✓ | |
| Pragmatic Eng. | Substack | NewsArticle, Breadcrumb | **article** / article | SearchAction `/archive?…search={q}` (L) | — | ✓ | paywall |
| AWS News | tự làm | WebPage | — / article | — | `link[rel=next]` `/page/2/` (L) | ✓ | |
| Google Cloud Blog | tự làm | BlogPosting | website / website | ô `name=q` | — | ✓ (B) | |
| DE Weekly | Substack | NewsArticle, Breadcrumb | **article** / article | SearchAction (L) | — | ✓ | |
| TDS | WordPress (Yoast) | Article, Breadcrumb | website / article | SearchAction `?s={q}` (L + B) | — | ✓ | |
| HBR | Next.js | Article (B) | — / article | `form[role=search]` | — | — | paywall |
| Stratechery | WordPress (block theme) | — | website / article | `form[role=search]` (`wp-block-search`) | `a[rel=next]` (B: bài sau) | — | Cloudflare headless; paywall |
| Lenny's | Substack | NewsArticle, Breadcrumb | **article** / article | SearchAction (L) | — | ✓ | paywall |

Nền tảng: WordPress 6 (Ars, MIT TR, New Stack, GitHub Blog, TDS, Stratechery), Substack 3 (Pragmatic, DEW,
Lenny), beehiiv 1, Forem 1, Next.js 2 (The Batch, HBR), còn lại tự làm (HN, Lobsters, Register, Willison, HF,
InfoQ, AWS, Google Cloud). Dấu nhận: `/wp-content/` hoặc `link[rel="https://api.w.org/"]` (WordPress),
`substackcdn.com` (Substack), `media.beehiiv.com` (beehiiv), `crayons` + `forem` (Forem). `meta[name=generator]`
chỉ có ở 2/21 (New Stack: `WordPress 7.1.5`; Stratechery: `Site Kit by Google`), không đủ để nhận nền tảng.

### 1.2 Scope, title: `Detect` so với `findArticle` (trang bài)

| Site | `det` scope (nguồn, độ dài) | `fA` | So sánh | `title` của det |
|---|---|---|---|---|
| HN | — | — | không ai có (bảng `table`, không `main` / `article` / `h1`) | — |
| Lobsters | `main` 1 200 | `main` | trùng | **sai**: `h1` = "Lobsters" (logo) |
| dev.to | article duy nhất 6 702 | `article` | trùng | h1 ✓ |
| Ars (wb) | article duy nhất 5 627 | `article` | trùng | h1 ✓ |
| Register | skip link `#main` 2 341 | `main` 6 261 | det hẹp hơn, vẫn chứa h1 | h1 ✓ |
| Willison | — | — | không ai có (không `main` / `article`; `h1` là tên site) | **sai**: "Simon Willison's Weblog" |
| HF Blog | khối quanh h1 (`.prose`) 37 853 | `main` 39 144 | det hẹp hơn | h1 ✓ |
| MIT TR | skip link `#content` 5 723 | `main` | trùng | h1 ✓ |
| The Batch | khối quanh h1 (`.prose`) 25 752 | `article` 25 840 | det hẹp hơn chút | og:title ✓ (6 `h1`) |
| Latent Space | khối quanh h1 38 017 | `article` 37 315 (không chứa h1) | det rộng hơn, có tiêu đề | og:title ✓ |
| InfoQ (wb) | `main` 8 690 | `article` (không h1) | det rộng hơn | og:title ✓ (`h1` đầu là hộp cookie) |
| New Stack | khối quanh h1 4 956 | **—** | chỉ det có (không `main`, không `article`) | h1 ✓ |
| GitHub Blog | skip link `#main` 17 356 | `main` | trùng | h1 ✓ |
| Pragmatic | khối quanh h1 (`#main`) 1 906 | `article` 1 708 (không h1) | det rộng hơn; bài paywall | og:title ✓ (2 `h1`) |
| AWS News | article duy nhất 13 275 | `article` | trùng | h1 ✓ |
| Google Cloud | article duy nhất 6 172 | `article` | trùng | h1 ✓ |
| DE Weekly | khối quanh h1 (`#main`) 9 259 | `article` 7 837 (không h1) | det rộng hơn | og:title ✓ |
| TDS | khối quanh h1 (`article`) 14 370 | `main` 16 962 | det hẹp hơn | h1 ✓ |
| HBR | skip link `#main` 370 | `article` 370 | trùng; paywall | h1 ✓ |
| Stratechery | khối quanh h1 2 110 (`.passport-marketing-page`) | `main` 4 380 | det chọn khối quảng cáo đăng ký; paywall | og:title ✓ |
| Lenny's | khối quanh h1 (`#main`) 20 670 | `article` 20 496 (không h1) | det rộng hơn; paywall | og:title ✓ |

Tổng trên 21 trang bài:

| | Có scope |
|---|---|
| `findArticle` | 18 |
| `Detect` | 19 (thêm New Stack) |
| Không ai có | 2: HN, Simon Willison |

- **Trùng phần tử**: 8 (Lobsters, dev.to, Ars, MIT TR, GitHub, AWS, Google Cloud, HBR).
- **Substack (3/3) và beehiiv**: `article` của nền tảng **không chứa tiêu đề** (`h1` nằm ngoài); `findArticle`
  bỏ mất tiêu đề, `Detect` lấy `#main` có tiêu đề nhưng kèm nút chia sẻ / đăng ký.
- **`itemprop=articleBody`: 0/42.** JSON-LD `articleBody`: 1 (HBR, xem § 5). Chuỗi "cao" của research.md § 4
  không bao giờ kích hoạt trên bộ này; mọi scope đến từ `main` / `article` / skip link / khối quanh `h1`.
- **`title`**: 18/21 đúng. Sai 2 vì `h1` duy nhất là **tên site** (Lobsters, Willison), 1 site không có gì (HN).
  JSON-LD `headline` khớp `h1` 100% ở mọi trang có cả hai (trừ The Batch: `h1` = "News", headline là tên số báo).

### 1.3 Trang list

| Site | Nhóm lặp lớn nhất (extras.js) | Đúng? | Thêm / phân trang | Cuộn 3 lần |
|---|---|---|---|---|
| HN | `tr.athing.submission` ×29 | ✓ (meta ở `tr` anh em kế) | `a[rel=next]` "More" `?p=2` | không đổi |
| Lobsters | `li.story` ×24 (`ol.stories`) | ✓ | `a[rel=next]` `/page/2` | không đổi |
| dev.to | `div.crayons-story` ×17 | ✓ | — | không đổi (feed ban đầu) |
| Ars (wb) | `li.group.relative` ×5 | một khối nhỏ; trang có 36 `article` | nút "Load more" | — |
| Register | `li.column.scroll-item` ×50 | ✓ (nhiều dải lặp) | — | không đổi |
| Willison | `div.beat.segment` ×18 | một phần (link / note), bài dài là `div.entry` | link phân trang | không đổi |
| HF Blog | thẻ `article` ×20 | ✓ | link `?p=` | không đổi |
| MIT TR | `div` ×9 | ✓ | nút "Load more stories" | không đổi |
| The Batch | **không tìm được** | ✗: thẻ `article.card` có `a` **rỗng phủ cả thẻ** (stretched link), tiêu đề nằm ngoài `a` | `a[rel=next]` "Older Posts" | — |
| Latent Space | `div` ×4 (form) | ✗ | — | — |
| InfoQ (wb) | `li.news` ×11 | ✓ | "MORE NEWS" | — |
| New Stack | `div.col-50` ×12 | ✓ | nút "Show more" | không đổi |
| GitHub Blog | `li` ×4 | ✗ (bắt nhầm khối changelog) | — | — |
| Substack ×3 | `div.pc-borderRadius-sm.pc-display-flex.pc-padding-8` ×7–9 | ✓, **cùng chữ ký trên cả 3** | — | không đổi ở trang chủ |
| Substack `/archive` | cùng chữ ký ×11 | ✓ | **cuộn vô hạn**: `GET /api/v1/archive?sort=new&limit=12&cursor=…`, link `/p/` 48 → 144 sau 4 lần cuộn | lớn lên |
| AWS News | `article.blog-post` ×8 | ✓ | `link[rel=next]` `/page/2/` | không đổi |
| Google Cloud | `section` ×7 | một phần | nút "Load more stories" | không đổi |
| TDS | `li` ×9 (thẻ chứa `article`) | ✓ | nút "Show more" | không đổi |
| HBR | `div.K5DicG_content-box` ×7 | ✓ (class băm kiểu CSS module) | — | không đổi |
| Stratechery | `p` ×15 | ✗: trang chủ in **nguyên bài**, không phải danh sách | "Older Posts →" | — |

- JSON-LD `ItemList`: **0/21** trang list. `CollectionPage`: 1 (The Batch).
- `rel=next` trên trang list: 4/21 (HN, Lobsters, The Batch, AWS). Nút "load / show more": 6 (Ars, MIT TR, New Stack,
  Google Cloud, TDS, InfoQ). Không trang chủ nào lớn lên khi chỉ cuộn; cuộn vô hạn thấy ở Substack `/archive`.
- Nhóm lặp trên 21 trang list: đúng 14; một phần 3 (Willison, Google Cloud, Ars chỉ một khối); sai 4 (The Batch,
  Latent Space, GitHub Blog, Stratechery).

### 1.4 Bình luận

| Site | Cấu trúc | Tải |
|---|---|---|
| HN | **bảng phẳng**: mỗi bình luận một `tr.athing.comtr`, độ sâu ở `td.ind[indent=N]` (bài đo: 532 dòng, sâu tới 14). Cây phải dựng lại từ `indent`. Nút thu gọn `a.togg` | tất cả trong HTML một lần (528 bình luận). API chính thức có cây qua `kids` / `parent` ([HN API](https://github.com/HackerNews/API)) |
| Lobsters | **cây lồng**: `ol.comments > li.comments_subtree` lồng nhau (sâu 3), thu gọn bằng checkbox `comment_folder` (CSS, không JS) | tất cả trong HTML |
| dev.to | **cây lồng** `details` (sâu tới 6 trong bài đo); trang bài chỉ hiện "Top comments (50)": 14 nút gốc, có link "View full discussion (50 comments)" | một phần trong HTML, đủ ở `…/comments` |
| Substack | trang bài: vài bình luận gốc render sẵn (`.comment`); đủ ở `/p/<slug>/comments`, tải **lười** qua `GET /api/v1/post/<id>/comments?all_comments=true&sort=best_first`. JSON trả **cây** (`children`, `ancestor_path`) | API không công bố (quan sát). Lenny's: API trả `comments: []` cho khách (bình luận chỉ cho người trả phí) |
| Còn lại | Ars có link "0 Comments", AWS link "Comments"; các site khác không có bình luận trong trang | |

## 2. Tần suất tín hiệu (21 site, đã thay Ars / InfoQ bằng bản Wayback)

| Tín hiệu | List | Bài | Ghi chú |
|---|---|---|---|
| JSON-LD (≥ 1 khối) | 12 | 17 | |
| JSON-LD loại bài (`*Article`, `BlogPosting`…) | 1 | 16 | HF dùng `SocialMediaPosting` (không có trong `TYPE_MAP`) |
| `og:type` | 15 | 20 | |
| `og:type=article` | **3 (sai)** | 17 | Substack đặt `article` cho **trang chủ** |
| `og:site_name` | 16 | 16 | Substack trang bài không có (chỉ trang chủ) |
| `main` / `role=main` | 13 | 16 | |
| Skip link (đích dùng được) | 9 | 9 | |
| `itemprop=articleBody` | 0 | 0 | |
| SearchAction | 6 | 3 | Substack chỉ ở trang chủ (giống Rank Math ở research.md); Yoast (New Stack, TDS) và Ars có ở cả trang bài |
| OpenSearch | 2 | 2 | Lobsters, dev.to |
| Ô search trong DOM (det thấy) | 8 | 7 | nhiều site có nút kính lúp mở ô sau khi bấm → det không thấy |
| → có search (bất kỳ nguồn) | 15 | 11 | nhớ theo host thì 15/21 site |
| `rel=next` | 4 | 1 | Stratechery: `a[rel=next]` ở bài = **bài sau** |
| BreadcrumbList JSON-LD | 2 | 8 | DOM breadcrumb: 3 |
| RSS / Atom | 13 | 10 | 14/21 site có `link[rel=alternate]` ở ít nhất một trang; Ars, InfoQ có feed nhưng không khai trong HTML (bản Wayback) |
| `canonical` | 17 | 20 | |
| `data-nosnippet` | 1 | 1 | InfoQ |
| dialog / `aria-modal` | 10 | 13 | cookie, đăng ký |
| `type` det ra | 5 | 19 | 4/5 ở trang list là **sai** (Substack ×3 `og:type`, New Stack JSON-LD `Article` ở trang chủ) |

`Detect.run`: trung vị 5,6 ms, tối đa 28,5 ms (The Register, trang list 255 `article`).

## 3. Nền tảng: config theo nền tảng có đáng không?

| Nền tảng | Số site | Điểm chung đo được | Một config dùng được cho cả nhóm? |
|---|---|---|---|
| Substack | 3 | cùng chữ ký item (`div.pc-borderRadius-sm.pc-display-flex.pc-padding-8`), `og:type=article` sai ở trang chủ, `h1` tên site + `h1` bài, `article` không chứa tiêu đề, SearchAction `/archive?sort=search&search={q}` chỉ ở trang chủ, `/archive` cuộn vô hạn, bình luận ở `/p/<slug>/comments`, paywall `.paywall` + `isAccessibleForFree:false` | **Có**: mọi đặc điểm lặp lại y hệt trên 3/3; tên miền riêng (`newsletter.pragmaticengineer.com`, `lennysnewsletter.com`) nên phải **nhận theo dấu vết** (`substackcdn.com`), không theo host |
| WordPress | 6 | tham số search `s` là của WP core ([WP_Query](https://developer.wordpress.org/reference/classes/wp_query/#search-parameters)); SearchAction của New Stack / TDS đúng là `/?s={q}`, New Stack trả trang `search-results` (MIT TR, GitHub, Stratechery chưa kiểm; Ars dùng `/search/{q}/`). DOM khác nhau theo theme, không chung selector | **Một phần**: `search.url = /?s={q}` (nếu thử được), `feed`; scope / list vẫn phải đoán |
| beehiiv | 1 (Latent Space) | `article` không chứa tiêu đề, list trang chủ không bắt được | chưa đủ mẫu |
| Forem | 1 (dev.to) | Forem là mã nguồn mở, nhiều cộng đồng dùng chung giao diện | đủ cho dev.to; nhóm Forem khác chưa đo |
| Next.js / tự làm | 10 | không có điểm chung | không: theo host |

Hệ quả:

- Với bộ này, **Substack là nhóm duy nhất mà một config nền tảng thay được 3 config theo host**, và nó cũng là
  nhóm C-auto sai nhiều nhất (type, title, scope, list ẩn sau `/archive`, bình luận ở trang khác).
- WordPress chỉ chung ở tầng **URL** (search, feed), không chung ở tầng DOM.
- Cần một bước "nhận nền tảng" trước `Sites.resolve` (dấu vết trong HTML), vì Substack / beehiiv / WordPress đều
  chạy trên tên miền riêng.

## 4. Trang list: tự nhận ra được không?

Đo được:

1. **Không có tín hiệu SEO cho list**: `ItemList` 0/21, `CollectionPage` 1/21. `og:type` ở trang chủ thường
   `website` nhưng Substack ghi `article`; New Stack có JSON-LD `Article` ở trang chủ. → không thể dựa vào SEO để
   biết "đây là trang list".
2. **Nhóm anh em lặp (cùng tag + class, mỗi phần tử một link tiêu đề ≥ 15 ký tự, ≥ 4 phần tử)** tìm đúng item
   ở 14/21 trang list, kể cả HN (bảng), Lobsters, dev.to, Substack, AWS, TDS, HF, InfoQ.
3. Kiểu sai, mỗi kiểu một cách sửa có thể đo tiếp:
   - **Link rỗng phủ thẻ** (The Batch: `article.card > a` rỗng): cần chấp nhận item có `a` rỗng + heading.
   - **Trang chủ kiểu tạp chí nhiều dải** (Register 3 dải ×50, Google Cloud, GitHub, Ars): nhóm lớn nhất không phải
     danh sách chính; có thể cần gộp nhiều nhóm cùng chữ ký, hoặc ưu tiên nhóm nằm trong `main`.
   - **Trang chủ in nguyên bài** (Stratechery, Willison một phần): không phải list; ranh giới là `article` / `h2`
     lặp.
   - Đếm `article` là tín hiệu phụ mạnh: Ars 36, Register 255, HF 20, The Batch 19, TDS 28 trên trang list; trang
     bài thường 0–2 (ngoại lệ: Register 12, HF 18, TDS 10 do khối "bài liên quan").
4. **Tải thêm**: phân trang bằng `rel=next` (4) hoặc nút "Load / Show more" (6) hoặc "Older Posts" (2); cuộn vô hạn
   chỉ thấy ở Substack `/archive`. Regex chữ nút (`load|show|see|view more`, `older posts`, `more`) bắt được nút ở 10
   trang list; Lobsters, AWS chỉ có `rel=next`.
5. **Meta của item không cùng phần tử**: HN để điểm / tác giả / số bình luận ở `tr` anh em kế (đúng như
   `site-config.md` dự kiến với `"+ tr .score"`).

## 5. Paywall

| Site | Tín hiệu đo được |
|---|---|
| Substack (Pragmatic, Lenny's) bài trả phí | JSON-LD `isAccessibleForFree: false`, DOM `div.paywall`, `h2.paywall-title`, `div.paywall-cta`; bình luận cũng khoá |
| HBR | `isAccessibleForFree: false`, DOM `div.f6hLha_paywall`; DOM chỉ còn ~370–1 100 ký tự nhưng **JSON-LD `articleBody` có 25 554 ký tự** |
| MIT TR | `hasPart.cssSelector: .content-area` (đánh dấu vùng bài theo chuẩn paywall) |
| The Register, HF Blog, The Batch, DEW | `isAccessibleForFree: true` |
| Stratechery | không có JSON-LD; bài trả phí: det chọn nhầm khối quảng cáo đăng ký (`.passport-marketing-page`) |

Google mô tả `isAccessibleForFree` (bắt buộc) và `hasPart.cssSelector` (khuyên dùng, chỉ selector `.class`) cho
nội dung có paywall ([Google Search Central](https://developers.google.com/search/docs/appearance/structured-data/paywalled-content)).

Hệ quả: `isAccessibleForFree: false` là tín hiệu rẻ để **báo "bài bị khoá, chỉ phần xem trước"** thay vì để người
dùng thấy bài cụt. Chuyện HBR để nguyên văn trong JSON-LD là một sự thật kỹ thuật; có hiển thị nó hay không là
quyết định sản phẩm / pháp lý, không thuộc phạm vi nghiên cứu này. `Detect` hiện bỏ qua nó (không khớp DOM > 80%).

## 6. Hệ quả cho C-auto

**Điền được tự động ở hầu hết site** (không custom selector):

| Trường | Phủ | Ghi chú |
|---|---|---|
| `id` | 16/21 từ `og:site_name`; Substack lấy từ trang chủ, nhớ theo host | |
| `type` (trang bài) | 19/21 | thêm `SocialMediaPosting` vào bảng; **không tin `og:type` / `Article` ở trang chủ** (sai 4/5) |
| `title` | 18/21 | cần thêm quy tắc: bỏ `h1` trùng `og:site_name` / tên site (Lobsters, Willison) → rơi về `og:title` |
| `scope` | 19/21 (det), 18/21 (fA) | không có ứng viên "cao" nào; Substack / beehiiv cần lấy `#main` hoặc gộp `h1` + `article` |
| `meta` | 20/21 trang bài | JSON-LD hoặc `meta` / `time` |
| `search` | 15/21 site nếu nhớ theo host (SearchAction / OpenSearch / ô DOM) | ô ẩn sau nút kính lúp: det không thấy; WordPress `?s=` có thể bù MIT TR, GitHub Blog (chưa kiểm) |
| `feed` | 14/21 site | |
| `nav.next` | 5 trang | `rel=next` hiếm; nút "load more" phổ biến hơn → nên có ứng viên `list.more` theo chữ nút |
| `breadcrumb` | 8/21 trang bài | |

**Không tự điền được, cần built-in hoặc tầng mới**:

- **HN**: không `main` / `article` / `h1` / JSON-LD; bình luận là bảng phẳng với `indent`. Đúng như ví dụ
  `site-config.md` § 2: cần config riêng (đã dự kiến).
- **Simon Willison**: không `main` / `article`, `h1` là tên site; scope rỗng với cả hai thuật toán.
- **Substack** (3 site): một config theo nền tảng thay cho 3 config theo host (§ 3).
- **Trang chặn**: Ars / InfoQ (AWS WAF CAPTCHA, `x-amzn-waf-action` đọc được từ JS nhờ CORS), Stratechery
  (Cloudflare). Textify cần nhận trang chặn (tiêu đề "Human Verification", "Let's confirm you are human",
  "Just a moment") để không render nó như bài.

**List**: tự nhận được bằng nhóm lặp ở 14/21 trang chủ; SEO không giúp. Ba kiểu sai ở § 4 là việc đo tiếp.

**Bình luận**: mỗi site một kiểu (bảng phẳng + indent, `ol` lồng, `details` lồng, API lười của Substack); không có
tín hiệu chung (JSON-LD `comment` / `commentCount`: 0 trang). Nếu muốn bình luận dạng cây thì là config theo site /
nền tảng.

## 7. Chạy lại phép đo

Như research.md § 6, thêm `LOCALE` và chế độ Chrome thật:

```sh
mkdir -p <scratch>/probe && cd <scratch>/probe
npm init -y >/dev/null && npm i playwright && npx playwright install chromium
LOCALE=en-US NODE_PATH=$PWD/node_modules node <repo>/docs/auto-config/tools/probe.js \
  <repo>/docs/auto-config/tools/corpus-target.json out.json
# Stratechery (Cloudflare chặn headless): Chrome thật, giữ UA gốc
HEADFUL=1 CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ONLY=stratechery LOCALE=en-US \
  NODE_PATH=$PWD/node_modules node <repo>/docs/auto-config/tools/probe.js \
  <repo>/docs/auto-config/tools/corpus-target.json strat.json
```

Mỗi dòng in: tên`:l|a`, HTTP status, `type`, `@type` JSON-LD, nền tảng, nguồn scope / thẻ của `findArticle`,
nguồn search, nhóm lặp ×số (→ số sau khi cuộn), bình luận (số / độ sâu), trang chặn. `out.json` có thêm
`extras` (platform, list, comments, paywall, block) và `baseline.hasH1`. Trang bài của các site đổi hằng ngày;
`pick` trong corpus chọn link bài, `article` cố định URL (dùng cho bản Wayback).
