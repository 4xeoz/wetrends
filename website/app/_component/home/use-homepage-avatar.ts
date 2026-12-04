'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useHomepageKeyboard } from './use-homepage-enquiry-keyboard';
import { createAvatarIdleMonitor } from '@/lib/homepage-avatar/client-idle';
import { AvatarCapacityError, createAvatarProvider, type AvatarProvider } from '@/lib/homepage-avatar/client-provider';
import {
  AVATAR_RESOURCES_PATH, AVATAR_SESSION_PATH, EVENT_ID_PATTERN, MAX_RESOURCE_CANDIDATES, MAX_RESOURCE_QUERY_LENGTH,
  NO_RESOURCE_FACTS, STALE_RESOURCE_RESULT, UUID_PATTERN, avatarConnectionTimeoutMs,
  type AvatarPreview, type AvatarSession, type ClipboardResourceCard, type ResourceResolution,
} from '@/lib/homepage-avatar/contract';
import { asksForPortfolioEvidence, isNopecaQuery, isUniversityAdmissionsQuery } from '@/lib/homepage-avatar/question-scope';

export type HomepageAvatarState = 'preview' | 'permission' | 'connecting' | 'ready' | 'denied' |
  'capacity' | 'timeout' | 'unavailable' | 'connection-failed' | 'cancelled' | 'ended' | 'disconnected' |
  'idle' | 'corpus-changed';

const CORPUS_CHECK_INTERVAL_MS = 1_000;
const CORPUS_CHECK_TIMEOUT_MS = 3_000;
const CLOSE_NOTICE_TIMEOUT_MS = 12_000;
const CLOSE_RETRY_DELAYS_MS = [250, 750] as const;
const MAX_TYPED_SEND_WINDOW_MS = 10;
const TYPED_REPLY_TIMEOUT_MS = 12_000;
const TYPED_CORRELATION_PREFIX = 'external::';

type CloseNotice = {
  sessionId?: string;
  status: 'pending' | 'acknowledged' | 'exhausted';
};

type Availability = {
  available: boolean;
  connectionTimeoutMs?: number;
  attemptStatus?: 'current' | 'changed' | 'unavailable';
  preview?: AvatarPreview;
};

// A numeric result gives the connection timeout for an available voice guide.
type VoiceAvailability = 'checking' | 'unavailable' | number;

function toVoiceAvailability(result: Availability): VoiceAvailability {
  return result?.available === true
    ? avatarConnectionTimeoutMs(result.connectionTimeoutMs)
    : 'unavailable';
}

type ClipboardResult = { turnId: string; cards: ClipboardResourceCard[]; deferred: boolean };

type ClipboardState = {
  result: ClipboardResult | null;
  dismissal: { turnId: string; sourceIds: Set<string> } | null;
};

type Caption = {
  speaker: 'You' | 'Guide';
  text: string;
  messageId?: string;
  utteranceId?: string;
};

type TypedSendWindow = { startedAt: number; finishedAt: number };
type TypedCaptionTurn = { source: 'typed'; correlationId?: string; sendWindow?: TypedSendWindow };
type CaptionTurn = { source: 'greeting' } | TypedCaptionTurn | {
  source: 'speech';
  correlationId?: string;
  visitorCaptionSeen: boolean;
};

type CaptionMessage = { turn: CaptionTurn; correlationId?: string };

const emptyClipboard: ClipboardState = { result: null, dismissal: null };

function canAutoOpenClipboard(result: ClipboardResult, dismissal: ClipboardState['dismissal']) {
  return !dismissal || (dismissal.turnId !== result.turnId &&
    result.cards.some((card) => !dismissal.sourceIds.has(card.sourceId)));
}

type AvatarTurn = { source: 'speech'; id: string } | {
  source: 'typed'; question: string; sendWindow?: TypedSendWindow;
  id?: string; replyTimer?: number;
};

function clearTypedReplyTimer(turn?: AvatarTurn) {
  if (turn?.source === 'typed') window.clearTimeout(turn.replyTimer);
}

