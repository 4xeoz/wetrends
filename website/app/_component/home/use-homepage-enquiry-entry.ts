'use client';

import { useLayoutEffect, type RefObject } from 'react';

let enquiryEntryResolved = false;

export function useHomepageEnquiryEntry(sectionRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    // The navigation entry identifies the address that loaded this document.
    if (!section || enquiryEntryResolved || window.location.hash !== '#contact' ||
      navigation?.name !== window.location.href || navigation.type === 'back_forward') return;

    const listeners = new AbortController();
    let frame = 0;
    const cleanUp = () => {
      listeners.abort();
      window.cancelAnimationFrame(frame);
    };
    const finish = () => {
      enquiryEntryResolved = true;
      cleanUp();
    };
    const resolveAfterLayout = () => {
      frame = window.requestAnimationFrame(() => {
        if (!section.getClientRects().length) {
          cleanUp();
          return;
        }
        finish();
        if (window.location.href === navigation.name && document.activeElement === document.body &&
          Math.abs(section.getBoundingClientRect().top) > 1) {
          section.scrollIntoView({ behavior: 'instant', block: 'start' });
        }
      });
    };

    // Give native fragment navigation or reload restoration its turn first.
    const options = { signal: listeners.signal, passive: true, capture: true };
    for (const event of ['wheel', 'pointerdown', 'keydown', 'focusin', 'hashchange', 'popstate']) {
      window.addEventListener(event, finish, options);
    }
    if (document.readyState === 'complete') resolveAfterLayout();
    else window.addEventListener('load', resolveAfterLayout, { signal: listeners.signal, once: true });

    return cleanUp;
  }, [sectionRef]);
}
