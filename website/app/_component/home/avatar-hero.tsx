import Link from 'next/link';
import Image from 'next/image';
import { ArrowDownRight } from 'lucide-react';
import { HomepageAnalyticsNotice } from '@/components/providers/posthog-provider';
import HeroAvatarPreview from './hero-avatar-preview';
import HeroMesh from './hero-mesh';
import styles from './hero.module.css';

export default function AvatarHero() {
  return (
    <section className={styles.hero}>
      {/* The small source WebP paints first; the shader fades in after its first frame. */}
      <div className="absolute inset-0 z-0">
        <Image
          src="/images/hero_background.webp"
          alt=""
          fill
          priority
          unoptimized
          sizes="100vw"
          className="object-cover object-center"
        />
        <div className="wt-mobile-mesh-orbit pointer-events-none absolute -inset-[12%] md:hidden" aria-hidden="true" />
        <div className="wt-mobile-mesh-cross pointer-events-none absolute -inset-[12%] md:hidden" aria-hidden="true" />
        <HeroMesh />
      </div>

      <div className={styles.layout}>
        <div className={styles.copy}>
          <h1 className="text-4xl font-bold leading-[0.95] text-white sm:text-5xl md:text-6xl">
            <span className={styles.titleLine}>
              We build <em className="font-serif font-normal">brands</em>
            </span>{' '}
            <span className={styles.titleLine}>
              <em className="font-serif font-normal">that refuse to</em>{' '}
              <span className="relative inline-block">
                blend in
                <span className="absolute -bottom-2 left-0 right-0 h-1 bg-white/30" />
              </span>
            </span>
          </h1>

          <p className={`${styles.description} mt-4 text-sm leading-relaxed text-white/90 sm:text-base md:mt-6 md:text-lg`}>
            Software development, brand strategy, and creative execution — we&apos;re the technical partner that helps businesses solve problems and scale.
          </p>

          <div className={`${styles.action} mt-6 sm:mt-8`}>
            <Link
              href="/#contact"
              className="group inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-bold text-[#C72C5B] transition-colors hover:bg-gray-100 sm:px-7 sm:py-3.5 sm:text-base md:px-8"
            >
              Start Your Project
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#C72C5B] text-white transition-transform group-hover:rotate-45 motion-reduce:transform-none motion-reduce:transition-none sm:h-8 sm:w-8">
                <ArrowDownRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </span>
            </Link>
          </div>
        </div>
        <div className={styles.analyticsSlot}>
          <HomepageAnalyticsNotice />
        </div>
        <div className={styles.guideSlot}>
          <div className={styles.guideReveal}>
            <HeroAvatarPreview />
          </div>
        </div>
      </div>

      <div className="relative z-10 flex justify-center pb-6">
        <Link href="#subhero" className="flex flex-col items-center gap-1 text-white/70 transition-colors hover:text-white sm:gap-2">
          <span className="text-[10px] uppercase tracking-widest sm:text-xs">Scroll</span>
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/30 sm:h-10 sm:w-10">
            <ArrowDownRight className="h-3.5 w-3.5 rotate-45 sm:h-4 sm:w-4" />
          </span>
        </Link>
      </div>
    </section>
  );
}