function isTypedCorrelation(id: unknown): id is string {
  return typeof id === 'string' && id.startsWith(TYPED_CORRELATION_PREFIX) &&
    UUID_PATTERN.test(id.slice(TYPED_CORRELATION_PREFIX.length));
}

function typedActionTime(value: string | undefined) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z?$/.test(value)) return;
  const utc = value.endsWith('Z') ? value : `${value}Z`;
  const time = Date.parse(utc);
  if (Number.isFinite(time) && new Date(time).toISOString() === utc) return time;
}

type Attempt = {
  video: HTMLVideoElement;
  abort: AbortController;
  microphone?: MediaStream;
  provider?: AvatarProvider;
  attemptId?: string;
  sessionId?: string;
  closeNotice?: CloseNotice;
  ready: boolean;
  videoFrameCallback?: number;
  idle: ReturnType<typeof createAvatarIdleMonitor>;
  connectionTimer?: number;
  corpusTimer?: number;
  turn?: AvatarTurn;
  lastTypedSendAt: number;
  seenTurns: Set<string>;
  captionTurn: CaptionTurn;
  supersededUnboundTyped: Set<TypedCaptionTurn>;
  hasSupersededUnboundSpeech: boolean;
  captionCorrelations: Map<string, CaptionTurn>;
  captionMessages: Map<string, CaptionMessage>;
  toolCalls: Set<string>;
  toolRequest?: AbortController;
};

function captionCorrelation(id?: string) {
  return id && id !== 'unknown' && EVENT_ID_PATTERN.test(id) ? id : undefined;
}

function beginCaptionTurn(attempt: Attempt, turn: CaptionTurn) {
  const previous = attempt.captionTurn;
  if (previous.source === 'typed' && !previous.correlationId) attempt.supersededUnboundTyped.add(previous);
  if (previous.source === 'speech' && !previous.correlationId) attempt.hasSupersededUnboundSpeech = true;
  attempt.captionTurn = turn;
  if (turn.source !== 'greeting' && turn.correlationId) attempt.captionCorrelations.set(turn.correlationId, turn);
}

function matchesTypedSend(sendWindow: TypedSendWindow | undefined, actionTime: number) {
  return sendWindow !== undefined && actionTime >= sendWindow.startedAt && actionTime <= sendWindow.finishedAt;
}

function acceptCaption(attempt: Attempt, role: string, id: string, correlationId: string | undefined) {
  const turn = attempt.captionTurn;
  const message = attempt.captionMessages.get(id);
  const correlationTurn = correlationId ? attempt.captionCorrelations.get(correlationId) : undefined;
  if ((message && message.turn !== turn) || (correlationTurn && correlationTurn !== turn)) return false;

  const messageCorrelation = correlationId ?? message?.correlationId;
  if (turn.source === 'speech') {
    if (role === 'persona' && !turn.visitorCaptionSeen) return false;
    if (!turn.correlationId && !attempt.hasSupersededUnboundSpeech && role === 'user' &&
      !correlationId?.startsWith(TYPED_CORRELATION_PREFIX)) {
      turn.correlationId = correlationId;
    }
    if (!turn.correlationId || messageCorrelation !== turn.correlationId) return false;
    if (role === 'user') turn.visitorCaptionSeen = true;
  } else if (turn.source === 'typed') {
    if (role !== 'persona' || !isTypedCorrelation(messageCorrelation)) return false;
    // The SDK has no send ID or caption timestamp to distinguish two outstanding typed questions.
    if (turn.correlationId ? messageCorrelation !== turn.correlationId : attempt.supersededUnboundTyped.size > 0) return false;
    turn.correlationId = messageCorrelation;
  } else if (role !== 'persona') {
    return false;
  }

  if (messageCorrelation) attempt.captionCorrelations.set(messageCorrelation, turn);
  attempt.captionMessages.set(id, { turn, correlationId: messageCorrelation });
  return true;
}

