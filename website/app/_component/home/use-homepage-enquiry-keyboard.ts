'use client';

import { useEffect, useRef, useState } from 'react';

export const enquiryResourceNoticeId = 'homepage-enquiry-resource-notice';

export function useHomepageEnquiryKeyboard(onClose: () => void) {
  const keyboardOpen = useRef(false);
  const [noticeSlot, setNoticeSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    const touchViewport = window.matchMedia('(max-width: 1023px) and (any-pointer: coarse)');
    const refreshNoticeSlot = () => setNoticeSlot(document.getElementById(enquiryResourceNoticeId));
    const update = () => {
      const field = document.activeElement;
      const editingEnquiry = (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        Boolean(field.form?.querySelector(`#${enquiryResourceNoticeId}`));
      // Ignore browser chrome and pinch zoom. Focus can move before the keyboard finishes closing.
      const obscuredHeight = window.innerHeight - viewport.height * viewport.scale;
      const wasOpen = keyboardOpen.current;
      keyboardOpen.current = touchViewport.matches && (editingEnquiry || wasOpen) && obscuredHeight > 120;
      if (wasOpen && !keyboardOpen.current) onClose();
    };
    const onFocusIn = () => {
      refreshNoticeSlot();
      update();
    };

    onFocusIn();
    document.addEventListener('focusin', onFocusIn);
    viewport.addEventListener('resize', update);
    window.addEventListener('resize', update);
    touchViewport.addEventListener('change', update);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      viewport.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
      touchViewport.removeEventListener('change', update);
    };
  }, [onClose]);

  return { keyboardOpen, noticeSlot };
}
