export const analyticsChoiceSelector = '[data-analytics-choice]';

declare global {
  interface Window {
    wetrendsEnquiryEntry?: { url: string; pending: boolean; finish: () => void };
  }
}

// The browser can follow the server-rendered anchor before React hydrates it.
// Keep the same entry state from that first paint through the layout check.
export const homepageEnquiryEntryScript = `(() => {
  const { href, pathname, hash } = location;
  const navigation = performance.getEntriesByType('navigation')[0];
  if (pathname !== '/' || hash !== '#contact' || navigation?.name !== href ||
      navigation.type === 'back_forward' || window.wetrendsEnquiryEntry) return;

  const listeners = new AbortController();
  const entry = window.wetrendsEnquiryEntry = {
    url: href,
    pending: true,
    finish() {
      entry.pending = false;
      listeners.abort();
    },
  };
  const scrollKeys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];
  const options = { signal: listeners.signal, passive: true, capture: true };
  function cancelForInput(event) {
    const choice = event.target instanceof Element && event.target.closest('${analyticsChoiceSelector}');
    if (event.type === 'keydown') {
      if (!scrollKeys.includes(event.key) || (choice && event.key === ' ')) return;
    } else if (choice && (event.type === 'pointerdown' || event.type === 'focusin')) {
      return;
    }
    entry.finish();
  }
  for (const event of ['wheel', 'touchmove', 'pointerdown', 'keydown', 'focusin']) {
    window.addEventListener(event, cancelForInput, options);
  }
  for (const event of ['hashchange', 'popstate', 'pagehide']) {
    window.addEventListener(event, entry.finish, options);
  }
})();`;
