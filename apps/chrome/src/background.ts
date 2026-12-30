// A toolbar click or command opens the panel with temporary access only to that tab.
chrome.action.onClicked.addListener((tab) => {
  const { id, windowId } = tab;
  if (id === undefined || windowId === undefined) return;
  // Call open synchronously in the original user gesture. Both a cold and an
  // already open panel will pick up the same request from session storage.
  void chrome.sidePanel.open({ windowId }).catch(() => {
    void chrome.action.setTitle({ tabId: id, title: 'Open SpotCheck in Chrome’s side panel and retry' });
  });
  void chrome.storage.session.set({
    ['open:' + windowId]: { tabId: id, serial: crypto.randomUUID() },
  });
});

chrome.tabs.onRemoved.addListener(async (tabId, info) => {
  const prefix = 'review:' + tabId + ':',
    key = 'open:' + info.windowId;
  const keys = await chrome.storage.session.getKeys();
  const remove = keys.filter((k) => k.startsWith(prefix));
  const data = await chrome.storage.session.get(key);
  const current = data[key] as { tabId: number } | undefined;
  if (current?.tabId === tabId) remove.push(key);
  if (remove.length) await chrome.storage.session.remove(remove);
});
chrome.windows.onRemoved.addListener((id) => {
  void chrome.storage.session.remove('open:' + id);
});
