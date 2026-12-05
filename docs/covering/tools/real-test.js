#!/usr/bin/env node
/*
 * Đo chớp trên CỬA SỔ THẬT (không headless): mở Chromium có giao diện cài Textify, quay màn hình
 * bằng `screencapture -v` của macOS (thấy đúng thứ compositor hiển thị), rồi tách khung bằng frames.swift.
 * Ticket "Chặn vẽ trên Chrome thật".
 *
 *   swiftc -O -o /tmp/frames docs/covering/tools/frames.swift
 *   CHROME=<Chrome for Testing> FRAMES=/tmp/frames NODE_PATH=<thư mục có playwright>/node_modules \
 *     node docs/covering/tools/real-test.js <repo>
 *
 * Cần quyền Screen Recording cho terminal. Không đụng màn hình trong lúc chạy (cửa sổ phải nằm trên cùng).
 */
const { chromium } = require('playwright');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.resolve(process.argv[2] || '.');
const PORT = 8766;
const BASE = `http://localhost:${PORT}`;
const OVERLAY = '#readmode-extension';
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'real-test-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const classify = ([red, bg, white]) =>
  red > 0.3 ? 'ĐỎ' : bg > 0.995 ? 'trống' : white > 0.5 ? 'TRẮNG' : 'lớp phủ';

// quay vùng màn hình trong `sec` giây, chạy `act` trong lúc quay, trả về các đoạn [kind, từ ms, tới ms]
async function record(region, sec, act) {
  const file = path.join(OUT, `rec-${Date.now()}.mov`);
  const rec = spawn('screencapture', ['-x', '-v', '-V', String(sec), '-R' + region.join(','), file]);
  const done = new Promise(r => rec.on('exit', r));
  await sleep(700); // screencapture cần chút thời gian để bắt đầu
  const t0 = Date.now();
  const marks = await act();
  await done;
  const lines = execFileSync(process.env.FRAMES, [file], { encoding: 'utf8' }).trim().split('\n');
  const frames = lines.map(l => { const [ms, ...v] = l.split(' '); return { ms: +ms, kind: classify(v.map(Number)) }; });
  const segs = [];
  for (const f of frames) {
    const last = segs[segs.length - 1];
    if (last && last[0] === f.kind) last[2] = f.ms; else segs.push([f.kind, f.ms, f.ms]);
  }
  return { segs, marks, t0 };
}

const overlayLink = (page, text) => page.waitForFunction(([sel, text]) => {
  const a = [...(document.querySelector(sel)?.shadowRoot?.querySelectorAll('a') || [])].find(x => x.textContent.trim() === text);
  if (!a) return null;
  a.scrollIntoView({ block: 'center' });
  const r = a.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, [OVERLAY, text], { timeout: 30000 }).then(h => h.jsonValue());

const overlayOn = (page, timeout = 40000) =>
  page.waitForFunction(sel => document.querySelector(sel)?.shadowRoot?.querySelector('a'), OVERLAY, { timeout }).then(() => true, () => false);

(async () => {
  const server = spawn(process.execPath, [path.join(REPO, 'docs/covering/tools/slow-server.js'), String(PORT)]);
  await sleep(500);

  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'real-prof-')), {
    executablePath: process.env.CHROME,
    headless: false,
    viewport: null,
    args: ['--disable-extensions-except=' + REPO, '--load-extension=' + REPO, '--window-position=80,80', '--window-size=900,760'],
  });
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent('serviceworker');
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto(BASE + '/?d=0');
  await sw.evaluate(async base => {
    const [tab] = await chrome.tabs.query({ url: base + '/*' });
    await chrome.storage.session.set({ ['tab:' + tab.id]: true });
  }, BASE);
  await page.reload();
  if (!(await overlayOn(page))) throw new Error('lớp phủ không mở');
  await page.bringToFront();

  // vùng nội dung của cửa sổ (toạ độ điểm màn hình), chừa mép
  const win = await page.evaluate(() => ({ x: screenX, y: screenY + outerHeight - innerHeight, w: innerWidth, h: innerHeight }));
  const region = [win.x + 20, win.y + 20, win.w - 40, win.h - 40];
  console.log('cửa sổ', win, 'thư mục video', OUT);

  const results = [];
  const run = async (name, sec, act) => {
    const r = await record(region, sec, act);
    const bad = r.segs.filter(([k]) => k !== 'lớp phủ');
    const line = r.segs.map(([k, a, b]) => `${k} ${a}–${b}`).join(' | ');
    console.log(`${bad.length ? '✗' : '✓'} ${name.padEnd(28)} ${line}  ${JSON.stringify(r.marks)}`);
    results.push({ name, segs: r.segs, marks: r.marks });
  };
  const clickTo = (text, sec) => run('click ' + text, sec, async () => {
    const box = await overlayLink(page, text);
    const t = Date.now();
    await page.mouse.click(box.x, box.y);
    await page.waitForLoadState('domcontentloaded', { timeout: 60000 }).catch(() => {});
    const on = await overlayOn(page);
    return { lớpPhủMớiSau: Date.now() - t, on };
  });

  if (process.env.REPEAT) { // lặp trang nhanh để đo tần suất lộ khung
    for (let i = 0; i < +process.env.REPEAT; i++) {
      await clickTo('body trễ 0ms', 3);
      await clickTo('TTFB trễ 0ms', 3);
    }
  } else if (!process.env.ONLY) {
  for (const mode of ['body', 'TTFB']) {
    for (const d of [0, 1000, 3000, 6000, 10000, 20000]) {
      await clickTo(`${mode} trễ ${d}ms`, Math.ceil(d / 1000) + 4);
    }
  }
  // về trang trễ 3s rồi thử back / forward / reload / gõ URL
  await clickTo('body trễ 3000ms', 7);
  await clickTo('body trễ 0ms', 4);
  await run('back (về trang 3s)', 8, async () => { const t = Date.now(); await page.goBack({ timeout: 60000 }); return { ms: Date.now() - t, on: await overlayOn(page) }; });
  await run('forward', 5, async () => { const t = Date.now(); await page.goForward({ timeout: 60000 }); return { ms: Date.now() - t, on: await overlayOn(page) }; });
  await page.goto(BASE + '/?d=3000');
  await overlayOn(page);
  await run('reload trang 3s', 8, async () => { const t = Date.now(); await page.reload({ timeout: 60000 }); return { ms: Date.now() - t, on: await overlayOn(page) }; });
  await run('gõ URL trang 6s', 11, async () => { const t = Date.now(); await page.goto(BASE + '/?d=6000', { timeout: 60000 }); return { ms: Date.now() - t, on: await overlayOn(page) }; });
  }

  // tab không bật: trang gốc phải hiện bình thường. Tạo bằng chrome.tabs.create (không có opener,
  // nếu không Textify coi là tab con của tab đang bật và bật luôn).
  await run('tab không bật, trang 3s', 7, async () => {
    const t = Date.now();
    const [other] = await Promise.all([ctx.waitForEvent('page'), sw.evaluate(url => chrome.tabs.create({ url }), BASE + '/?d=3000')]);
    await other.waitForLoadState('load');
    return { ms: Date.now() - t, on: await overlayOn(other, 1500) };
  });

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  await ctx.close();
  server.kill();
})().catch(e => { console.error(e); process.exit(1); });
