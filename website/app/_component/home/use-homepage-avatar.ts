'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AvatarCapacityError, createAvatarProvider, type AvatarProvider } from '@/lib/homepage-avatar/client-provider';
import {
  AVATAR_RESOURCES_PATH, AVATAR_SESSION_PATH, EVENT_ID_PATTERN, NO_RESOURCE_FACTS, UUID_PATTERN, avatarConnectionTimeoutMs,
  type AvatarSession,
} from '@/lib/homepage-avatar/contract';

export type HomepageAvatarState = 'preview' | 'permission' | 'connecting' | 'ready' | 'denied' |
  'capacity' | 'timeout' | 'unavailable' | 'cancelled' | 'ended';

type Attempt = {
  video: HTMLVideoElement;
  abort: AbortController;
  microphone?: MediaStream;
  provider?: AvatarProvider;
  attemptId?: string;
  sessionId?: string;
  lastCloseNotice?: string;
  ready: boolean;
  connectionTimer?: number;
  turnId?: string;
  seenTurns: Set<string>;
  toolCalls: Set<string>;
  toolRequest?: AbortController;
};

function stopMicrophone(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

function notifyAttemptClosed(attempt: Attempt) {
  if (!attempt.attemptId) return;
  const hint = attempt.sessionId ?? '';
  if (attempt.lastCloseNotice === hint) return;
  attempt.lastCloseNotice = hint;
  void fetch(AVATAR_SESSION_PATH, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ attemptId: attempt.attemptId, sessionId: attempt.sessionId }),
    keepalive: true,
  }).catch(() => {
    // Navigation can outlast the browser's best-effort close request.
  });
}

function stopProvider(attempt: Attempt) {
  const id = attempt.provider?.getSessionId();
  if (id && UUID_PATTERN.test(id) && (!attempt.sessionId || id === attempt.sessionId)) {
    attempt.sessionId = id;
  }
  void attempt.provider?.stop().catch(() => {
    // Local media has already been detached. Reconciliation uses the attempt label.
  });
  notifyAttemptClosed(attempt);
}

function releaseAttempt(attempt: Attempt) {
  window.clearTimeout(attempt.connectionTimer);
  attempt.abort.abort();
  attempt.toolRequest?.abort();
  if (attempt.microphone) stopMicrophone(attempt.microphone);
  attempt.video.pause();
  attempt.video.srcObject = null;
  attempt.video.remove();
  stopProvider(attempt);
}

