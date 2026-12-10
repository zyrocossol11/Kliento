const ext = typeof browser !== 'undefined' ? browser : chrome;

function normalizeServerUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

async function setBadge(text, color) {
  try {
    await ext.action.setBadgeBackgroundColor({ color });
    await ext.action.setBadgeText({ text });
    setTimeout(() => {
      ext.action.setBadgeText({ text: '' }).catch(() => {});
    }, 2500);
  } catch {
    // Ignore badge errors on unsupported contexts
  }
}

async function sendTabToIndex(tab) {
  if (!tab || !tab.url || (!tab.url.startsWith('http://') && !tab.url.startsWith('https://'))) {
    await setBadge('!', '#dc2626');
    return;
  }

  const stored = await ext.storage.local.get(['serverUrl', 'apiToken']);
  const serverUrl = normalizeServerUrl(stored.serverUrl || 'http://localhost:3000');
  if (!serverUrl) {
    await setBadge('!', '#dc2626');
    return;
  }

  const headers = { 'Content-Type': 'application/json' };
  if (stored.apiToken) {
    headers.Authorization = `Bearer ${stored.apiToken}`;
  }

  try {
    const res = await fetch(`${serverUrl}/api/bookmarks`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        url: tab.url,
        title: tab.title || '',
        source: 'extension',
      }),
    });
    if (!res.ok) {
      await setBadge('!', '#dc2626');
      return;
    }
    await setBadge('OK', '#2563eb');
  } catch {
    await setBadge('!', '#dc2626');
  }
}

ext.runtime.onInstalled.addListener(async () => {
  if (!ext.contextMenus) return;
  try {
    await ext.contextMenus.removeAll();
    ext.contextMenus.create({
      id: 'kliento-save-page',
      title: 'Save to Kliento',
      contexts: ['page', 'link'],
    });
  } catch {
    // Ignore duplicate context menu errors
  }
});

if (ext.contextMenus) {
  ext.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== 'kliento-save-page') return;
    if (info.linkUrl) {
      await sendTabToIndex({ url: info.linkUrl, title: info.linkText || '' });
    } else if (tab) {
      await sendTabToIndex(tab);
    }
  });
}

if (ext.commands) {
  ext.commands.onCommand.addListener(async (command) => {
    if (command !== 'save-current-tab') return;
    const tabs = await ext.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]) {
      await sendTabToIndex(tabs[0]);
    }
  });
}
