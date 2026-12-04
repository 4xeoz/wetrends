'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

export const enquiryResourceNoticeId = 'homepage-enquiry-resource-notice';

type KeyboardTarget = 'enquiry' | 'composer';

// Allow for the toggle, panel gap and heading, and a 44px card touch target.
const clipboardAccessHeight = 164;

export function useHomepageKeyboard(
  onClose: () => void,
  composer: RefObject<HTMLFormElement | null>,
  surface: RefObject<HTMLElement | null>,
) {
  const target = useRef<KeyboardTarget | null>(null);
  const [noticeTarget, setNoticeTarget] = useState<KeyboardTarget | null>(null);
  const [noticeSlot, setNoticeSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    const touchViewport = window.matchMedia('(max-width: 1023px) and (any-pointer: coarse)');
    let inlineLift = 0;
    const refreshNoticeSlot = () => setNoticeSlot(document.getElementById(enquiryResourceNoticeId));
    const update = () => {
      const field = document.activeElement;
      const editingComposer = field instanceof HTMLInputElement && composer.current?.contains(field);
      const editingEnquiry = (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        Boolean(field.form?.querySelector(`#${enquiryResourceNoticeId}`));
      // Ignore browser chrome and pinch zoom. Focus can move before the keyboard finishes closing.
      const obscuredHeight = window.innerHeight - viewport.height * viewport.scale;
      const previous = target.current;
      const next = touchViewport.matches && obscuredHeight > 120
        ? editingComposer ? 'composer' : editingEnquiry ? 'enquiry' : previous
        : null;
      target.current = next;
      if (next !== previous) setNoticeTarget(next);
      if (previous && !next) onClose();

      const panel = surface.current;
      if (next === 'composer' && composer.current) {
        const viewportBottom = viewport.offsetTop + viewport.height;
        // The corner guide sits at the layout viewport edge. Inline guides may need a
        // smaller lift before the browser pans to the field. Keep their layout slots in place.
        if (panel?.dataset.avatarPlacement === 'corner') {
          const lift = Math.max(0, window.innerHeight - viewportBottom);
          panel.style.setProperty('--avatar-keyboard-lift', `${lift}px`);
          panel.style.setProperty('--avatar-keyboard-inset', `${obscuredHeight}px`);
        } else if (panel) {
          const naturalBottom = composer.current.getBoundingClientRect().bottom + inlineLift;
          inlineLift = Math.max(0, naturalBottom + 12 - viewportBottom);
          panel.style.setProperty('--avatar-keyboard-inline-translate', `0 ${-inlineLift}px`);
        }
      } else if (previous) {
        inlineLift = 0;
        panel?.style.removeProperty('--avatar-keyboard-lift');
        panel?.style.removeProperty('--avatar-keyboard-inset');
        panel?.style.removeProperty('--avatar-keyboard-inline-translate');
      }
    };
    const onFocusIn = () => {
      refreshNoticeSlot();
      update();
    };

    onFocusIn();
    document.addEventListener('focusin', onFocusIn);
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, { passive: true });
    const placement = new MutationObserver(update);
    if (surface.current) placement.observe(surface.current, { attributeFilter: ['data-avatar-placement'] });
    touchViewport.addEventListener('change', update);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update);
      placement.disconnect();
      touchViewport.removeEventListener('change', update);
    };
  }, [composer, onClose, surface]);

  function shouldDeferClipboard() {
    if (target.current === 'enquiry') return true;
    if (target.current !== 'composer') return false;
    const viewport = window.visualViewport;
    const panel = surface.current;
    const form = composer.current;
    if (!viewport || !panel || !form) return false;
    const { top, bottom } = panel.getBoundingClientRect();
    const viewportTop = viewport.offsetTop;
    const viewportBottom = viewportTop + viewport.height;
    const controls = form.getBoundingClientRect();
    if (controls.top < viewportTop || controls.bottom > viewportBottom) return true;
    // Mobile Clipboard opens above the corner guide and below the two inline guides.
    const room = panel.dataset.avatarPlacement === 'corner' ? top - viewportTop : viewportBottom - bottom;
    return room < clipboardAccessHeight;
  }

  return { noticeSlot, noticeTarget, shouldDeferClipboard };
}
