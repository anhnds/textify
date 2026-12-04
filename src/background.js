/* Textify — service worker
 * Giữ trạng thái bật/tắt theo từng tab (chrome.storage.session, sống qua
 * lúc service worker bị dừng). Tab đang bật thì mọi trang mới mở trong tab
 * đó (click link, back/forward, SPA đổi URL) đều vào lớp phủ luôn:
 * YouTube -> YouTubeView, trang khác -> ReadMode (content.js tự chọn).
 */
'use strict';

const KEY = tabId => 'tab:' + tabId;
const FILES = ['src/page-cover.js', 'src/look.js', 'src/sites.js', 'src/tray.js', 'src/readmode.js', 'src/youtube.js', 'src/content.js'];

const isEnabled = async tabId =>
  !!(await chrome.storage.session.get(KEY(tabId)))[KEY(tabId)];

const setBadge = (tabId, enabled) => {
  chrome.action.setBadgeText({ tabId, text: enabled ? 'ON' : '' }).catch(() => undefined);
  chrome.action.setTitle({
    tabId,
    title: 'Textify: ' + (enabled ? 'đang bật (giữ khi sang trang mới)' : 'tắt'),
  }).catch(() => undefined);
};

const setEnabled = async (tabId, enabled) => {
  if (enabled) await chrome.storage.session.set({ [KEY(tabId)]: true });
  else await chrome.storage.session.remove(KEY(tabId));

  setBadge(tabId, enabled);
};

const sendToTab = (tabId, message) =>
  chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => undefined);

// Tab mở trước khi cài extension chưa có content script: chèn vào
const ensureInjected = async tabId => {
  const pong = await sendToTab(tabId, { type: 'textify:ping' });
  if (pong?.ok) return;

  await chrome.scripting.executeScript({
    target: { tabId },
    files: FILES,
  });
};

const toggle = async tab => {
  if (!tab?.id) return;

  const enabled = !(await isEnabled(tab.id));
  await setEnabled(tab.id, enabled);

  if (!enabled) {
    await sendToTab(tab.id, { type: 'textify:close' });
    return;
  }

  try {
    await ensureInjected(tab.id);
    // Tab vừa được chèn script tự hỏi trạng thái và mở; gửi thêm cho chắc
    // (open() bỏ qua nếu đã mở)
    await sendToTab(tab.id, { type: 'textify:open' });
  } catch (error) {
    // chrome://, Web Store, PDF viewer...: không chèn được
    console.warn('[textify]', tab.url, error);
    await setEnabled(tab.id, false);
    chrome.action.setBadgeText({ tabId: tab.id, text: '×' }).catch(() => undefined);
  }
};

chrome.action.onClicked.addListener(toggle);

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (!command.startsWith('toggle')) return;

  tab ??= (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  toggle(tab);
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const tabId = sender.tab?.id;
  if (!tabId) return false;

  switch (message?.type) {
    case 'textify:query':
      isEnabled(tabId).then(enabled => {
        setBadge(tabId, enabled);   // badge bị reset khi tab đổi trang
        reply({ enabled });
      });
      return true;

    case 'textify:set':
      setEnabled(tabId, !!message.enabled).then(() => reply({ ok: true }));
      return true;

    default:
      return false;
  }
});

// SPA: URL đổi bằng history.pushState -> báo content script mở lại
chrome.webNavigation.onHistoryStateUpdated.addListener(async ({ tabId, frameId }) => {
  if (frameId !== 0 || !(await isEnabled(tabId))) return;
  sendToTab(tabId, { type: 'textify:navigated' });
});

// Link mở tab mới (cmd/ctrl+click, target=_blank) thừa hưởng trạng thái tab gốc
chrome.tabs.onCreated.addListener(async tab => {
  if (tab.openerTabId && (await isEnabled(tab.openerTabId))) {
    await setEnabled(tab.id, true);
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  chrome.storage.session.remove(KEY(tabId));
});
