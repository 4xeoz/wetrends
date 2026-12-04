'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PhoneOff, Volume2 } from 'lucide-react';
import AvatarClipboard from './avatar-clipboard';
import AvatarStandbyMedia from './avatar-standby-media';
import { useHomepageAvatar, type HomepageAvatarState } from './use-homepage-avatar';
import { useHomepageAvatarPlacement } from './use-homepage-avatar-placement';
import styles from './hero.module.css';

const clipboardId = 'homepage-avatar-clipboard';

const voiceStatus: Record<HomepageAvatarState, string> = {
  preview: '',
  permission: 'Allow microphone access to continue.',
  connecting: 'Connecting the voice guide…',
  ready: 'Ready. Ask a question in English.',
  denied: 'Microphone access was declined. Allow access in your browser.',
  capacity: 'The voice guide is busy.',
  timeout: 'The voice guide took too long to connect.',
  unavailable: 'Voice conversations are currently unavailable.',
  'connection-failed': 'The voice guide could not connect.',
  cancelled: 'Voice guide startup cancelled.',
  ended: 'Voice conversation ended.',
  disconnected: 'The voice guide disconnected.',
  idle: 'The voice conversation ended after a period of silence.',
  'corpus-changed': 'The guide’s information changed.',
};

const retryableStates = new Set<HomepageAvatarState>([
  'denied', 'capacity', 'timeout', 'unavailable', 'connection-failed', 'disconnected', 'corpus-changed',
]);

export default function HeroAvatarPreview() {
  const { heroSlot, surface, clipboardViewport } = useHomepageAvatarPlacement();
  const composer = useRef<HTMLFormElement>(null);
  const guide = useHomepageAvatar(composer, surface);
  const [introSettled, setIntroSettled] = useState(false);
  const voiceAction = useRef<HTMLButtonElement>(null);
  const focusVoiceAction = useCallback(() => voiceAction.current?.focus({ preventScroll: true }), []);
  const clipboardAction = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (document.activeElement === button) focusVoiceAction();
    };
  }, [focusVoiceAction]);
  const starting = guide.state === 'permission' || guide.state === 'connecting';
  const ready = guide.state === 'ready';
  const active = starting || ready;
  const available = guide.availability === 'available';
  const standby = available && guide.state === 'preview';
  const status = guide.availability === 'checking' ? 'Checking voice availability…' :
    voiceStatus[available || guide.state === 'corpus-changed' ? guide.state : 'unavailable'];
  const startLabel = retryableStates.has(guide.state) ? 'Try again' : 'Talk To Your Guide';
  const actionLabel = starting ? 'Cancel voice guide' : ready ? 'Close voice guide' : startLabel;
  const statusClass = standby || ready ? 'sr-only' : styles.previewStatus;
  const hasClipboardControl = available && guide.cards.length > 0 && !guide.clipboardDeferred;

  useLayoutEffect(() => {
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const settleReducedMotionIntro = () => {
      if (motionPreference.matches) setIntroSettled(true);
    };
    settleReducedMotionIntro();
    motionPreference.addEventListener('change', settleReducedMotionIntro);
    return () => motionPreference.removeEventListener('change', settleReducedMotionIntro);
  }, []);

  useLayoutEffect(() => {
    const layout = heroSlot.current?.closest<HTMLElement>(`.${styles.layout}`);
    if (layout) layout.dataset.clipboardOpen = String(guide.clipboardOpen);
  }, [guide.clipboardOpen, heroSlot]);

  return (
    <div className={styles.guideSlot}>
      {guide.clipboardDeferred && guide.noticeTarget === 'enquiry' && guide.noticeSlot &&
        createPortal('New resources in Clipboard', guide.noticeSlot)}
      <div ref={heroSlot} className={styles.guideReveal}>
        <section
          ref={surface}
          id="homepage-avatar-guide"
          className={styles.preview}
          aria-label="WeTrends AI guide"
          data-avatar-intro-settled={introSettled ? '' : undefined}
          data-avatar-placement="hero"
          data-avatar-active={active}
          data-avatar-ready={ready}
          data-avatar-has-clipboard-control={hasClipboardControl ? '' : undefined}
          onFocus={() => setIntroSettled(true)}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setIntroSettled(true);
          }}
        >
          <div className={styles.guideMedia}>
            <AvatarStandbyMedia preview={guide.preview} animated={standby} />
            <div
              className={`${styles.videoSlot} ${guide.hasLiveFrame ? styles.videoReady : ''}`}
              ref={guide.videoSlot}
              aria-hidden="true"
            />
            <div className={styles.guideContent}>
              <p className={statusClass} role="status">
                <span>{status}</span>
              </p>
              {ready && (
                <>
                  <p className={styles.guideResourceNotice} aria-live="polite">
                    {guide.clipboardDeferred && guide.noticeTarget === 'composer' && 'New resources in Clipboard'}
                  </p>
                  <section className={styles.guideCaptions} aria-label="Live captions" data-avatar-captions>
                    <div className={styles.guideCaptionSpeaker}>{guide.caption?.speaker}</div>
                    <div className={styles.guideCaptionText}>
                      {guide.caption && <span>{guide.caption.text}</span>}
                    </div>
                  </section>
                  <form
                    ref={composer}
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
                  </form>
                  {guide.textSendStatus && (
                    <p className={styles.guideSendStatus} role="status">
                      {guide.textSendStatus === 'rejected'
                        ? 'Message could not be sent. Try again.'
                        : 'No reply from the guide yet. You can try again.'}
                    </p>
                  )}
                </>
              )}
              {available && (
                <button
                  className={styles.voiceAction}
                  ref={voiceAction}
                  type="button"
                  onClick={() => {
                    setIntroSettled(true);
                    if (active) guide.close();
                    else void guide.start();
                  }}
                  title={ready ? 'End call' : undefined}
                >
                  <span className={ready ? 'sr-only' : undefined}>{actionLabel}</span>
                  {ready && <PhoneOff aria-hidden="true" size={19} />}
                </button>
              )}
              {guide.canResumeAudio && (
                <button
                  className={styles.guideAudioAction}
                  type="button"
                  aria-label="Enable guide audio"
                  title="Enable guide audio"
                  onClick={guide.resumeAudio}
                >
                  <Volume2 aria-hidden="true" size={19} />
                </button>
              )}
            </div>
          </div>
          <AvatarClipboard
            id={clipboardId}
            viewportRef={clipboardViewport}
            cards={guide.cards}
            open={guide.clipboardOpen}
            onFocusedCardRemoved={focusVoiceAction}
            control={hasClipboardControl && (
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
          />
        </section>
      </div>
    </div>
  );
}
