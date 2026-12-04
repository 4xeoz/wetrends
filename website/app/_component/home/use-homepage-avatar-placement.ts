'use client';

import { useLayoutEffect, useRef } from 'react';
import styles from './hero.module.css';

const cornerInset = 16;
const cornerWidth = 320;

function interpolate(from: number, to: number, progress: number) {
  return from + (to - from) * progress;
}

export function useHomepageAvatarPlacement() {
  const heroSlot = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLElement>(null);
  const clipboardViewport = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const slot = heroSlot.current;
    const panel = surface.current;
    if (!slot || !panel) return;

    const heroSection = slot.closest('section');
    const analyticsSlot = heroSection?.querySelector(`.${styles.analyticsSlot}`);
    const contactSlot = document.getElementById('homepage-avatar-contact-slot');
    const clipboard = clipboardViewport.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let contactWidth = 0;
    let contactShellHeight = 0;
    let contactSizeChanged = true;

    const restoreGuideOwnership = () => {
      if (!contactSlot?.hasAttribute('aria-owns')) return;
      contactSlot.removeAttribute('aria-owns');
      contactSlot.setAttribute('aria-hidden', 'true');
    };

    const measureContact = () => {
      const fullHeight = panel.getBoundingClientRect().height;
      contactShellHeight = fullHeight - (clipboard?.getBoundingClientRect().height ?? 0);
      contactSlot?.style.setProperty('--avatar-contact-height', `${fullHeight}px`);
    };

    const update = () => {
      frame = 0;
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;
      const availableContactWidth = contactSlot?.getBoundingClientRect().width ?? 0;
      if (contactSlot && (availableContactWidth !== contactWidth || contactSizeChanged)) {
        contactSizeChanged = false;
        contactWidth = availableContactWidth;
        // Measure the same panel at its docked width before painting the scroll position.
        panel.style.setProperty('--avatar-contact-width', `${contactWidth}px`);
        panel.dataset.avatarMeasuringContact = '';
        measureContact();
        delete panel.dataset.avatarMeasuringContact;
      }

      const hero = slot.getBoundingClientRect();
      const contact = contactSlot?.getBoundingClientRect();
      // Start while the Hero panel is still visible. Scrolling up runs the same path in reverse.
      const distance = Math.min(window.scrollY, viewportHeight * 0.82 - hero.bottom);
      const progress = Math.min(1, Math.max(0, distance / (viewportHeight * 0.6)));
      const travel = reducedMotion.matches ? Number(progress >= 0.5) : progress;
      const dockStart = viewportHeight * 0.9;
      const dockEnd = Math.min(viewportHeight * 0.6, viewportHeight - cornerInset - contactShellHeight);
      const dockProgress = contact ? Math.min(1, Math.max(0, (dockStart - contact.top) / (dockStart - dockEnd))) : 0;
      const dockTravel = reducedMotion.matches ? Number(dockProgress >= 0.5) : dockProgress;

      if (dockTravel < 1) restoreGuideOwnership();
      if (travel === 0 && dockTravel === 0) {
        panel.dataset.avatarPlacement = 'hero';
        slot.style.removeProperty('--avatar-hero-height');
        // Match the Clipboard's space below the guide without changing the centered Hero row.
        const clipboardHeight = clipboard?.offsetHeight ?? 0;
        heroSection?.style.setProperty('--avatar-hero-clipboard-height', `${clipboardHeight}px`);
        return;
      }

      if (panel.dataset.avatarPlacement === 'hero') {
        slot.style.setProperty('--avatar-hero-height', `${panel.offsetHeight}px`);
        panel.dataset.avatarTravelled = '';
      }

      const width = Math.min(cornerWidth, viewportWidth - cornerInset * 2);
      const left = viewportWidth - cornerInset - width;
      if (contactSlot && contact && dockTravel === 1) {
        const enteringContact = panel.dataset.avatarPlacement !== 'contact';
        panel.dataset.avatarPlacement = 'contact';
        panel.style.setProperty('--avatar-contact-top', `${contact.top - hero.top}px`);
        panel.style.setProperty('--avatar-contact-left', `${contact.left - hero.left}px`);
        if (!contactSlot.hasAttribute('aria-owns')) {
          // Keep the player mounted while exposing it between the contact details and form steps.
          contactSlot.removeAttribute('aria-hidden');
          contactSlot.setAttribute('aria-owns', panel.id);
        }
        if (enteringContact) measureContact();
        return;
      }

      panel.dataset.avatarPlacement = 'corner';
      const dockTarget = dockTravel > 0 ? contact : undefined;
      const floatingWidth = dockTarget ? interpolate(width, dockTarget.width, dockTravel) : interpolate(hero.width, width, travel);
      const floatingLeft = dockTarget ? interpolate(left, dockTarget.left, dockTravel) : interpolate(hero.left, left, travel);
      panel.style.setProperty('--avatar-scroll-progress', String(dockTarget ? 1 : travel));
      panel.style.setProperty('--avatar-dock-progress', String(dockTravel));
      if (dockTarget) {
        panel.style.setProperty('--avatar-dock-media-width',
          `calc(${width * (1 - dockTravel)}px + ${dockTravel} * var(--guide-docked-width))`);
      } else {
        panel.style.removeProperty('--avatar-dock-media-width');
      }
      panel.style.setProperty('--avatar-width', `${floatingWidth}px`);
      panel.style.setProperty('--avatar-left', `${floatingLeft}px`);
      let bottom = interpolate(viewportHeight - hero.bottom, cornerInset, travel);
      if (dockTarget) {
        // Align the floating shell's top with the dock. Inline Clipboard contributes to form space only.
        const dockBottom = viewportHeight - dockTarget.top - panel.getBoundingClientRect().height;
        bottom = interpolate(cornerInset, Math.max(cornerInset, dockBottom), dockTravel);
      }
      panel.style.setProperty('--avatar-bottom', `${bottom}px`);
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    const scheduleContactMeasurement = () => {
      contactSizeChanged = true;
      schedule();
    };

    const resize = new ResizeObserver(schedule);
    resize.observe(slot);
    resize.observe(document.body);
    // Removing the inline notice can shift the centered Hero slot without resizing it or the document.
    if (analyticsSlot) resize.observe(analyticsSlot, { box: 'border-box' });
    if (clipboard) resize.observe(clipboard);
    const content = new MutationObserver((changes) => {
      const affectsSize = changes.some(({ target }) => {
        const element = target instanceof Element ? target : target.parentElement;
        return !element?.closest('[data-avatar-captions]');
      });
      // Caption updates stay inside the video and cannot change its height.
      if (affectsSize) scheduleContactMeasurement();
    });
    content.observe(panel, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['class', 'data-avatar-active', 'hidden'],
    });
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', scheduleContactMeasurement);
    document.fonts.addEventListener('loadingdone', scheduleContactMeasurement);
    reducedMotion.addEventListener('change', schedule);
    update();

    return () => {
      window.cancelAnimationFrame(frame);
      resize.disconnect();
      content.disconnect();
      restoreGuideOwnership();
      heroSection?.style.removeProperty('--avatar-hero-clipboard-height');
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', scheduleContactMeasurement);
      document.fonts.removeEventListener('loadingdone', scheduleContactMeasurement);
      reducedMotion.removeEventListener('change', schedule);
    };
  }, []);

  return { heroSlot, surface, clipboardViewport };
}