function stopMicrophone(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

function notifyAttemptClosed(attempt: Attempt) {
  if (!attempt.attemptId || (attempt.closeNotice && attempt.closeNotice.sessionId === attempt.sessionId)) return;
  const attemptId = attempt.attemptId;
  const notice: CloseNotice = { sessionId: attempt.sessionId, status: 'pending' };
  attempt.closeNotice = notice;

  const deliver = async (retry: number) => {
    // A newly discovered provider ID takes precedence over retries of the older notice.
    if (attempt.closeNotice !== notice || notice.status !== 'pending') return;
    const response = await fetch(AVATAR_SESSION_PATH, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId, sessionId: notice.sessionId }),
      keepalive: true,
      signal: AbortSignal.timeout(CLOSE_NOTICE_TIMEOUT_MS),
    }).catch(() => null);
    if (attempt.closeNotice !== notice) return;
    if (response?.ok) {
      notice.status = 'acknowledged';
      return;
    }
    const delay = CLOSE_RETRY_DELAYS_MS[retry];
    if (delay === undefined) notice.status = 'exhausted';
    else window.setTimeout(() => { void deliver(retry + 1); }, delay);
  };
  void deliver(0);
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
  window.clearTimeout(attempt.corpusTimer);
  clearTypedReplyTimer(attempt.turn);
  attempt.idle.close();
  attempt.abort.abort();
  attempt.toolRequest?.abort();
  if (attempt.microphone) stopMicrophone(attempt.microphone);
  if (attempt.videoFrameCallback !== undefined) {
    attempt.video.cancelVideoFrameCallback(attempt.videoFrameCallback);
  }
  attempt.video.pause();
  attempt.video.srcObject = null;
  attempt.video.remove();
  stopProvider(attempt);
}

async function readAvailability(signal: AbortSignal, attemptId?: string): Promise<Availability> {
  const path = attemptId ? `${AVATAR_SESSION_PATH}?attemptId=${attemptId}` : AVATAR_SESSION_PATH;
  const response = await fetch(path, { cache: 'no-store', signal });
  if (!response.ok) throw new Error('Voice guide status is unavailable');
  return response.json();
}