export function useHomepageAvatar() {
  const [connectionTimeoutMs, setConnectionTimeoutMs] = useState<number | null>(null);
  const available = connectionTimeoutMs !== null;
  const [state, setState] = useState<HomepageAvatarState>('preview');
  const [canResumeAudio, setCanResumeAudio] = useState(false);
  const videoSlot = useRef<HTMLDivElement>(null);
  const active = useRef<Attempt | null>(null);

  const finish = useCallback((result?: HomepageAvatarState) => {
    const attempt = active.current;
    if (!attempt) return;
    active.current = null;
    releaseAttempt(attempt);
    if (result) {
      setCanResumeAudio(false);
      setState(result);
    }
  }, []);

  useEffect(() => {
    const availability = new AbortController();
    void fetch(AVATAR_SESSION_PATH, { cache: 'no-store', signal: availability.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => {
        if (!availability.signal.aborted && result?.available === true) {
          setConnectionTimeoutMs(avatarConnectionTimeoutMs(result.connectionTimeoutMs));
        }
      })
      .catch(() => {
        // The static preview and fallback links remain available.
      });

    const onPageHide = () => finish('ended');
    window.addEventListener('pagehide', onPageHide);
    return () => {
      availability.abort();
      window.removeEventListener('pagehide', onPageHide);
      finish();
    };
  }, [finish]);

  async function start() {
    if (active.current || connectionTimeoutMs === null || !videoSlot.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unavailable');
      return;
    }

    const video = document.createElement('video');
    video.id = `homepage-avatar-${crypto.randomUUID()}`;
    video.autoplay = true;
    video.playsInline = true;
    video.setAttribute('aria-hidden', 'true');
    videoSlot.current.append(video);
    const attempt: Attempt = {
      video,
      abort: new AbortController(),
      ready: false,
      seenTurns: new Set(),
      toolCalls: new Set(),
    };
    active.current = attempt;
    const isCurrent = () => active.current === attempt;
    setState('permission');

    try {
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (!isCurrent()) {
        stopMicrophone(microphone);
        return;
      }
      attempt.microphone = microphone;
      const deadline = performance.now() + connectionTimeoutMs;
      const canConnect = () => {
        if (!isCurrent()) return false;
        if (performance.now() < deadline) return true;
        finish('timeout');
        return false;
      };
      attempt.connectionTimer = window.setTimeout(() => {
        if (isCurrent()) finish('timeout');
      }, connectionTimeoutMs);
      setState('connecting');

      const response = await fetch(AVATAR_SESSION_PATH, { method: 'POST', signal: attempt.abort.signal });
      if (!response.ok) {
        if (canConnect()) finish(response.status === 429 ? 'capacity' : 'unavailable');
        return;
      }

      const session = await response.json() as AvatarSession;
      if (!UUID_PATTERN.test(session.attemptId) || typeof session.sessionToken !== 'string' ||
        (session.mode !== 'live' && session.mode !== 'substitute')) {
        if (isCurrent()) finish('unavailable');
        return;
      }
      attempt.attemptId = session.attemptId;
      if (!canConnect()) {
        notifyAttemptClosed(attempt);
        return;
      }

      const provider = await createAvatarProvider(session, {
        onSessionId(id) {
          if (!UUID_PATTERN.test(id)) return;
          if (attempt.sessionId && attempt.sessionId !== id) {
            if (isCurrent()) finish('unavailable');
            return;
          }
          attempt.sessionId = id;
          if (!isCurrent()) notifyAttemptClosed(attempt);
        },
        onReady(id) {
          if (attempt.ready || !canConnect() || !UUID_PATTERN.test(id) || attempt.sessionId !== id ||
            attempt.provider?.getSessionId() !== id) return;
          attempt.ready = true;
          window.clearTimeout(attempt.connectionTimer);
          setCanResumeAudio(false);
          setState('ready');
        },
        onClosed() {
          if (isCurrent()) finish('unavailable');
        },
        onAudioBlocked() {
          if (isCurrent() && !attempt.ready) setCanResumeAudio(true);
        },
        onUserTurn(id) {
          if (!isCurrent() || !attempt.ready) return;
          if (id === 'unknown' || !EVENT_ID_PATTERN.test(id)) {
            attempt.turnId = undefined;
          } else {
            if (attempt.seenTurns.has(id)) return;
            attempt.seenTurns.add(id);
            attempt.turnId = id;
          }
          attempt.toolRequest?.abort();
        },
        async findPublicResources(call) {
          if (!isCurrent() || !attempt.ready || !attempt.turnId || call.correlationId !== attempt.turnId ||
            call.sessionId !== attempt.sessionId || attempt.toolCalls.has(call.toolCallId)) {
            return NO_RESOURCE_FACTS;
          }
          attempt.toolCalls.add(call.toolCallId);
          attempt.toolRequest?.abort();
          const controller = new AbortController();
          attempt.toolRequest = controller;

          try {
            const resources = await fetch(AVATAR_RESOURCES_PATH, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...call, attemptId: attempt.attemptId }),
              signal: controller.signal,
            });
            const result = resources.ok ? await resources.json() : null;
            if (isCurrent() && !controller.signal.aborted && attempt.turnId === call.correlationId &&
              typeof result?.facts === 'string') {
              return result.facts;
            }
          } catch {
            // The voice guide can acknowledge missing facts without retaining the query.
          }
          return NO_RESOURCE_FACTS;
        },
      });
      attempt.provider = provider;
      if (!canConnect()) {
        stopProvider(attempt);
        return;
      }

      try {
        await provider.start(video, microphone);
      } finally {
        if (!isCurrent()) stopProvider(attempt);
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof AvatarCapacityError) finish('capacity');
      else if (!attempt.microphone && error instanceof DOMException && error.name === 'NotAllowedError') finish('denied');
      else finish('unavailable');
    }
  }

  return {
    available,
    state,
    canResumeAudio,
    videoSlot,
    start,
    close: () => finish(active.current?.ready ? 'ended' : 'cancelled'),
    resumeAudio: () => { void active.current?.provider?.resumePlayback?.(); },
  };
}
