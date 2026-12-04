'use client';

import { useLayoutEffect, type RefObject } from 'react';
import { analyticsChoiceSelector } from './homepage-enquiry-entry';

export function useHomepageEnquiryEntry(sectionRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const entry = window.wetrendsEnquiryEntry;
    if (!section || !entry?.pending || entry.url !== window.location.href) return;

    const listeners = new AbortController();
    let frame = 0;
    const cleanUp = () => {
      listeners.abort();
      window.cancelAnimationFrame(frame);
    };
    const resolveAfterLayout = () => {
      frame = window.requestAnimationFrame(() => {
        if (!entry.pending || !section.getClientRects().length) return;
        entry.finish();
        const focused = document.activeElement;
        if (entry.url === window.location.href && (focused === document.body || focused?.closest(analyticsChoiceSelector)) &&
          Math.abs(section.getBoundingClientRect().top) > 1) {
          section.scrollIntoView({ behavior: 'instant', block: 'start' });
        }
      });
    };

    // Give native fragment navigation or reload restoration its turn first.
    if (document.readyState === 'complete') resolveAfterLayout();
    else window.addEventListener('load', resolveAfterLayout, { signal: listeners.signal, once: true });

    return cleanUp;
  }, [sectionRef]);
}
