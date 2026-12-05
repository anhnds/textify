#!/usr/bin/env node
/*
 * Server trang chậm để kiểm tra chặn vẽ trên cửa sổ Chrome thật (ticket "Chặn vẽ trên Chrome thật").
 *   node docs/covering/tools/slow-server.js [port=8765]
 * Mở http://localhost:8765/?d=0, bật Textify, rồi click các link trễ 1s / 3s / 6s / 10s / 20s.
 * Trang gốc nền ĐỎ: thấy đỏ = trang gốc lộ ra; thấy nền trống (màu theme, không chữ) = khung trống.
 * Trễ áp lên phần thân sau khi đã gửi <head> (giống trang thật tải chậm), ?mode=ttfb thì trễ trước byte đầu.
 */
const http = require('http');
const port = +process.argv[2] || 8765;
const DELAYS = [0, 1000, 3000, 6000, 10000, 20000];

const head = d => `<!doctype html><html><head><meta charset="utf-8"><title>Trễ ${d}ms</title>
<style>html,body{background:#d00;color:#fff;font:16px/1.6 system-ui;margin:0;padding:24px}a{color:#ff0}</style></head>`;
const body = (d, mode) => `<body><main><article><h1>Trang trễ ${d}ms (${mode})</h1>
<p>Nạp lúc ${new Date().toLocaleTimeString()}. Nền đỏ là trang gốc: nếu thấy đỏ khi Textify đang bật thì trang gốc đã lộ ra.</p>
<h2>Trễ sau &lt;head&gt; (body chậm)</h2><ul>${DELAYS.map(x => `<li><a href="/?d=${x}">body trễ ${x}ms</a></li>`).join('')}</ul>
<h2>Trễ trước byte đầu (TTFB chậm)</h2><ul>${DELAYS.map(x => `<li><a href="/?d=${x}&mode=ttfb">TTFB trễ ${x}ms</a></li>`).join('')}</ul>
<p>${'Đoạn văn để read mode có nội dung. '.repeat(20)}</p></article></main></body></html>`;

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/') { res.writeHead(404); return res.end(); }
  const d = Math.min(+url.searchParams.get('d') || 0, 60000);
  const mode = url.searchParams.get('mode') === 'ttfb' ? 'ttfb' : 'body';
  const send = () => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); };
  if (mode === 'ttfb') {
    setTimeout(() => { send(); res.end(head(d) + body(d, mode)); }, d);
  } else {
    send(); res.write(head(d));
    setTimeout(() => res.end(body(d, mode)), d);
  }
}).listen(port, () => console.log(`http://localhost:${port}/?d=0`));
