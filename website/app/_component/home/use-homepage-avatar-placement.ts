'use client';

import { useLayoutEffect, useRef } from 'react';

const cornerInset = 16;
const cornerWidth = 320;

export function useHomepageAvatarPlacement() {
  const heroSlot = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const slot = heroSlot.current;
    const panel = surface.current;
    if (!slot || !panel) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;

    const update = () => {
      frame = 0;
      const viewportWidth = document.documentElement.clientWidth;
      const viewportHeight = window.innerHeight;
      const hero = slot.getBoundingClientRect();
      // Start while the Hero panel is still visible. Scrolling up runs the same path in reverse.
      const distance = Math.min(window.scrollY, viewportHeight * 0.82 - hero.bottom);
      const progress = Math.min(1, Math.max(0, distance / (viewportHeight * 0.6)));
      const travel = reducedMotion.matches ? Number(progress >= 0.5) : progress;

      if (travel === 0) {
        panel.dataset.avatarPlacement = 'hero';
        slot.style.removeProperty('--avatar-hero-height');
        return;
      }

      if (panel.dataset.avatarPlacement !== 'corner') {
        slot.style.setProperty('--avatar-hero-height', `${panel.offsetHeight}px`);
        panel.dataset.avatarTravelled = '';
        panel.dataset.avatarPlacement = 'corner';
      }

      const width = Math.min(cornerWidth, viewportWidth - cornerInset * 2);
      panel.style.setProperty('--avatar-scroll-progress', String(travel));
      panel.style.setProperty('--avatar-width', `${hero.width + (width - hero.width) * travel}px`);
      panel.style.setProperty('--avatar-left', `${hero.left + (viewportWidth - cornerInset - width - hero.left) * travel}px`);
      panel.style.setProperty('--avatar-bottom', `${(viewportHeight - hero.bottom) * (1 - travel) + cornerInset * travel}px`);
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    const resize = new ResizeObserver(schedule);
    resize.observe(slot);
    resize.observe(document.body);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    reducedMotion.addEventListener('change', schedule);
    update();

    return () => {
      window.cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      reducedMotion.removeEventListener('change', schedule);
    };
  }, []);

  return { heroSlot, surface };
}
