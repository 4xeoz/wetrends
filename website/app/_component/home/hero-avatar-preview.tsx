'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import AvatarClipboard from './avatar-clipboard';
import { useHomepageAvatar, type HomepageAvatarState } from './use-homepage-avatar';
import { useHomepageAvatarPlacement } from './use-homepage-avatar-placement';
import styles from './hero.module.css';

const clipboardId = 'homepage-avatar-clipboard';

const voiceStatus: Record<HomepageAvatarState, string> = {
  preview: 'Start a voice conversation in English.',
  permission: 'Allow microphone access to continue.',
  connecting: 'Connecting the voice guide…',
  ready: 'Ready. Ask a question in English.',
  denied: 'Microphone access was declined. You can still browse the site or contact us.',
  capacity: 'The voice guide is busy. You can still browse the site or contact us.',
  timeout: 'The voice guide took too long to connect. Try again or use the links below.',
  unavailable: 'Voice conversations are currently unavailable.',
  cancelled: 'Voice guide startup cancelled.',
  ended: 'Voice conversation ended.',
  disconnected: 'The voice guide disconnected. Start again or use the links below.',
  idle: 'The voice conversation ended after a period of silence. Start again or use the links below.',
  'corpus-changed': 'The guide’s information changed. Start again or contact us.',
};

export default function HeroAvatarPreview() {
  const guide = useHomepageAvatar();
  const { heroSlot, surface } = useHomepageAvatarPlacement(clipboardId);
  const voiceAction = useRef<HTMLButtonElement>(null);
  const clipboardAction = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (document.activeElement === button) voiceAction.current?.focus({ preventScroll: true });
    };
  }, []);
  const starting = guide.state === 'permission' || guide.state === 'connecting';
  const active = starting || guide.state === 'ready';
  const available = guide.availability === 'available';
  const status = guide.availability === 'checking' ? 'Checking voice availability…' :
    voiceStatus[available || guide.state === 'corpus-changed' ? guide.state : 'unavailable'];
  const actionLabel = starting ? 'Cancel voice guide' : active ? 'Close voice guide' : 'Start voice guide';

  return (
    <div className={styles.guideSlot}>
      {guide.clipboardDeferred && guide.noticeSlot && createPortal('New resources in Clipboard', guide.noticeSlot)}
      <div ref={heroSlot} className={styles.guideReveal}>
        <section
          ref={surface}
          className={styles.preview}
          aria-labelledby="homepage-ai-guide-title"
          data-avatar-placement="hero"
          data-avatar-active={active}
        >
          <h2 id="homepage-ai-guide-title" className={styles.previewTitle}>
            <Sparkles aria-hidden="true" size={17} />
            WeTrends AI guide
          </h2>
          <div className={styles.guideMedia}>
            <Image
              src="/images/homepage-avatar-guide.webp"
              alt=""
              width={1040}
              height={694}
              priority
              className={styles.portrait}
              sizes="(min-width: 1472px) 640px, (min-width: 1024px) 45vw, (min-width: 640px) 608px, 90vw"
            />
            <div
              className={`${styles.videoSlot} ${guide.state === 'ready' ? styles.videoReady : ''}`}
              ref={guide.videoSlot}
              aria-hidden="true"
            />
          </div>
          <p
            className={styles.previewStatus}
            role="status"
            data-reserve={guide.state === 'preview' ? voiceStatus.unavailable : undefined}
          >
            <span>{status}</span>
          </p>
          {guide.state === 'ready' && (
            <section className={styles.guideCaptions} aria-label="Live captions" data-avatar-captions>
              <div className={styles.guideCaptionSpeaker}>{guide.caption?.speaker}</div>
              <div className={styles.guideCaptionText}>
                {guide.caption && <span>{guide.caption.text}</span>}
              </div>
            </section>
          )}
          {guide.state === 'ready' && (
            <form
              className={styles.guideComposer}
              onSubmit={(event) => {
                event.preventDefault();
                guide.sendQuestion();
              }}
            >
              <input
                type="text"
                aria-label="Type a question"
                placeholder="Type a question"
                autoComplete="off"
                enterKeyHint="send"
                value={guide.draft}
                onChange={(event) => guide.editDraft(event.target.value)}
              />
              <button type="submit" aria-disabled={!guide.draft.trim()}>Send</button>
              {guide.textSendFailed && <p role="status">Message could not be sent. Try again.</p>}
            </form>
          )}
          <div className={!available ? styles.guideActionsHidden : undefined}>
            {!active && (
              <p className={styles.guideDisclosure}>
                Anam processes your microphone audio so the AI guide can respond. Recording and transcripts are disabled.{' '}
                <Link href="/privacy/">Privacy notice</Link>
              </p>
            )}
            <div className={styles.guideControls}>
              <button ref={voiceAction} type="button" onClick={active ? guide.close : guide.start}>
                {actionLabel}
              </button>
              {guide.canResumeAudio && <button type="button" onClick={guide.resumeAudio}>Enable guide audio</button>}
              {guide.cards.length > 0 && !guide.clipboardDeferred && (
                <button
                  ref={clipboardAction}
                  type="button"
                  aria-expanded={guide.clipboardOpen}
                  aria-controls={clipboardId}
                  onClick={guide.toggleClipboard}
                >
                  {guide.clipboardOpen ? 'Hide Clipboard' : 'Show Clipboard'}
                </button>
              )}
            </div>
          </div>
          <AvatarClipboard id={clipboardId} cards={guide.clipboardOpen ? guide.cards : []} />
          <ul className={styles.guideLinks}>
            <li><Link href="/services/">Services</Link></li>
            <li><Link href="/case-studies/">Case studies</Link></li>
            <li><Link href="/#contact">Contact us</Link></li>
          </ul>
        </section>
      </div>
    </div>
  );
}
