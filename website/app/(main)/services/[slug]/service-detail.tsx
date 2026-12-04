'use client';

import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Video,
  Palette,
  Globe,
  Users,
  Zap,
  PenTool,
  ArrowUpRight,
  ArrowLeft,
  Sparkles,
  ArrowDownRight,
  Play,
  Pause,
} from 'lucide-react';
import AnimatedContent from '@/components/ui/animated-content';
import Link from 'next/link';
import { serviceDetails } from '@/lib/service-details-data';
import type { ServiceSlug } from '@/lib/services-data';

const serviceMedia = {
  'video-production': { icon: Video, video: '/videos/video-preview-wetrends.mp4' },
  'brand-identity': { icon: Palette, video: '/videos/design-preview-wetrends.mp4' },
  'web-design': { icon: Globe, video: '/videos/website-preview-wetrends.mp4' },
  'social-media': { icon: Users, video: '/videos/social-preview-wetrends.mp4' },
  'animation': { icon: Zap, video: '/videos/animations-preview-wetrends.mp4' },
  'content-strategy': { icon: PenTool, video: '/videos/design-preview-wetrends.mp4' },
} satisfies Record<ServiceSlug, { icon: typeof Video; video: string }>;

export default function ServiceDetail({ slug }: { slug: ServiceSlug }) {
  const service = serviceDetails[slug];
  const { icon: Icon, video } = serviceMedia[slug];
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPaused, setIsPaused] = useState(false);

  const toggleVideo = () => {
    if (!videoRef.current) return;
    if (isPaused) {
      videoRef.current.play();
    } else {
      videoRef.current.pause();
    }
    setIsPaused(!isPaused);
  };

  return (
    <main className="min-h-[100svh] bg-white pt-[72px]">
      {/* Full-Bleed Video Hero */}
      <section className="relative flex min-h-[85svh] flex-col justify-end pb-12 pt-32 md:min-h-[90svh] md:pb-16 md:pt-40">
        {/* Background Video.
            z-0, not -z-10: <main> paints a solid bg-white, and this section is
            `relative` with z-index auto so it creates no stacking context. At a
            negative z-index this layer would paint before <main>'s background
            and be covered by it. Content is z-10, back-nav z-50, pause z-40. */}
        <div className="absolute inset-0 z-0 overflow-hidden">
          <video
            ref={videoRef}
            src={video}
            autoPlay
            muted
            loop
            playsInline
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-[#050505]/80 to-[#050505]/50" />
        </div>

        {/* Back nav */}
        <div className="absolute left-0 right-0 top-0 z-50 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <Link
              href="/services/"
              className="group inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-4 py-2 text-sm text-white/80 backdrop-blur-md transition-colors hover:border-white/40 hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
              Back to Services
            </Link>
          </div>
        </div>

        {/* Pause/Play button */}
        <button
          onClick={toggleVideo}
          className="absolute right-6 top-24 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white backdrop-blur-md transition-colors hover:border-white/40 hover:bg-white/20 md:right-10 md:top-28"
          aria-label={isPaused ? 'Play video' : 'Pause video'}
        >
          {isPaused ? <Play className="h-5 w-5 fill-current" /> : <Pause className="h-5 w-5 fill-current" />}
        </button>

        {/* Content */}
        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <AnimatedContent direction="vertical" distance={60} duration={1} delay={0.1}>
            <div className="mb-6 inline-flex items-center gap-3 rounded-full border border-white/10 bg-white/5 px-4 py-2 backdrop-blur-sm">
              <Icon className="h-4 w-4 text-[#C72C5B]" />
              <span className="text-sm font-medium uppercase tracking-widest text-[#C72C5B]">
                {service.title}
              </span>
            </div>
          </AnimatedContent>

          <AnimatedContent direction="vertical" distance={80} duration={1.2} delay={0.2}>
            <h1 className="max-w-4xl text-[clamp(2.5rem,7vw,6rem)] font-bold leading-[0.9] tracking-tight text-white">
              {service.headline.split(' ').slice(0, -2).join(' ')}
              <br />
              <span className="font-serif italic text-[#C72C5B]">
                {service.headline.split(' ').slice(-2).join(' ')}
              </span>
            </h1>
          </AnimatedContent>

          <AnimatedContent direction="vertical" distance={40} duration={1} delay={0.4}>
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-white/60 md:mt-8 md:text-lg">
              {service.description}
            </p>
          </AnimatedContent>

          <AnimatedContent direction="vertical" distance={40} duration={1} delay={0.5}>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <motion.a
                href="/#contact"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className="group inline-flex items-center gap-2 rounded-full bg-[#C72C5B] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#a82448]"
              >
                Get a Quote
                <ArrowUpRight className="h-4 w-4 transition-transform group-hover:rotate-45" />
              </motion.a>
              
            </div>
          </AnimatedContent>
        </div>
      </section>

      {/* Features Grid */}
      <section className="bg-white py-24 md:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-16 md:mb-20">
            <AnimatedContent direction="vertical" distance={60} duration={1}>
              <span className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-[#C72C5B]">
                <span className="h-px w-8 bg-[#C72C5B]" />
                Capabilities
              </span>
              <h2 className="text-4xl font-bold text-[#0F0F0F] md:text-5xl lg:text-6xl">
                What We <span className="font-serif italic text-[#C72C5B]">Offer</span>
              </h2>
            </AnimatedContent>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {service.features.map((feature, index) => (
              <AnimatedContent
                key={feature}
                direction="vertical"
                distance={40}
                duration={0.8}
                delay={0.05 * index}
              >
                <motion.div
                  whileHover={{ y: -4 }}
                  className="flex h-full items-center gap-4 rounded-2xl border border-gray-200 bg-white p-5 transition-shadow hover:shadow-lg"
                >
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#C72C5B]/10">
                    <Sparkles className="h-5 w-5 text-[#C72C5B]" />
                  </div>
                  <span className="font-medium text-[#0F0F0F]">{feature}</span>
                </motion.div>
              </AnimatedContent>
            ))}
          </div>
        </div>
      </section>

      {/* Process — Dark Strip */}
      <section className="bg-[#050505] py-24 md:py-32">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-16 text-center md:mb-20">
            <AnimatedContent direction="vertical" distance={60} duration={1}>
              <span className="mb-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-[#C72C5B]">
                <span className="h-px w-8 bg-[#C72C5B]" />
                Our Process
                <span className="h-px w-8 bg-[#C72C5B]" />
              </span>
              <h2 className="text-4xl font-bold text-white md:text-5xl lg:text-6xl">
                How We <span className="font-serif italic text-[#C72C5B]">Work</span>
              </h2>
            </AnimatedContent>
          </div>

          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {service.process.map((step, index) => (
              <AnimatedContent
                key={step.step}
                direction="vertical"
                distance={60}
                duration={0.8}
                delay={0.1 * index}
              >
                <div className="relative h-full rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm md:p-8">
                  <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-[#C72C5B] text-sm font-bold text-white">
                    {step.step}
                  </div>
                  <h3 className="mb-2 text-xl font-bold text-white">{step.title}</h3>
                  <p className="text-sm text-white/60">{step.description}</p>
                  {index < 3 && (
                    <div className="absolute -right-3 top-1/2 hidden h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 lg:flex">
                      <ArrowUpRight className="h-3 w-3 text-white/60" />
                    </div>
                  )}
                </div>
              </AnimatedContent>
            ))}
          </div>
        </div>
      </section>
      
      {/* CTA */}
      <section className="bg-[#C72C5B] py-24 md:py-32">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <AnimatedContent direction="vertical" distance={60} duration={1}>
            <h2 className="mb-6 text-4xl font-bold text-white md:text-5xl lg:text-6xl">
              Ready to Get Started?
            </h2>
            <p className="mb-8 text-lg text-white/80">
              Let&apos;s discuss your {service.title.toLowerCase()} project. Initial consultations are available for London, Surrey and UK teams.
            </p>
            <motion.a
              href="/#contact"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className="group inline-flex items-center gap-3 rounded-full bg-white px-8 py-4 text-lg font-bold text-[#C72C5B] shadow-lg transition-all hover:bg-gray-100"
            >
              Start Your Project
              <ArrowDownRight className="h-5 w-5 transition-transform group-hover:rotate-45" />
            </motion.a>
          </AnimatedContent>
        </div>
      </section>
    </main>
  );
}
