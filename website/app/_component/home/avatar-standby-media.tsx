'use client';

import Image from 'next/image';
import { useState, useSyncExternalStore } from 'react';
import type { AvatarPreview } from '@/lib/homepage-avatar/contract';
import styles from './hero.module.css';

const reducedMotion = '(prefers-reduced-motion: reduce)';

function subscribeToMotionPreference(onChange: () => void) {
  const preference = window.matchMedia(reducedMotion);
  preference.addEventListener('change', onChange);
  return () => preference.removeEventListener('change', onChange);
}

function StandbyVideo({ src }: { src: string }) {
  const [playback, setPlayback] = useState<'loading' | 'playing' | 'failed'>('loading');

  if (playback === 'failed') return null;
  return (
    <div className={`${styles.videoSlot} ${playback === 'playing' ? styles.videoReady : ''}`}>
      <video
        src={src}
        autoPlay
        muted
        loop
        playsInline
        onPlaying={() => setPlayback('playing')}
        onError={() => setPlayback('failed')}
      />
    </div>
  );
}

export default function AvatarStandbyMedia({ preview, animated }: { preview?: AvatarPreview; animated: boolean }) {
  const prefersReducedMotion = useSyncExternalStore(
    subscribeToMotionPreference,
    () => window.matchMedia(reducedMotion).matches,
    () => true,
  );

  return (
    <div aria-hidden="true">
      {preview ? (
        <Image
          src={preview.imageUrl}
          alt=""
          width={1152}
          height={768}
          unoptimized
          loading="eager"
          className={styles.portrait}
        />
      ) : <div className={styles.portrait} />}
      {animated && !prefersReducedMotion && preview?.videoUrl && (
        <StandbyVideo key={preview.videoUrl} src={preview.videoUrl} />
      )}
    </div>
  );
}
