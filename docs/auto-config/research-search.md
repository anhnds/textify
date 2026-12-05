# C-auto: search ở 6 site chưa thấy

Trả lời [#22 "Search ở 6 site chưa thấy"](https://github.com/anhnds/textify/issues/22) (con của map #1). Tiếp nối
[`research-target-sites.md`](research-target-sites.md) § 1.1, § 2, § 6: 6/21 site không có SearchAction, OpenSearch
hay ô search mà `Detect` thấy. Ở đây đo xem từng site **có search không, ở đâu, URL dạng gì, có tín hiệu nào đọc
tự động được không**.

Ngày đo: 2026-12-05. Công cụ: [`tools/search-probe.js`](tools/search-probe.js) (mới), bộ trang
[`tools/corpus-search.json`](tools/corpus-search.json); thêm vài phép đo tay bằng Playwright (bấm nút, gõ từ khoá, theo
dõi điều hướng / request) và `curl`. Chỉ báo cáo sự thật và hệ quả; không chốt quyết định sản phẩm.

## 0. Cách đo và giới hạn

- Mỗi site: trang list + một trang bài, chạy `Detect.run` và `searchHints` (nút / link có chữ "search" trong
  `aria-label` / `title` / chữ, form có ô text, ô text có `placeholder` / `label` / `aria-label` chứa "search").
- Với mỗi URL search ứng viên: mở với `kubernetes` và với từ rác `zzqxnotfound`, so tiêu đề, `value` của input, độ
  dài nội dung. Giống hệt nhau → site **bỏ qua** tham số đó.
- **InfoQ**: vẫn `405` + AWS WAF CAPTCHA ("Let's confirm you are human") với Chromium headless và `curl`, kể cả
  `/search.action`. DOM đo trên bản Wayback; trang kết quả chỉ xem được qua snapshot Wayback cũ (xem § 1.4).
- **GitHub Blog**: `github.blog` giờ trả `301` sang **`blog.github.com`** (mọi đường dẫn, kể cả `?s=`).

## 1. Từng site

### 1.1 Hugging Face Blog: không có search cho blog

| | |
|---|---|
| Ô trên trang | nút ở header `button[aria-haspopup=dialog]` chữ "Search models, datasets, users" (của cả Hub, có trên trang list lẫn bài) |
| Nút đó tìm gì | gọi `GET /api/quicksearch?q=…&type=model&type=dataset&type=space&type=bucket&type=org&type=user`: **không có blog**. Enter → mở model đầu tiên (`/llamaindex/OCRia-nano-1` với "llama") |
| `?search=` / `?q=` trên `/blog` | bị bỏ qua (nội dung giống hệt với từ rác; `canonical` vẫn `/blog`) |
| `/search/full-text?q={q}` | trang thật, có phản ứng theo `q`, nhưng ô ghi "Search inside model cards, dataset cards, and app.py files": **không gồm blog** |
| Ghi chú | `GET /api/quicksearch?type=blog` được chấp nhận và có khoá `blogs`, nhưng trả 0 kết quả với mọi từ thử (`llama`, `qwen`, `transformers`). API không công bố (quan sát) |

Kết luận: không có search riêng cho blog; chỉ còn search bên ngoài (vd. Google `site:huggingface.co/blog`).

### 1.2 MIT Technology Review: có trang search, không có lối vào

| | |
|---|---|
| Ô trên trang | **không**: header chỉ có "Menu", "Sign in", "Subscribe"; drawer "Open menu" mở ra không có search. Không link nào tới `/search` trên trang chủ, trang chủ đề, trang bài (cả HTML thô lẫn DOM sau JS) |
| `/?s={q}` (WP core) | `200` nhưng **trả trang chủ** (tiêu đề "MIT Technology Review", nội dung giống hệt với từ rác): bị bỏ qua |
| `/search/?s={q}` | **trang kết quả thật**: tiêu đề "Search results: {q} \| MIT Technology Review", `body.body--search`, ô `input[name=s]` điền sẵn `{q}`, nội dung khác hẳn với từ rác (7 051 so với 2 282 ký tự) |
| Vì sao `/?s=` không chạy | site là WordPress **headless**: trình duyệt gọi `wp.technologyreview.com/wp-json/irving/v1/data/custom_search?s=…` (Irving, framework headless WordPress của Alley, [mã nguồn](https://github.com/alleyinteractive/irving)). Front-end tự định tuyến, chỉ route `/search/` đọc `s`. `link[rel="https://api.w.org/"]` không có trên trang |
| Ô trên trang kết quả | `form` không `action`, không `role`, chứa `input[name=s]` placeholder "Search for anything". `Detect` bắt được nhờ `input[name=s]`, **nhưng chỉ khi đã đứng ở `/search/`** |

Tham số `s` là tham số search của WP core ([WP_Query](https://developer.wordpress.org/reference/classes/wp_query/#search-parameters));
ở MIT TR nó vẫn là `s`, chỉ khác đường dẫn (`/search/` thay vì `/`).

### 1.3 The Batch: trang search riêng, không có URL search

| | |
|---|---|
| Lối vào | `a[href="/the-batch/search"][aria-label="Search The Batch"][title="Search"]` (icon kính lúp, không chữ) ở header, có trên trang list lẫn trang bài |
| Trang `/the-batch/search` | `input[type=search]` placeholder "Search here...", `aria-label="Search The Batch"`, **không nằm trong `form`**, không `name`. `Detect` bắt được (`input[type=search]`) khi đứng ở trang này |
| Gõ + Enter | kết quả hiện tại chỗ ("663 RESULTS" với "agents"), lấy từ `GET /api/trpc/ghost.search?…{"q":"agents",…}`; **URL không đổi** (`/the-batch/search`) |
| `?q=` / `?s=` / `?query=` / `?search=` / `?term=` | đều bị bỏ qua (nội dung giống hệt với từ rác, ô vẫn rỗng) |
| Mã nguồn trang | component `BatchSearch` giữ từ khoá trong `useState("")` (debounce 300 ms) rồi gọi `ghost.search`; không đọc tham số URL (chunk Next.js của trang, quan sát) |

Kết luận: có search, nhưng **không có URL template**; muốn tìm phải mở `/the-batch/search` rồi gõ vào ô.

### 1.4 InfoQ: ô search thấy được, `Detect` bỏ sót

| | |
|---|---|
| Ô trên trang | **hiện sẵn** ở header (trang chủ và trang bài, bản Wayback 2026-11): `form#searchForm[name=search-form][action="/search.action"]`, `input#search[name=queryString]` placeholder "Search", `label[for=search]` "Search", 2 input ẩn `page=1`, `searchOrder`. Không `method` → GET ([HTML: method mặc định là GET](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#attr-fs-method)) |
| Vì sao `Detect` không thấy | không `role=search`, không `type=search`, `name=queryString` không có trong danh sách `q|s|query|keyword|search|k|search_query` |
| URL search | `/search.action?queryString={q}&page=1&searchOrder=` (suy từ form; snapshot Wayback 2019 có đúng dạng này, vd. `search.action?queryString=DDD&page=1&searchOrder=&sst=…`) |
| Trang kết quả | không mở được trực tiếp (`405` WAF). Snapshot Wayback 2026-04 của `/search.action` là trang của chính InfoQ: `#searchResultsArea`, input ẩn `i_queryString`, "No results for" |

Kết luận: có search, URL đọc được từ chính form trong DOM; chỉ cần `Detect` nhận thêm ô có `label` / `placeholder`
"Search" hoặc `form[action*=search]`.

### 1.5 GitHub Blog: tuyên bố không có search

| | |
|---|---|
| Ô trên trang | không: header có Changelog, Docs, Customer stories, 2 nút CTA; drawer mobile chỉ có danh mục. Không form nào có ô text (ngoài email đăng ký) |
| `/?s={q}` | **`404`**, `robots: noindex, follow`, trang ghi nguyên văn: **"Search isn't available on the blog."**, kèm hai link: "Search GitHub for “{q}”" → `https://github.com/search?q={q}` và "Search the blog on Google" → `https://www.google.com/search?q=site%3Ablog.github.com+{q}` |
| `/search/?q={q}` | `404` "Whoops, we haven't written that blog post yet!" |
| Còn là WordPress? | `link[rel="https://api.w.org/"]` không có, `/wp-json/` `404`, `/wp-json/wp/v2/search` `404`; còn 2 chuỗi `wp-content` trong HTML (ảnh). Dấu WordPress mà `research-target-sites.md` § 1.1 ghi nhận đã gần hết sau khi chuyển sang `blog.github.com` |

Kết luận: không có search, theo chủ ý của site; chỉ search bên ngoài (Google `site:`, hoặc search của github.com,
không riêng blog).

### 1.6 AWS News Blog: ô search của cả aws.amazon.com

| | |
|---|---|
| Ô trên trang | header chung của AWS: `button#search-toggle[aria-label="Toggle search"]` (chữ "Search") và `input[type=text][role=combobox]` placeholder "I'm looking for...", `label[aria-label="Search"]`, **không `name`**, trong `form` không `action` / `role`. Ở viewport 1280 ô **đã hiện** (không phải ẩn sau nút) |
| Vì sao `Detect` không thấy | không `role=search`, không `type=search`, không `name` |
| Gõ + Enter | JS điều hướng tới **`https://aws.amazon.com/search/?searchQuery={q}`** (search toàn AWS: sản phẩm, docs, blog…) |
| Lọc chỉ blog | bấm tab "Blogs" → `…/search/?searchQuery={q}&filters=((id:provider,value:(blogs)))&sort=(id:relevance,direction:desc)`: **mọi blog AWS**, không riêng News Blog |
| `/blogs/aws/?s={q}` | `200` nhưng trả trang list bình thường (giống hệt với từ rác): bị bỏ qua |

Kết luận: có search, nhưng là search của cả AWS; URL template không nằm trong DOM (form không `action`), chỉ thấy
khi quan sát điều hướng sau Enter.

## 2. Tổng hợp

| Site | Có search? | Cách | URL template | Tín hiệu tự đọc được |
|---|---|---|---|---|
| HF Blog | **không** (cho blog) | ô Hub chỉ tìm model / dataset / space / user | — | — (nút header là search Hub, không phải blog) |
| MIT TR | có | trang `/search/`, **không có lối vào** từ trang nào | `/search/?s={q}` (`/?s=` bị bỏ qua) | không có trên trang list / bài; chỉ biết trước (hoặc thử) mới có |
| The Batch | có | trang search riêng, kết quả qua API, URL không đổi | **không có** | `a[aria-label^="Search"][href$="/search"]` → trang search; ở đó `input[type=search]` |
| InfoQ | có | ô hiện sẵn ở header | `/search.action?queryString={q}&page=1&searchOrder=` | `form[action="/search.action"]` + `label` / `placeholder` "Search" (`Detect` bỏ sót vì `name=queryString`) |
| GitHub Blog | **không** (site ghi rõ) | `/?s=` → 404 "Search isn't available on the blog." | — (chỉ Google `site:` / github.com/search) | — |
| AWS News | có (toàn AWS) | ô combobox ở header chung | `https://aws.amazon.com/search/?searchQuery={q}` (không riêng blog) | `button[aria-label="Toggle search"]`, ô có `label[aria-label=Search]` (`Detect` bỏ sót vì không `name` / `type`) |

Trên 6 site: 4 có search của site (MIT TR, The Batch, InfoQ, AWS), 2 không (HF Blog, GitHub Blog).

## 3. Hệ quả cho C-auto

**WordPress `?s=`**: không bù được site nào trong nhóm này. MIT TR là WordPress headless, `/?s=` trả trang chủ
(`200`, nên không thể dựa vào status để biết có chạy hay không); GitHub Blog không còn WordPress và `?s=` trả `404`
có chủ ý. Một ứng viên "thử `/?s=`" phải kiểm tra **nội dung** (tiêu đề / ô chứa từ khoá, khác với từ rác), không
chỉ status.

**Các tín hiệu mới đo được, theo mức tổng quát:**

| Tín hiệu | Site trong nhóm | `Detect` hiện tại |
|---|---|---|
| Ô text có `label` / `placeholder` / `aria-label` chứa "search" (không cần `name` chuẩn) | InfoQ, AWS (và The Batch ở trang search) | bỏ sót: chỉ xét `role`, `type=search`, 7 tên `name` |
| `form[action]` GET + tên ô → dựng được URL `action?name={q}&…` (kể cả input ẩn) | InfoQ | không dựng URL từ form |
| Link icon `aria-label` / `title` "Search…" trỏ tới trang `/…/search` | The Batch | không xét; và trang đích không có URL template |
| Nút `aria-label` chứa "search" (`Toggle search`) | AWS | không xét; ở AWS ô đã có sẵn trong DOM, nút chỉ đổi hiển thị |
| URL search chỉ biết bằng cách quan sát điều hướng sau Enter | AWS | ngoài phạm vi đọc DOM tĩnh |

- Nếu `Detect` nhận ô theo `label` / `placeholder` "search": InfoQ, AWS có `search.input` mà không cần custom
  selector (trang list lẫn bài). Bắt theo chữ có nhiễu: link bài có chữ "Search" trong tiêu đề (vd. The Batch
  "The Problem With LLM-Powered Search") cũng khớp nếu không giới hạn ở `aria-label` / `title` / ô input.
- Ở The Batch và AWS, search **không biểu diễn được bằng `search.url`**: The Batch cần "mở trang search rồi gõ"; AWS
  cần "gõ vào ô rồi Enter" (hoặc URL toàn AWS, không riêng blog).
- MIT TR có URL search hoạt động nhưng **không có tín hiệu nào trên trang** dẫn tới nó; chỉ đến được bằng tri thức
  biết trước (built-in / config theo host) hoặc thử ứng viên `/search/?s=` có kiểm tra nội dung.
- HF Blog, GitHub Blog: không có search của site; phần còn lại là search bên ngoài (Google `site:`), một lựa chọn
  sản phẩm không thuộc phạm vi đo này.

Cập nhật con số của `research-target-sites.md` § 2 / § 6 ("có search 15/21 site"): theo phép đo này **19/21 site có
search của chính site**; 15 đọc được bằng `Detect` hiện tại, 2 thêm được nếu `Detect` nhận ô theo nhãn (InfoQ, AWS),
2 cần tầng khác (The Batch: trang search; MIT TR: URL biết trước). 2/21 không có search (HF Blog, GitHub Blog).

## 4. Chạy lại phép đo

Cài như `research-target-sites.md` § 7, rồi:

```sh
NODE_PATH=$PWD/node_modules node <repo>/docs/auto-config/tools/search-probe.js \
  <repo>/docs/auto-config/tools/corpus-search.json search-out.json
# Q=llama để đổi từ khoá; ONLY=mittr,the-batch để lọc
```

Mỗi site in: với từng trang, nguồn search của `Detect`, nút / link "search", form có ô text, ô có nhãn "search", có
`api.w.org` không; với từng URL ứng viên: status, URL cuối, tiêu đề, từ khoá có trong tiêu đề / ô không, độ dài nội
dung so với từ rác, và kết luận "phản ứng theo q". Bước bấm nút / gõ + Enter (HF, The Batch, AWS) đo tay, không có
trong script.
