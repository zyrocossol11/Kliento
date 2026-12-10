const ext = typeof browser !== 'undefined' ? browser : chrome;

const statusBanner = document.getElementById('status-banner');
const captureForm = document.getElementById('capture-form');
const settingsForm = document.getElementById('settings-form');
const toggleSettingsBtn = document.getElementById('toggle-settings');
const cancelSettingsBtn = document.getElementById('cancel-settings');

const titleInput = document.getElementById('page-title');
const urlInput = document.getElementById('page-url');
const tagsInput = document.getElementById('page-tags');
const noteInput = document.getElementById('page-note');
const saveBtn = document.getElementById('save-btn');
const openIndexLink = document.getElementById('open-index');

const serverUrlInput = document.getElementById('server-url');
const apiTokenInput = document.getElementById('api-token');
const instantSaveInput = document.getElementById('instant-save');

function showBanner(text, type) {
  statusBanner.textContent = text;
  statusBanner.className = `banner ${type}`;
}

function clearBanner() {
  statusBanner.textContent = '';
  statusBanner.className = 'banner hidden';
}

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

function isWebUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function showView(mode) {
  if (mode === 'settings') {
    captureForm.classList.add('hidden');
    settingsForm.classList.remove('hidden');
    toggleSettingsBtn.textContent = 'Capture';
  } else {
    settingsForm.classList.add('hidden');
    captureForm.classList.remove('hidden');
    toggleSettingsBtn.textContent = 'Settings';
  }
}

async function sendBookmark() {
  const stored = await ext.storage.local.get(['serverUrl', 'apiToken']);
  const serverUrl = normalizeServerUrl(stored.serverUrl || 'http://localhost:3000');
  if (!serverUrl) {
    showBanner('Configure a valid http:// or https:// server URL in Settings.', 'error');
    showView('settings');
    return;
  }

  const url = urlInput.value.trim();
  if (!isWebUrl(url)) {
    showBanner('Only http:// and https:// pages can be indexed.', 'error');
    return;
  }

  const tags = tagsInput.value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const headers = { 'Content-Type': 'application/json' };
  if (stored.apiToken) {
    headers.Authorization = `Bearer ${stored.apiToken}`;
  }

  saveBtn.disabled = true;
  clearBanner();

  try {
    const res = await fetch(`${serverUrl}/api/bookmarks`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        url,
        title: titleInput.value.trim(),
        tags,
        note: noteInput.value.trim(),
        source: 'extension',
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Server returned ${res.status}`);
    }

    showBanner(
      data.created
        ? 'Saved to your Kliento index.'
        : 'Updated existing bookmark in your Kliento index.',
      'success'
    );
    saveBtn.textContent = 'Update Bookmark';
  } catch (err) {
    showBanner(err.message || 'Unable to connect to Kliento server.', 'error');
  } finally {
    saveBtn.disabled = false;
  }
}

async function init() {
  const stored = await ext.storage.local.get([
    'serverUrl',
    'apiToken',
    'instantSave',
  ]);
  const serverUrl = normalizeServerUrl(stored.serverUrl || 'http://localhost:3000');
  const instantSave = stored.instantSave !== false;

  serverUrlInput.value = serverUrl || 'http://localhost:3000';
  apiTokenInput.value = stored.apiToken || '';
  instantSaveInput.checked = instantSave;
  openIndexLink.href = serverUrl || 'http://localhost:3000';

  const tabs = await ext.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];

  if (activeTab && activeTab.url) {
    urlInput.value = activeTab.url;
    titleInput.value = activeTab.title || '';
  }

  if (!stored.serverUrl) {
    showBanner('Confirm your Kliento server URL to get started.', 'success');
    showView('settings');
    return;
  }

  if (!activeTab || !isWebUrl(activeTab.url)) {
    showBanner('Open any http:// or https:// website to send it to Kliento.', 'error');
    return;
  }

  if (instantSave) {
    await sendBookmark();
  }
}

captureForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  await sendBookmark();
});

settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const normalized = normalizeServerUrl(serverUrlInput.value);
  if (!normalized) {
    showBanner('Enter a valid http:// or https:// server URL.', 'error');
    return;
  }

  await ext.storage.local.set({
    serverUrl: normalized,
    apiToken: apiTokenInput.value.trim(),
    instantSave: instantSaveInput.checked,
  });

  openIndexLink.href = normalized;
  clearBanner();
  showView('capture');

  if (instantSaveInput.checked && isWebUrl(urlInput.value.trim())) {
    await sendBookmark();
  } else {
    showBanner('Extension settings saved.', 'success');
  }
});

toggleSettingsBtn.addEventListener('click', () => {
  const inSettings = !settingsForm.classList.contains('hidden');
  clearBanner();
  showView(inSettings ? 'capture' : 'settings');
});

cancelSettingsBtn.addEventListener('click', () => {
  clearBanner();
  showView('capture');
});

init();
