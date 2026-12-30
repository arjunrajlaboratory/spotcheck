// Chrome owns connection and cleanup. The same DOM implementation also runs
// without extension permissions when an author embeds SpotCheck in a page.
import { attachPage, type PageAdapter, type PanelMessage } from '@arjunrajlaboratory/spotcheck/page';

declare global {
  interface Window {
    __spotCheckPageAdapter?: () => void;
    __glancePageAdapter?: () => void;
  }
}

if (window === window.top && document.documentElement) {
  window.__glancePageAdapter?.();
  window.__spotCheckPageAdapter?.();
  let active: chrome.runtime.Port | undefined;
  let page: PageAdapter | undefined;
  let closed = false;
  const expiry = setTimeout(dispose, 10000);
  window.__spotCheckPageAdapter = dispose;
  chrome.runtime.onConnect.addListener(connect);

  function receive(message: PanelMessage) {
    page?.send(message);
  }
  function connect(port: chrome.runtime.Port) {
    if (
      port.name !== 'spotcheck-review' ||
      active ||
      (port.sender?.id && port.sender.id !== chrome.runtime.id)
    )
      return;
    clearTimeout(expiry);
    active = port;
    port.onMessage.addListener(receive);
    port.onDisconnect.addListener(dispose);
    page = attachPage(
      (message) => {
        try {
          port.postMessage(message);
        } catch {
          dispose();
        }
      },
      document.body,
      dispose
    );
    if (closed) page.destroy();
  }
  function dispose() {
    if (closed) return;
    closed = true;
    clearTimeout(expiry);
    try {
      chrome.runtime.onConnect.removeListener(connect);
    } catch {}
    if (active) {
      active.onMessage.removeListener(receive);
      active.onDisconnect.removeListener(dispose);
      try {
        active.disconnect();
      } catch {}
    }
    page?.destroy();
    if (window.__spotCheckPageAdapter === dispose) delete window.__spotCheckPageAdapter;
  }
}