export function useHomepageAvatar(
  composer: RefObject<HTMLFormElement | null>,
  surface: RefObject<HTMLElement | null>,
) {
  const [availability, setAvailability] = useState<VoiceAvailability>('checking');
  const [preview, setPreview] = useState<AvatarPreview>();
  const available = typeof availability === 'number';
  const [state, setState] = useState<HomepageAvatarState>('preview');
  const [hasLiveFrame, setHasLiveFrame] = useState(false);
  const [canResumeAudio, setCanResumeAudio] = useState(false);
  const [clipboard, setClipboard] = useState(emptyClipboard);
  const [caption, setCaption] = useState<Caption | null>(null);
  const [draft, setDraft] = useState('');
  const [textSendStatus, setTextSendStatus] = useState<'rejected' | 'unanswered' | null>(null);
  const videoSlot = useRef<HTMLDivElement>(null);
  const active = useRef<Attempt | null>(null);
  const openDeferredClipboard = useCallback(() => {
    setClipboard((current) => {
      if (!current.result?.deferred) return current;
      return {
        result: { ...current.result, deferred: false },
        dismissal: canAutoOpenClipboard(current.result, current.dismissal) ? null : current.dismissal,
      };
    });
  }, []);
  const { noticeSlot, noticeTarget, shouldDeferClipboard } = useHomepageKeyboard(openDeferredClipboard, composer, surface);

  const finish = useCallback((result?: HomepageAvatarState) => {
    const attempt = active.current;
    if (!attempt) return;
    active.current = null;
    releaseAttempt(attempt);
    if (result) {
      setClipboard(emptyClipboard);
      setCaption(null);
      setDraft('');
      setTextSendStatus(null);
      setCanResumeAudio(false);
      setHasLiveFrame(false);
      setState(result);
    }
  }, []);

  const confirmAttempt = useCallback(async (attempt: Attempt) => {
    if (active.current !== attempt || !attempt.attemptId) return false;
    const signal = AbortSignal.any([attempt.abort.signal, AbortSignal.timeout(CORPUS_CHECK_TIMEOUT_MS)]);
    try {
      const result = await readAvailability(signal, attempt.attemptId);
      if (active.current !== attempt) return false;
      setAvailability(toVoiceAvailability(result));
      if (result.attemptStatus === 'current' && result.available) return true;
      finish(result.attemptStatus === 'changed' ? 'corpus-changed' : 'disconnected');
    } catch {
      if (active.current === attempt) finish('disconnected');
    }
    return false;
  }, [finish]);

  useEffect(() => {
    const request = new AbortController();
    void readAvailability(request.signal)
      .then((result) => {
        if (!request.signal.aborted) {
          setAvailability(toVoiceAvailability(result));
          setPreview(result.preview);
        }
      })
      .catch(() => {
        if (!request.signal.aborted) setAvailability('unavailable');
      });

    const onPageHide = () => finish('ended');
    window.addEventListener('pagehide', onPageHide);
    return () => {
      request.abort();
      window.removeEventListener('pagehide', onPageHide);
      finish();
    };
  }, [finish]);

  useEffect(() => {
    if (state !== 'corpus-changed' || available) return;
    const request = new AbortController();
    let timer: number | undefined;
    const check = async () => {
      try {
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(CORPUS_CHECK_TIMEOUT_MS)]);
        const result = await readAvailability(signal);
        if (request.signal.aborted) return;
        if (result.available) {
          setAvailability(toVoiceAvailability(result));
          setPreview(result.preview);
          return;
        }
      } catch {
        // Keep waiting for the guide to become available after maintenance.
      }
      if (!request.signal.aborted) timer = window.setTimeout(check, CORPUS_CHECK_INTERVAL_MS);
    };
    timer = window.setTimeout(check, CORPUS_CHECK_INTERVAL_MS);
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [available, state]);

  const clearClipboardCards = () => {
    setClipboard((current) => current.result ? { ...current, result: null } : current);
  };

  function beginTurn(attempt: Attempt, turn?: AvatarTurn) {
    clearTypedReplyTimer(attempt.turn);
    attempt.turn = turn;
    setTextSendStatus(null);
    attempt.toolRequest?.abort();
    clearClipboardCards();
  }

  function sendQuestion() {
    const attempt = active.current;
    const text = draft.trim();
    if (!attempt?.ready || !attempt.provider || !text) return;
    // Anam 4.30.1 stamps the typed action inside this synchronous send.
    const startedAt = Date.now();
    try {
      attempt.provider.sendUserMessage(text);
    } catch {
      clearTypedReplyTimer(attempt.turn);
      setTextSendStatus('rejected');
      return;
    }
    const finishedAt = Date.now();
    // A stalled send, clock rollback or repeated millisecond cannot identify one turn.
    const sendWindow = startedAt > attempt.lastTypedSendAt && finishedAt >= startedAt &&
      finishedAt - startedAt <= MAX_TYPED_SEND_WINDOW_MS ? { startedAt, finishedAt } : undefined;
    if (startedAt <= attempt.lastTypedSendAt || finishedAt < startedAt) {
      // A repeated timestamp or clock rollback can also invalidate an earlier caption window.
      for (const previous of attempt.supersededUnboundTyped) previous.sendWindow = undefined;
      if (attempt.captionTurn.source === 'typed') attempt.captionTurn.sendWindow = undefined;
    }
    attempt.lastTypedSendAt = Math.max(attempt.lastTypedSendAt, startedAt, finishedAt);
    const turn: AvatarTurn = { source: 'typed', question: text, sendWindow };
    beginTurn(attempt, turn);
    beginCaptionTurn(attempt, { source: 'typed', sendWindow });
    // The SDK send has no delivery acknowledgement. Offer a retry when there is no observed reply.
    turn.replyTimer = window.setTimeout(() => {
      if (active.current !== attempt || attempt.turn !== turn) return;
      setDraft((current) => current || turn.question);
      setTextSendStatus('unanswered');
    }, TYPED_REPLY_TIMEOUT_MS);
    setDraft('');
    setCaption({ speaker: 'You', text });
    attempt.idle.visitorMessage();
  }

  async function start() {
    if (active.current || !available || !videoSlot.current) return;
    const connectionTimeoutMs = availability;
    if (!navigator.mediaDevices?.getUserMedia) {
      setAvailability('unavailable');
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
      idle: createAvatarIdleMonitor(() => {
        if (active.current === attempt) finish('idle');
      }),
      lastTypedSendAt: -Infinity,
      seenTurns: new Set(),
      captionTurn: { source: 'greeting' },
      supersededUnboundTyped: new Set(),
      hasSupersededUnboundSpeech: false,
      captionCorrelations: new Map(),
      captionMessages: new Map(),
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
      attempt.idle.useVisitorAudio(microphone);
      attempt.connectionTimer = window.setTimeout(() => {
        if (isCurrent()) finish('timeout');
      }, connectionTimeoutMs);
      setState('connecting');

      const response = await fetch(AVATAR_SESSION_PATH, { method: 'POST', signal: attempt.abort.signal });
      if (!response.ok) {
        if (canConnect()) {
          if (response.status === 409) {
            setAvailability('unavailable');
            finish('corpus-changed');
          } else {
            finish(response.status === 429 ? 'capacity' : 'unavailable');
          }
        }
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

      const monitorCorpus = async () => {
        if (await confirmAttempt(attempt) && isCurrent()) {
          attempt.corpusTimer = window.setTimeout(monitorCorpus, CORPUS_CHECK_INTERVAL_MS);
        }
      };
      attempt.corpusTimer = window.setTimeout(monitorCorpus, CORPUS_CHECK_INTERVAL_MS);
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
        async onReady(id) {
          if (attempt.ready || !canConnect() || !UUID_PATTERN.test(id) || attempt.sessionId !== id ||
            attempt.provider?.getSessionId() !== id) return;
          if (!await confirmAttempt(attempt) || !canConnect() || attempt.ready) return;
          attempt.ready = true;
          window.clearTimeout(attempt.connectionTimer);
          attempt.idle.ready();
          setCanResumeAudio(false);
          setState('ready');

          const showLiveFrame = () => { if (isCurrent()) setHasLiveFrame(true); };
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
            showLiveFrame();
          } else if (typeof video.requestVideoFrameCallback === 'function') {
            attempt.videoFrameCallback = video.requestVideoFrameCallback(showLiveFrame);
          } else {
            video.addEventListener('loadeddata', showLiveFrame, { once: true, signal: attempt.abort.signal });
          }
        },
        onClosed() {
          if (isCurrent()) finish(attempt.ready ? 'disconnected' : 'connection-failed');
        },
        onAudioBlocked() {
          if (isCurrent() && !attempt.ready) setCanResumeAudio(true);
        },
        onCaption({ role, id, utteranceId, content, correlationId, interrupted }) {
          if (!isCurrent() || !content || interrupted) return;
          const correlation = captionCorrelation(correlationId);
          const previous = attempt.captionTurn;
          if (attempt.ready && role === 'user' && correlation && !correlation.startsWith(TYPED_CORRELATION_PREFIX) &&
            !attempt.captionMessages.has(id) && !attempt.captionCorrelations.has(correlation) &&
            !attempt.seenTurns.has(correlation) && !attempt.hasSupersededUnboundSpeech &&
            (previous.source === 'greeting' || (previous.source === 'speech' && previous.visitorCaptionSeen))) {
            // A valid USER caption can start a later display turn even if an onset was never published.
            // Preserve the initial fallback, but don't let a later caption alone verify Clipboard ownership.
            beginTurn(attempt, previous.source === 'greeting' ? { source: 'speech', id: correlation } : undefined);
            beginCaptionTurn(attempt, { source: 'speech', correlationId: correlation, visitorCaptionSeen: false });
          }
          if (!acceptCaption(attempt, role, id, correlation)) return;
          if (attempt.captionTurn.source === 'typed') {
            clearTypedReplyTimer(attempt.turn);
            setTextSendStatus((current) => current === 'unanswered' ? null : current);
          }
          const speaker = role === 'user' ? 'You' : 'Guide';
          setCaption((previous) => {
            const sameUtterance = previous?.speaker === speaker && previous.messageId === id &&
              previous.utteranceId === utteranceId;
            const text = sameUtterance ? previous.text + content : content;
            return { speaker, text, messageId: id, utteranceId };
          });
        },
        onVisitorActivity(speaking) {
          if (isCurrent()) attempt.idle.visitorSpeech(speaking);
        },
        onGuideAudio(stream) {
          if (isCurrent()) attempt.idle.useGuideAudio(stream);
        },
        onUserTurn(id, source = 'speech-start') {
          // Fallback USER events need the message ID and valid content from onCaption.
          if (!isCurrent() || !attempt.ready || source !== 'speech-start' || id.startsWith(TYPED_CORRELATION_PREFIX)) return;
          const knownId = id !== 'unknown' && EVENT_ID_PATTERN.test(id);
          const previous = attempt.captionTurn;
          if (knownId) {
            const captionOwner = attempt.captionCorrelations.get(id);
            if (attempt.seenTurns.has(id) || (captionOwner && captionOwner !== previous)) return;
            attempt.seenTurns.add(id);
          }
          beginTurn(attempt, knownId ? { source: 'speech', id } : undefined);
          if (knownId && previous.source === 'speech' && previous.correlationId === id) return;
          beginCaptionTurn(attempt, {
            source: 'speech', correlationId: knownId ? id : undefined, visitorCaptionSeen: false,
          });
        },
        async findPublicResources(call, timestampUserAction) {
          const turn = attempt.turn;
          const isCurrentTurn = () => isCurrent() && attempt.ready && attempt.turn === turn &&
            call.sessionId === attempt.sessionId &&
            attempt.provider?.getSessionId() === call.sessionId;
          if (!isCurrentTurn() || attempt.toolCalls.has(call.toolCallId)) return STALE_RESOURCE_RESULT;
          const typedCorrelation = isTypedCorrelation(call.correlationId);
          const actionTime = typedCorrelation ? typedActionTime(timestampUserAction) : undefined;
          if (actionTime !== undefined && !attempt.captionCorrelations.has(call.correlationId) &&
            !attempt.seenTurns.has(call.correlationId)) {
            for (const previous of attempt.supersededUnboundTyped) {
              if (!matchesTypedSend(previous.sendWindow, actionTime)) continue;
              attempt.captionCorrelations.set(call.correlationId, previous);
              attempt.supersededUnboundTyped.delete(previous);
              return STALE_RESOURCE_RESULT;
            }
          }
          if (!turn) return STALE_RESOURCE_RESULT;
          if (turn.source === 'typed') {
            if (!typedCorrelation) return STALE_RESOURCE_RESULT;
            if (actionTime === undefined) return NO_RESOURCE_FACTS;
            if (!matchesTypedSend(turn.sendWindow, actionTime) ||
              (turn.id ? turn.id !== call.correlationId : attempt.seenTurns.has(call.correlationId))) return STALE_RESOURCE_RESULT;
            turn.id = call.correlationId;
            attempt.seenTurns.add(call.correlationId);
            clearTypedReplyTimer(turn);
            const captionTurn = attempt.captionTurn;
            const captionOwner = attempt.captionCorrelations.get(call.correlationId);
            if (captionTurn.source === 'typed' && (!captionOwner || captionOwner === captionTurn)) {
              if (captionTurn.correlationId && captionTurn.correlationId !== call.correlationId) {
                setCaption({ speaker: 'You', text: turn.question });
              }
              captionTurn.correlationId = call.correlationId;
              attempt.captionCorrelations.set(call.correlationId, captionTurn);
            }
          } else if (turn.id !== call.correlationId) {
            return STALE_RESOURCE_RESULT;
          }
          attempt.toolCalls.add(call.toolCallId);
          let { query, candidateResourceIds } = call;
          if (turn.source === 'typed') {
            const isAdmissions = isUniversityAdmissionsQuery(turn.question);
            const matchesNopeca = isNopecaQuery(turn.question);
            if (isAdmissions || matchesNopeca) {
              // Keep explicit portfolio scope if the Persona rewrites it as a general service question.
              if (turn.question.length > MAX_RESOURCE_QUERY_LENGTH) return NO_RESOURCE_FACTS;
              query = turn.question;
              if (isAdmissions && asksForPortfolioEvidence(query)) candidateResourceIds = [];
              if (matchesNopeca) {
                candidateResourceIds = ['case:nopeca', ...candidateResourceIds.filter((id) => id !== 'case:nopeca')]
                  .slice(0, MAX_RESOURCE_CANDIDATES);
              }
            }
          }
          attempt.toolRequest?.abort();
          // Keep settled cards visible while the current turn gets another verified result.
          const controller = new AbortController();
          attempt.toolRequest = controller;

          try {
            const resources = await fetch(AVATAR_RESOURCES_PATH, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...call, query, candidateResourceIds, attemptId: attempt.attemptId }),
              signal: controller.signal,
            });
            if (resources.status === 409) {
              if (isCurrent()) await confirmAttempt(attempt);
              return STALE_RESOURCE_RESULT;
            }
            const result = resources.ok ? await resources.json() as ResourceResolution & {
              sessionId: string;
              toolCallId: string;
              correlationId: string;
            } : null;
            if (!isCurrentTurn() || controller.signal.aborted) return STALE_RESOURCE_RESULT;
            if (!await confirmAttempt(attempt) || !isCurrentTurn() || controller.signal.aborted) return STALE_RESOURCE_RESULT;
            if (
              result?.sessionId === call.sessionId && result.toolCallId === call.toolCallId &&
              result.correlationId === call.correlationId && typeof result.facts === 'string') {
              const { cards } = result;
              const turnId = call.correlationId;
              const defer = shouldDeferClipboard();
              setClipboard(({ result: previous, dismissal }) => {
                if (!cards.length) return { result: null, dismissal };
                const currentResult = { cards, turnId, deferred: false };
                const canAutoOpen = canAutoOpenClipboard(currentResult, dismissal);
                const sameOpenCards = previous?.turnId === turnId && !previous.deferred && !dismissal &&
                  previous.cards.length === cards.length &&
                  cards.every((card) => previous.cards.some((prior) => prior.sourceId === card.sourceId));
                const deferred = canAutoOpen && defer && !sameOpenCards;
                return {
                  result: { ...currentResult, deferred },
                  // A deferred result may be replaced before it can reverse a manual dismissal.
                  dismissal: canAutoOpen && !deferred ? null : dismissal,
                };
              });
              return result.facts;
            }
          } catch {
            // The voice guide can acknowledge missing facts without retaining the query.
          }
          if (!isCurrentTurn() || controller.signal.aborted) return STALE_RESOURCE_RESULT;
          clearClipboardCards();
          return NO_RESOURCE_FACTS;
        },
      });
      attempt.provider = provider;
      if (!canConnect()) {
        stopProvider(attempt);
        return;
      }

      try {
        if (!await confirmAttempt(attempt) || !canConnect()) return;
        await provider.start(video, microphone);
      } finally {
        if (!isCurrent()) stopProvider(attempt);
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof AvatarCapacityError) finish('capacity');
      else if (!attempt.microphone && error instanceof DOMException && error.name === 'NotAllowedError') finish('denied');
      else finish(attempt.attemptId ? 'connection-failed' : 'unavailable');
    }
  }

  function toggleClipboard() {
    setClipboard((current) => {
      if (!current.result || current.result.deferred) return current;
      const { turnId, cards } = current.result;
      return {
        result: current.result,
        dismissal: current.dismissal ? null : { turnId, sourceIds: new Set(cards.map((card) => card.sourceId)) },
      };
    });
  }

  return {
    availability: available ? 'available' : availability,
    preview,
    state,
    hasLiveFrame,
    canResumeAudio,
    caption,
    draft,
    textSendStatus,
    editDraft: (text: string) => {
      setDraft(text);
      setTextSendStatus(null);
    },
    sendQuestion,
    cards: clipboard.result?.cards ?? [],
    clipboardOpen: clipboard.result !== null && !clipboard.result.deferred && clipboard.dismissal === null,
    clipboardDeferred: clipboard.result?.deferred ?? false,
    noticeSlot,
    noticeTarget,
    toggleClipboard,
    videoSlot,
    start,
    close: () => finish(active.current?.ready ? 'ended' : 'cancelled'),
    resumeAudio: () => {
      const attempt = active.current;
      attempt?.idle.resume();
      void attempt?.provider?.resumePlayback?.();
    },
  };
}
