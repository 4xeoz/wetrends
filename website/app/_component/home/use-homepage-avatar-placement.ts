'use client';

import { useLayoutEffect, useRef } from 'react';

const cornerInset = 16;
const cornerWidth = 320;

function interpolate(from: number, to: number, progress: number) {
  return from + (to - from) * progress;
}

export function useHomepageAvatarPlacement() {
  const heroSlot = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const slot = heroSlot.current;
    const panel = surface.current;
    if (!slot || !panel) return;

    const contactSlot = document.getElementById('homepage-avatar-contact-slot');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let contactWidth = 0;
    let contactSizeChanged = true;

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
        contactSlot.style.setProperty('--avatar-contact-height', `${panel.getBoundingClientRect().height}px`);
        delete panel.dataset.avatarMeasuringContact;
      }

      const hero = slot.getBoundingClientRect();
      const contact = contactSlot?.getBoundingClientRect();
      // Start while the Hero panel is still visible. Scrolling up runs the same path in reverse.
      const distance = Math.min(window.scrollY, viewportHeight * 0.82 - hero.bottom);
      const progress = Math.min(1, Math.max(0, distance / (viewportHeight * 0.6)));
      const travel = reducedMotion.matches ? Number(progress >= 0.5) : progress;
      const dockProgress = contact ? Math.min(1, Math.max(0, (viewportHeight * 0.9 - contact.top) / (viewportHeight * 0.3))) : 0;
      const dockTravel = reducedMotion.matches ? Number(dockProgress >= 0.5) : dockProgress;

      if (travel === 0 && dockTravel === 0) {
        panel.dataset.avatarPlacement = 'hero';
        slot.style.removeProperty('--avatar-hero-height');
        return;
      }

      if (panel.dataset.avatarPlacement === 'hero') {
        slot.style.setProperty('--avatar-hero-height', `${panel.offsetHeight}px`);
        panel.dataset.avatarTravelled = '';
      }

      const width = Math.min(cornerWidth, viewportWidth - cornerInset * 2);
      const left = viewportWidth - cornerInset - width;
      if (contact && dockTravel === 1) {
        panel.dataset.avatarPlacement = 'contact';
        panel.style.setProperty('--avatar-contact-top', `${contact.top - hero.top}px`);
        panel.style.setProperty('--avatar-contact-left', `${contact.left - hero.left}px`);
        return;
      }

      panel.dataset.avatarPlacement = 'corner';
      if (contact && dockTravel > 0) {
        panel.style.setProperty('--avatar-scroll-progress', '1');
        panel.style.setProperty('--avatar-width', `${interpolate(width, contact.width, dockTravel)}px`);
        panel.style.setProperty('--avatar-left', `${interpolate(left, contact.left, dockTravel)}px`);
        panel.style.setProperty('--avatar-bottom', `${interpolate(cornerInset, viewportHeight - contact.bottom, dockTravel)}px`);
        return;
      }

      panel.style.setProperty('--avatar-scroll-progress', String(travel));
      panel.style.setProperty('--avatar-width', `${interpolate(hero.width, width, travel)}px`);
      panel.style.setProperty('--avatar-left', `${interpolate(hero.left, left, travel)}px`);
      panel.style.setProperty('--avatar-bottom', `${interpolate(viewportHeight - hero.bottom, cornerInset, travel)}px`);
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
    const content = new MutationObserver(scheduleContactMeasurement);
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
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', scheduleContactMeasurement);
      document.fonts.removeEventListener('loadingdone', scheduleContactMeasurement);
      reducedMotion.removeEventListener('change', schedule);
    };
  }, []);

  return { heroSlot, surface };
}
